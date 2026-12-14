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
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Key {
    /// Frames after the start of the clip.
    pub t: u32,
    pub v: f64,
    #[serde(default)]
    pub e: Ease,
}

pub fn ease(kind: Ease, k: f64) -> f64 {
    let k = k.clamp(0.0, 1.0);
    match kind {
        Ease::Linear => k,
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
    a.v + (b.v - a.v) * ease(a.e, k)
}

/// Keeps only the frames `from..=to` of a curve and counts them from `from`.
/// The values at both new ends stay what they were.
pub fn slice(keys: &[Key], from: i64, to: i64) -> Vec<Key> {
    if keys.is_empty() {
        return Vec::new();
    }
    let at = |t: i64| value_at(keys, t as f64, 0.0);
    let ease_at = |t: i64| keys.iter().rev().find(|k| (k.t as i64) <= t).map_or(keys[0].e, |k| k.e);
    let mut out: Vec<Key> = keys
        .iter()
        .filter(|k| (k.t as i64) >= from && (k.t as i64) <= to)
        .map(|k| Key { t: (k.t as i64 - from) as u32, ..*k })
        .collect();
    let cut_before = keys.iter().any(|k| (k.t as i64) < from);
    let cut_after = keys.iter().any(|k| (k.t as i64) > to);
    if cut_before && out.first().is_none_or(|k| k.t != 0) {
        out.insert(0, Key { t: 0, v: at(from), e: ease_at(from) });
    }
    let end = (to - from).max(0) as u32;
    if cut_after && out.last().is_none_or(|k| k.t != end) {
        out.push(Key { t: end, v: at(to), e: ease_at(to) });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line() -> Vec<Key> {
        vec![Key { t: 0, v: 0.0, e: Ease::Linear }, Key { t: 100, v: 10.0, e: Ease::Linear }]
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
    fn every_curve_starts_and_ends_on_its_keys() {
        use Ease::*;
        for kind in [Linear, Smooth, In, Out, Hold, Back, Elastic, Bounce] {
            assert!(ease(kind, 0.0).abs() < 1e-9, "{kind:?}");
            assert!((ease(kind, 1.0) - 1.0).abs() < 1e-9, "{kind:?}");
        }
    }
}
