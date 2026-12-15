//! Keyframes. The same maths lives in `src/engine/keyframes.ts`.

use serde::{Deserialize, Serialize};

/// How a value travels from one keyframe to the next.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Ease {
    Linear,
    #[default]
    Smooth,
    In,
    Out,
    Hold,
    Back,
    Elastic,
    Bounce,
    /// Free curve; the handles are in `Key::b`.
    Bezier,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Key {
    /// Frames after the start of the clip.
    pub t: u32,
    pub v: f64,
    #[serde(default)]
    pub e: Ease,
    /// Handles of a free curve to the next key, like CSS `cubic-bezier(x1, y1, x2, y2)`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub b: Option<[f64; 4]>,
}

/// What a new free curve starts as: a gentle ease in and out.
pub const BEZIER: [f64; 4] = [0.42, 0.0, 0.58, 1.0];

impl Key {
    #[cfg(test)]
    pub fn new(t: u32, v: f64, e: Ease) -> Self {
        Key { t, v, e, b: None }
    }

    /// Fraction of the way (0 to 1) to the next key after `k` of the time.
    pub fn shape(&self, k: f64) -> f64 {
        match self.e {
            Ease::Bezier => bezier(self.b.unwrap_or(BEZIER), k),
            e => ease(e, k),
        }
    }
}

/// A cubic Bézier curve from (0, 0) to (1, 1): the height at horizontal position `k`.
/// The y handles may leave 0 to 1, which makes the value overshoot.
pub fn bezier(b: [f64; 4], k: f64) -> f64 {
    let k = k.clamp(0.0, 1.0);
    let [x1, y1, x2, y2] = [b[0].clamp(0.0, 1.0), b[1], b[2].clamp(0.0, 1.0), b[3]];
    let (cx, cy) = (3.0 * x1, 3.0 * y1);
    let (bx, by) = (3.0 * (x2 - x1) - cx, 3.0 * (y2 - y1) - cy);
    let (ax, ay) = (1.0 - cx - bx, 1.0 - cy - by);
    let x = |s: f64| ((ax * s + bx) * s + cx) * s;
    let y = |s: f64| ((ay * s + by) * s + cy) * s;
    let slope = |s: f64| (3.0 * ax * s + 2.0 * bx) * s + cx;
    let mut s = k;
    for _ in 0..8 {
        let error = x(s) - k;
        if error.abs() < 1e-7 {
            return y(s);
        }
        let d = slope(s);
        if d.abs() < 1e-6 {
            break;
        }
        s -= error / d;
    }
    // Newton lost its way: bisect.
    let (mut low, mut high) = (0.0, 1.0);
    s = k;
    for _ in 0..40 {
        let error = x(s) - k;
        if error.abs() < 1e-7 {
            break;
        }
        if error > 0.0 {
            high = s;
        } else {
            low = s;
        }
        s = (low + high) / 2.0;
    }
    y(s)
}

pub fn ease(kind: Ease, k: f64) -> f64 {
    let k = k.clamp(0.0, 1.0);
    match kind {
        Ease::Linear | Ease::Bezier => k,
        Ease::Hold => {
            if k >= 1.0 {
                1.0
            } else {
                0.0
            }
        }
        Ease::Smooth => {
            if k < 0.5 {
                4.0 * k * k * k
            } else {
                1.0 - (-2.0 * k + 2.0).powi(3) / 2.0
            }
        }
        Ease::In => k * k * k,
        Ease::Out => 1.0 - (1.0 - k).powi(3),
        Ease::Back => 1.0 + 2.7 * (k - 1.0).powi(3) + 1.7 * (k - 1.0).powi(2),
        Ease::Elastic => {
            if k == 0.0 || k == 1.0 {
                k
            } else {
                2f64.powf(-10.0 * k) * ((k * 10.0 - 0.75) * std::f64::consts::TAU / 3.0).sin() + 1.0
            }
        }
        Ease::Bounce => {
            let (n, d) = (7.5625, 2.75);
            if k < 1.0 / d {
                n * k * k
            } else if k < 2.0 / d {
                let k = k - 1.5 / d;
                n * k * k + 0.75
            } else if k < 2.5 / d {
                let k = k - 2.25 / d;
                n * k * k + 0.9375
            } else {
                let k = k - 2.625 / d;
                n * k * k + 0.984375
            }
        }
    }
}

