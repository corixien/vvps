//! Motion tracking: follows a patch of the picture from frame to frame, so a mask, a title or the
//! clip itself can move with it. Works on small grey frames from ffmpeg and plain template matching
//! (normalised cross-correlation), which is quick enough on a laptop CPU.

use crate::media::{run, tool};

/// Frames of the analysed picture are this wide (smaller for long stretches).
const WIDTH: usize = 480;
/// At most this many frames in one go (two minutes at 30 fps).
pub const MAX_FRAMES: usize = 3600;
/// Below this match the patch counts as lost.
const LOST: f64 = 0.45;
/// Samples along the longer side of the template.
const SAMPLES: usize = 40;

/// A grey picture with values 0 to 1.
pub struct Gray {
    pub w: usize,
    pub h: usize,
    pub px: Vec<f32>,
}

impl Gray {
    fn at(&self, x: f64, y: f64) -> f32 {
        let x = x.clamp(0.0, (self.w - 1) as f64);
        let y = y.clamp(0.0, (self.h - 1) as f64);
        let (x0, y0) = (x.floor() as usize, y.floor() as usize);
        let (x1, y1) = ((x0 + 1).min(self.w - 1), (y0 + 1).min(self.h - 1));
        let (fx, fy) = ((x - x0 as f64) as f32, (y - y0 as f64) as f32);
        let row = |y: usize| {
            let a = self.px[y * self.w + x0];
            a + (self.px[y * self.w + x1] - a) * fx
        };
        let top = row(y0);
        top + (row(y1) - top) * fy
    }

    /// `n` × `m` samples, `step` pixels apart, centred on (cx, cy).
    fn patch(&self, cx: f64, cy: f64, n: usize, m: usize, step: f64, out: &mut Vec<f32>) {
        out.clear();
        let (x0, y0) = (cx - (n as f64 - 1.0) * step / 2.0, cy - (m as f64 - 1.0) * step / 2.0);
        for j in 0..m {
            for i in 0..n {
                out.push(self.at(x0 + i as f64 * step, y0 + j as f64 * step));
            }
        }
    }

    /// A light 3×3 blur, so a coarse search over every other pixel does not alias.
    fn soften(mut self) -> Self {
        let src = self.px.clone();
        let (w, h) = (self.w, self.h);
        for y in 0..h {
            for x in 0..w {
                let mut sum = 0.0;
                let mut n = 0.0;
                for dy in [-1i64, 0, 1] {
                    for dx in [-1i64, 0, 1] {
                        let (xx, yy) = (x as i64 + dx, y as i64 + dy);
                        if xx >= 0 && yy >= 0 && (xx as usize) < w && (yy as usize) < h {
                            let weight = if dx == 0 && dy == 0 { 4.0 } else if dx == 0 || dy == 0 { 2.0 } else { 1.0 };
                            sum += src[yy as usize * w + xx as usize] * weight;
                            n += weight;
                        }
                    }
                }
                self.px[y * w + x] = sum / n;
            }
        }
        self
    }
}

/// Edges in both directions, per sample (a smooth wall or sky has next to none, and every
/// place on it would match).
pub fn detail(patch: &[f32], n: usize, m: usize) -> f64 {
    let (mut gx, mut gy) = (0.0f64, 0.0f64);
    for j in 0..m - 1 {
        for i in 0..n - 1 {
            let v = patch[j * n + i];
            gx += (patch[j * n + i + 1] - v).abs() as f64;
            gy += (patch[(j + 1) * n + i] - v).abs() as f64;
        }
    }
    let count = ((n - 1) * (m - 1)) as f64;
    (gx / count).min(gy / count)
}

/// Less detail than this is too smooth to follow.
const MIN_DETAIL: f64 = 0.008;

