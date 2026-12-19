//! Lines up a separately recorded sound (a microphone, a recorder) with the sound of the camera,
//! by comparing how loud both are over time.

use crate::media::{run, tool};

/// Loudness values a second in the rough search.
const RATE: usize = 100;
/// Samples a second of the sound that is compared.
const PCM: usize = 8000;

/// Mono samples of a stretch of a file.
fn samples(source: &str, from: f64, length: f64) -> Result<Vec<f32>, String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-ss", &format!("{:.3}", from.max(0.0)), "-t", &format!("{length:.3}"), "-i", source]);
    command.args(["-vn", "-ac", "1", "-ar", &PCM.to_string(), "-f", "s16le", "pipe:1"]);
    let raw = run(command)?;
    Ok(raw.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect())
}

/// How loud each 10 ms are (log energy), with the overall level taken out, so a quiet camera
/// microphone and a close microphone look alike.
fn envelope(pcm: &[f32]) -> Vec<f32> {
    let block = PCM / RATE;
    let raw: Vec<f32> = pcm
        .chunks(block)
        .map(|c| (c.iter().map(|v| v * v).sum::<f32>() / c.len().max(1) as f32 + 1e-9).log10())
        .collect();
    // The change of the level marks syllables, claps and steps: that is what both have in common.
    let diff: Vec<f32> = raw.windows(2).map(|w| (w[1] - w[0]).max(0.0)).collect();
    let mean = diff.iter().sum::<f32>() / diff.len().max(1) as f32;
    let spread = (diff.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / diff.len().max(1) as f32).sqrt().max(1e-6);
    diff.iter().map(|v| (v - mean) / spread).collect()
}

/// Correlation of `b` against `a` at a lag (b starts `lag` values later than a), divided by the overlap.
fn score(a: &[f32], b: &[f32], lag: i64) -> (f32, usize) {
    let (start_a, start_b) = if lag >= 0 { (lag as usize, 0) } else { (0, (-lag) as usize) };
    if start_a >= a.len() || start_b >= b.len() {
        return (0.0, 0);
    }
    let n = (a.len() - start_a).min(b.len() - start_b);
    let sum: f32 = a[start_a..start_a + n].iter().zip(&b[start_b..start_b + n]).map(|(x, y)| x * y).sum();
    (sum / n.max(1) as f32, n)
}

pub struct Found {
    /// Seconds: the moment `camera_from` of the camera is at this time in the other file.
    pub other_at: f64,
    /// How clearly the best match stands out from the next best (from about 1.4 on it is sure;
    /// four real takes of a school film gave 1.48 to 2.99, all within 40 ms of a manual sync).
    pub certainty: f64,
}

/// Where in `other` the camera sound from `camera_from` (for `camera_length` seconds) is heard.
pub fn find(camera: &str, camera_from: f64, camera_length: f64, other: &str, other_length: f64) -> Result<Found, String> {
    // 30 s of the camera are plenty to recognise, and keep the search quick.
    let camera_length = camera_length.min(30.0);
    if camera_length < 2.0 {
        return Err("der Clip ist zu kurz zum Vergleichen (mindestens 2 s)".into());
    }
    let cam_pcm = samples(camera, camera_from, camera_length)?;
    let other_pcm = samples(other, 0.0, other_length.min(900.0))?;
    if cam_pcm.len() < PCM || other_pcm.len() < PCM {
        return Err("in einer der Dateien ist kein Ton".into());
    }
    let (cam, oth) = (envelope(&cam_pcm), envelope(&other_pcm));
    // At least 2 s or half the camera clip must lie on each other.
    let need = (cam.len() / 2).max(2 * RATE).min(cam.len());
    let mut scores: Vec<(i64, f32)> = Vec::new();
    for lag in -(cam.len() as i64 - need as i64)..=(oth.len() as i64 - need as i64) {
        let (s, n) = score(&oth, &cam, lag);
        if n >= need {
            scores.push((lag, s));
        }
    }
    let &(best, top) = scores.iter().max_by(|a, b| a.1.total_cmp(&b.1)).ok_or("die Dateien überlappen nicht")?;
    // The next best well away from the best one (more than 0.2 s).
    let second = scores.iter().filter(|(l, _)| (l - best).abs() > (RATE / 5) as i64).map(|s| s.1).fold(f32::MIN, f32::max);
    let certainty = if second > 0.0 { (top / second) as f64 } else { 10.0 };
    // Fine search on the samples themselves, ±15 ms around the rough lag.
    let rough = best * (PCM / RATE) as i64;
    let window = (PCM * 15 / 1000) as i64;
    let cam_part = &cam_pcm[..cam_pcm.len().min(PCM * 20)];
    let energy = |x: &[f32]| -> Vec<f32> { x.iter().map(|v| v.abs()).collect() };
    let (ce, oe) = (energy(cam_part), energy(&other_pcm));
    let fine = (rough - window..=rough + window).max_by(|a, b| score(&oe, &ce, *a).0.total_cmp(&score(&oe, &ce, *b).0)).unwrap_or(rough);
    Ok(Found { other_at: fine as f64 / PCM as f64, certainty })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// With real files: VVPS_SYNC="camera.mp4|sound.wav;…" cargo test real_files -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_files() {
        let pairs = std::env::var("VVPS_SYNC").unwrap_or_default();
        for pair in pairs.split(';').filter(|p| !p.is_empty()) {
            let (camera, other) = pair.split_once('|').unwrap();
            let length = |f: &str| {
                let mut c = tool("ffprobe");
                c.args(["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]);
                String::from_utf8_lossy(&run(c).unwrap()).trim().parse::<f64>().unwrap()
            };
            let started = std::time::Instant::now();
            let found = find(camera, 0.0, length(camera), other, length(other)).unwrap();
            println!("{other}: Kamera 0 s = {:.3} s im Ton, Sicherheit {:.2}, {:?}", found.other_at, found.certainty, started.elapsed());
        }
    }

    /// VVPS_LOUDNESS=file.wav cargo test real_loudness -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_loudness() {
        let file = std::env::var("VVPS_LOUDNESS").unwrap();
        println!("{:?}", crate::media::loudness(std::path::Path::new(&file)).unwrap());
    }

    #[test]
    fn envelope_finds_a_shifted_pattern() {
        // A rhythm of bursts, and the same rhythm 1.37 s later with another level.
        let mut a = vec![0.0f32; PCM * 12];
        let bursts = [0.5, 1.1, 1.4, 2.9, 3.3, 4.8, 6.0, 6.2, 7.7, 9.1];
        for &b in &bursts {
            let s = (b * PCM as f64) as usize;
            for i in 0..800 {
                a[s + i] = ((i as f32) * 0.3).sin() * 0.5;
            }
        }
        let shift = (1.37 * PCM as f64) as usize;
        let mut b = vec![0.0f32; PCM * 14];
        for i in 0..a.len() {
            b[i + shift] = a[i] * 0.2;
        }
        let (ea, eb) = (envelope(&a), envelope(&b));
        let best = (-200..=400).max_by(|x, y| score(&eb, &ea, *x).0.total_cmp(&score(&eb, &ea, *y).0)).unwrap();
        assert!((best - 137).abs() <= 1, "{best}");
    }
}