/// The value `t` frames into the clip; `base` when there are no keyframes.
pub fn value_at(keys: &[Key], t: f64, base: f64) -> f64 {
    let (Some(first), Some(last)) = (keys.first(), keys.last()) else { return base };
    if t <= first.t as f64 {
        return first.v;
    }
    if t >= last.t as f64 {
        return last.v;
    }
    let i = keys.partition_point(|k| (k.t as f64) <= t);
    let (a, b) = (keys[i - 1], keys[i]);
    let k = (t - a.t as f64) / (b.t - a.t) as f64;
    a.v + (b.v - a.v) * a.shape(k)
}

/// Keeps only the frames `from..=to` of a curve and counts them from `from`.
/// The values at both new ends stay what they were.
pub fn slice(keys: &[Key], from: i64, to: i64) -> Vec<Key> {
    if keys.is_empty() {
        return Vec::new();
    }
    let at = |t: i64| value_at(keys, t as f64, 0.0);
    let ease_at = |t: i64| keys.iter().rev().find(|k| (k.t as i64) <= t).map_or((keys[0].e, keys[0].b), |k| (k.e, k.b));
    let mut out: Vec<Key> = keys
        .iter()
        .filter(|k| (k.t as i64) >= from && (k.t as i64) <= to)
        .map(|k| Key { t: (k.t as i64 - from) as u32, ..*k })
        .collect();
    let cut_before = keys.iter().any(|k| (k.t as i64) < from);
    let cut_after = keys.iter().any(|k| (k.t as i64) > to);
    if cut_before && out.first().is_none_or(|k| k.t != 0) {
        let (e, b) = ease_at(from);
        out.insert(0, Key { t: 0, v: at(from), e, b });
    }
    let end = (to - from).max(0) as u32;
    if cut_after && out.last().is_none_or(|k| k.t != end) {
        let (e, b) = ease_at(to);
        out.push(Key { t: end, v: at(to), e, b });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line() -> Vec<Key> {
        vec![Key::new(0, 0.0, Ease::Linear), Key::new(100, 10.0, Ease::Linear)]
    }

    #[test]
    fn interpolates_and_holds_the_ends() {
        assert_eq!(value_at(&line(), 50.0, 7.0), 5.0);
        assert_eq!(value_at(&line(), 400.0, 7.0), 10.0);
        assert_eq!(value_at(&[], 50.0, 7.0), 7.0);
    }

    #[test]
    fn slicing_keeps_the_values_at_the_cut() {
        let right = slice(&line(), 40, 100);
        assert_eq!(right.iter().map(|k| (k.t, k.v)).collect::<Vec<_>>(), [(0, 4.0), (60, 10.0)]);
        let left = slice(&line(), 0, 40);
        assert_eq!(left.iter().map(|k| (k.t, k.v)).collect::<Vec<_>>(), [(0, 0.0), (40, 4.0)]);
    }

    #[test]
    fn free_curves_follow_their_handles() {
        assert!((bezier([0.0, 0.0, 1.0, 1.0], 0.3) - 0.3).abs() < 1e-4);
        assert!(bezier([0.42, 0.0, 0.58, 1.0], 0.25) < 0.25);
        assert!(bezier([0.3, 1.8, 0.7, 1.0], 0.5) > 1.0);
        let keys = [Key { t: 0, v: 0.0, e: Ease::Bezier, b: Some([0.0, 1.0, 1.0, 1.0]) }, Key::new(10, 10.0, Ease::Linear)];
        assert!(value_at(&keys, 2.0, 0.0) > 2.0);
    }

    #[test]
    fn every_curve_starts_and_ends_on_its_keys() {
        use Ease::*;
        for kind in [Linear, Smooth, In, Out, Hold, Back, Elastic, Bounce, Bezier] {
            assert!(ease(kind, 0.0).abs() < 1e-9, "{kind:?}");
            assert!((ease(kind, 1.0) - 1.0).abs() < 1e-9, "{kind:?}");
        }
    }
}