/// Normalised cross-correlation of two patches of the same size: 1 = same picture.
fn zncc(a: &[f32], b: &[f32], stride: usize) -> f64 {
    let (mut sa, mut sb, mut saa, mut sbb, mut sab, mut n) = (0.0f64, 0.0f64, 0.0f64, 0.0f64, 0.0f64, 0.0f64);
    for i in (0..a.len()).step_by(stride) {
        let (x, y) = (a[i] as f64, b[i] as f64);
        sa += x;
        sb += y;
        saa += x * x;
        sbb += y * y;
        sab += x * y;
        n += 1.0;
    }
    let va = saa - sa * sa / n;
    let vb = sbb - sb * sb / n;
    if va <= 1e-9 || vb <= 1e-9 {
        return 0.0;
    }
    (sab - sa * sb / n) / (va * vb).sqrt()
}

/// Reads `count` frames from `from` seconds on, one each `1/fps` seconds of the timeline at `speed`.
pub fn frames(source: &str, from: f64, count: usize, fps: f64, speed: f64, aspect: f64) -> Result<Vec<Gray>, String> {
    let count = count.clamp(1, MAX_FRAMES);
    // Long stretches get smaller frames, so everything stays below about 300 MB.
    let mut w = WIDTH;
    while w > 240 && w * ((w as f64 / aspect) as usize) * count * 4 > 300_000_000 {
        w -= 40;
    }
    let h = ((w as f64 / aspect / 2.0).round() as usize * 2).max(2);
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-ss", &format!("{:.3}", from.max(0.0)), "-i", source, "-an"]);
    let filter = format!("setpts=(PTS-STARTPTS)/{speed},fps={fps},scale={w}:{h}:flags=area,format=gray");
    command.args(["-vf", &filter, "-frames:v", &count.to_string(), "-f", "rawvideo", "pipe:1"]);
    let raw = run(command)?;
    let size = w * h;
    let list: Vec<Gray> = raw
        .chunks_exact(size)
        .map(|c| Gray { w, h, px: c.iter().map(|&v| v as f32 / 255.0).collect() }.soften())
        .collect();
    if list.is_empty() {
        return Err("aus dem Video ließ sich kein Bild lesen".into());
    }
    Ok(list)
}

/// Where the patch is in one frame, relative to the picture (0 to 1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    /// Size compared with the start.
    pub scale: f64,
    /// How well it matched (1 = exactly).
    pub score: f64,
}

pub struct Tracked {
    /// One entry per frame of the list; `None` where the patch was lost.
    pub spots: Vec<Option<Spot>>,
    /// Frames (counted from the first) where the track broke off, before and after the start.
    pub lost_before: Option<usize>,
    pub lost_after: Option<usize>,
}

struct Tracker {
    n: usize,
    m: usize,
    /// Pixels between samples at scale 1.
    step: f64,
    template: Vec<f32>,
    first: Vec<f32>,
    scale: bool,
}

impl Tracker {
    /// Best place near (px, py), searched `radius` pixels around it.
    fn search(&self, frame: &Gray, px: f64, py: f64, s: f64, radius: f64, buf: &mut Vec<f32>) -> (f64, f64, f64) {
        let step = self.step * s;
        // Coarse: every other pixel, every other sample.
        let r = radius.ceil() as i64;
        let (mut best, mut bx, mut by) = (f64::MIN, px, py);
        let mut dy = -r;
        while dy <= r {
            let mut dx = -r;
            while dx <= r {
                let (x, y) = (px + dx as f64, py + dy as f64);
                frame.patch(x, y, self.n, self.m, step, buf);
                let score = zncc(&self.template, buf, 3);
                if score > best {
                    (best, bx, by) = (score, x, y);
                }
                dx += 2;
            }
            dy += 2;
        }
        // Fine: every pixel around the coarse hit, all samples.
        let mut grid = [[0.0f64; 5]; 5];
        let (cx, cy) = (bx, by);
        best = f64::MIN;
        for (j, row) in grid.iter_mut().enumerate() {
            for (i, cell) in row.iter_mut().enumerate() {
                let (x, y) = (cx + i as f64 - 2.0, cy + j as f64 - 2.0);
                frame.patch(x, y, self.n, self.m, step, buf);
                *cell = zncc(&self.template, buf, 1);
                if *cell > best {
                    (best, bx, by) = (*cell, x, y);
                }
            }
        }
        // Between the pixels: a parabola through the best and its neighbours.
        let (i, j) = ((bx - cx + 2.0).round() as usize, (by - cy + 2.0).round() as usize);
        let vertex = |l: f64, c: f64, r: f64| {
            let d = l - 2.0 * c + r;
            if d.abs() < 1e-9 { 0.0 } else { (0.5 * (l - r) / d).clamp(-0.5, 0.5) }
        };
        if (1..4).contains(&i) {
            bx += vertex(grid[j][i - 1], grid[j][i], grid[j][i + 1]);
        }
        if (1..4).contains(&j) {
            by += vertex(grid[j - 1][i], grid[j][i], grid[j + 1][i]);
        }
        (bx, by, best)
    }

    /// Tries a little smaller and a little bigger.
    fn rescale(&self, frame: &Gray, x: f64, y: f64, s: f64, buf: &mut Vec<f32>) -> (f64, f64) {
        let mut best = (s, f64::MIN);
        for f in [1.0 / 1.025, 1.0, 1.025] {
            let candidate = (s * f).clamp(0.2, 5.0);
            frame.patch(x, y, self.n, self.m, self.step * candidate, buf);
            // A new size has to be clearly better, or small errors add up to a creeping drift.
            let score = zncc(&self.template, buf, 1) - if f == 1.0 { 0.0 } else { 0.004 };
            if score > best.1 {
                best = (candidate, score);
            }
        }
        best
    }

    /// Follows the patch through `order` (indexes into `frames`), starting from `start`.
    fn run(&mut self, frames: &[Gray], order: impl Iterator<Item = usize>, start: (f64, f64), spots: &mut [Option<Spot>]) -> Option<usize> {
        let (mut x, mut y, mut s) = (start.0, start.1, 1.0);
        let (mut vx, mut vy) = (0.0f64, 0.0f64);
        let mut buf = Vec::new();
        let base = self.template.clone();
        self.template = self.first.clone();
        let size = self.step * self.n.max(self.m) as f64;
        for i in order {
            let frame = &frames[i];
            let radius = (size * 0.35 + (vx * vx + vy * vy).sqrt() * 1.5).clamp(6.0, 48.0);
            let (nx, ny, mut score) = self.search(frame, x + vx, y + vy, s, radius, &mut buf);
            if self.scale {
                let (ns, sc) = self.rescale(frame, nx, ny, s, &mut buf);
                s = ns;
                score = score.max(sc);
            }
            if score < LOST || nx < 0.0 || ny < 0.0 || nx > frame.w as f64 || ny > frame.h as f64 {
                self.template = base;
                return Some(i);
            }
            (vx, vy) = (0.6 * vx + 0.4 * (nx - x), 0.6 * vy + 0.4 * (ny - y));
            (x, y) = (nx, ny);
            spots[i] = Some(Spot { x: x / frame.w as f64, y: y / frame.h as f64, scale: s, score });
            // The look changes slowly (light, turning); a sure match refreshes the template a bit,
            // the first frame keeps it from drifting off.
            if score > 0.8 {
                frame.patch(x, y, self.n, self.m, self.step * s, &mut buf);
                for ((t, f), now) in self.template.iter_mut().zip(&self.first).zip(&buf) {
                    *t = 0.7 * *t + 0.2 * now + 0.1 * f;
                }
            }
        }
        self.template = base;
        None
    }
}

/// Follows the area (centre x, y and size w, h, relative to the picture) that is seen in frame
/// `at`, forwards to the end and backwards to the first frame.
pub fn track(frames: &[Gray], at: usize, area: [f64; 4], scale: bool) -> Result<Tracked, String> {
    let at = at.min(frames.len() - 1);
    let first = &frames[at];
    let (fw, fh) = (first.w as f64, first.h as f64);
    let (cx, cy) = (area[0] * fw, area[1] * fh);
    let (w, h) = ((area[2] * fw).max(6.0), (area[3] * fh).max(6.0));
    if w < 6.0 || h < 6.0 {
        return Err("der Bereich ist zu klein zum Verfolgen".into());
    }
    let longer = w.max(h);
    let step = (longer / SAMPLES as f64).max(1.0);
    let (n, m) = (((w / step).round() as usize).max(4), ((h / step).round() as usize).max(4));
    let mut template = Vec::new();
    first.patch(cx, cy, n, m, step, &mut template);
    if detail(&template, n, m) < MIN_DETAIL {
        return Err("der Bereich hat zu wenig Struktur (eine glatte Fläche), bitte etwas mit Kanten oder Muster wählen".into());
    }
    let mut tracker = Tracker { n, m, step, first: template.clone(), template, scale };
    let mut spots = vec![None; frames.len()];
    spots[at] = Some(Spot { x: area[0], y: area[1], scale: 1.0, score: 1.0 });
    let lost_after = tracker.run(frames, at + 1..frames.len(), (cx, cy), &mut spots);
    let lost_before = tracker.run(frames, (0..at).rev(), (cx, cy), &mut spots);
    Ok(Tracked { spots, lost_before, lost_after })
}

/// Thins a curve of one value per frame to the frames where it bends by more than `tolerance`
/// (Ramer–Douglas–Peucker). Returns indexes into `values`.
pub fn simplify(values: &[(usize, f64)], tolerance: f64) -> Vec<usize> {
    if values.len() <= 2 {
        return (0..values.len()).collect();
    }
    let mut keep = vec![false; values.len()];
    keep[0] = true;
    keep[values.len() - 1] = true;
    let mut stack = vec![(0, values.len() - 1)];
    while let Some((a, b)) = stack.pop() {
        let (ta, va) = (values[a].0 as f64, values[a].1);
        let (tb, vb) = (values[b].0 as f64, values[b].1);
        let mut worst = (0.0, 0);
        for (i, &(t, v)) in values.iter().enumerate().take(b).skip(a + 1) {
            let line = va + (vb - va) * (t as f64 - ta) / (tb - ta).max(1e-9);
            let off = (v - line).abs();
            if off > worst.0 {
                worst = (off, i);
            }
        }
        if worst.0 > tolerance {
            keep[worst.1] = true;
            stack.push((a, worst.1));
            stack.push((worst.1, b));
        }
    }
    (0..values.len()).filter(|&i| keep[i]).collect()
}

/// A curve averaged over `width` frames on each side (for calm instead of fixed stabilising).
pub fn smooth(values: &[f64], width: usize) -> Vec<f64> {
    if width == 0 {
        return values.to_vec();
    }
    (0..values.len())
        .map(|i| {
            let (a, b) = (i.saturating_sub(width), (i + width + 1).min(values.len()));
            values[a..b].iter().sum::<f64>() / (b - a) as f64
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A textured square moving over a noisy background.
    fn scene(count: usize, path: impl Fn(usize) -> (f64, f64), size: impl Fn(usize) -> f64) -> Vec<Gray> {
        let (w, h) = (320, 180);
        let mut seed = 7u32;
        let mut noise = || {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345);
            ((seed >> 16) & 0xff) as f32 / 255.0
        };
        let background: Vec<f32> = (0..w * h).map(|_| 0.3 + 0.2 * noise()).collect();
        (0..count)
            .map(|f| {
                let (cx, cy) = path(f);
                let half = size(f) / 2.0;
                let mut px = background.clone();
                for y in 0..h {
                    for x in 0..w {
                        let (dx, dy) = (x as f64 - cx, y as f64 - cy);
                        if dx.abs() < half && dy.abs() < half {
                            // A checker pattern relative to the square, so it scales with it.
                            let (u, v) = ((dx / half * 2.0).floor() as i64, (dy / half * 2.0).floor() as i64);
                            px[y * w + x] = if (u + v) % 2 == 0 { 0.9 } else { 0.1 };
                        }
                    }
                }
                Gray { w, h, px }.soften()
            })
            .collect()
    }

    #[test]
    fn follows_a_moving_square() {
        let path = |f: usize| (60.0 + f as f64 * 3.0, 90.0 + (f as f64 * 0.2).sin() * 25.0);
        let frames = scene(60, path, |_| 30.0);
        let (x, y) = path(20);
        let got = track(&frames, 20, [x / 320.0, y / 180.0, 30.0 / 320.0, 30.0 / 180.0], false).unwrap();
        assert!(got.lost_before.is_none() && got.lost_after.is_none());
        for (f, spot) in got.spots.iter().enumerate() {
            let s = spot.unwrap();
            let (ex, ey) = path(f);
            assert!((s.x * 320.0 - ex).abs() < 1.0 && (s.y * 180.0 - ey).abs() < 1.0, "frame {f}: {s:?} vs {ex},{ey}");
        }
    }

    #[test]
    fn notices_the_size() {
        let frames = scene(40, |_| (160.0, 90.0), |f| 30.0 + f as f64 * 0.5);
        let got = track(&frames, 0, [0.5, 0.5, 30.0 / 320.0, 30.0 / 180.0], true).unwrap();
        let end = got.spots[39].unwrap();
        assert!((end.scale - 49.5 / 30.0).abs() < 0.15, "{end:?}");
    }

    #[test]
    fn refuses_a_flat_area() {
        let frames = vec![Gray { w: 100, h: 100, px: vec![0.5; 10_000] }];
        assert!(track(&frames, 0, [0.5, 0.5, 0.2, 0.2], false).is_err());
    }

    /// `VVPS_TRACK="file|from|frames|x,y,w,h"`: follows the area through a real file and prints it.
    #[test]
    #[ignore]
    fn real_file() {
        let spec = std::env::var("VVPS_TRACK").unwrap();
        let parts: Vec<&str> = spec.split('|').collect();
        let area: Vec<f64> = parts[3].split(',').map(|v| v.parse().unwrap()).collect();
        let clock = std::time::Instant::now();
        let frames = frames(parts[0], parts[1].parse().unwrap(), parts[2].parse().unwrap(), 30.0, 1.0, 16.0 / 9.0).unwrap();
        let read = clock.elapsed();
        let mut probe = Vec::new();
        let f = &frames[0];
        let (w, h) = (area[2] * f.w as f64, area[3] * f.h as f64);
        let step = (w.max(h) / SAMPLES as f64).max(1.0);
        let (n, m) = ((w / step).round() as usize, (h / step).round() as usize);
        f.patch(area[0] * f.w as f64, area[1] * f.h as f64, n, m, step, &mut probe);
        println!("detail {:.4}", detail(&probe, n, m));
        let got = track(&frames, 0, [area[0], area[1], area[2], area[3]], true).unwrap();
        println!("read {:?}, tracked {:?}, lost {:?}/{:?}", read, clock.elapsed() - read, got.lost_before, got.lost_after);
        for (i, s) in got.spots.iter().enumerate().step_by(15) {
            println!("{i}: {s:?}");
        }
    }

    #[test]
    fn simplify_keeps_the_bends() {
        let values: Vec<(usize, f64)> = (0..21).map(|i| (i, if i <= 10 { i as f64 } else { 20.0 - i as f64 })).collect();
        assert_eq!(simplify(&values, 0.1), vec![0, 10, 20]);
    }
}
