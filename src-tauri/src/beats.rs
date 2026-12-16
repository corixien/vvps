//! Finds the beat of a piece of music: how loud new sound sets in over time, the tempo that
//! repeats in it, and where its first beat lies. The tempo is taken as constant.

use std::path::Path;

use crate::media::{run, tool};
use crate::model::Beats;

const RATE: f64 = 22_050.0;
const SIZE: usize = 1024;
const HOP: usize = 256;
const SLOWEST: f64 = 60.0;
const FASTEST: f64 = 200.0;

pub fn detect(source: &Path) -> Result<Beats, String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-i"]).arg(source);
    command.args(["-vn", "-ac", "1", "-ar", "22050", "-t", "1200", "-f", "s16le", "pipe:1"]);
    let raw = run(command)?;
    let sound: Vec<f64> = raw.chunks_exact(2).map(|b| f64::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect();
    analyse(&sound).ok_or_else(|| "kein regelmäßiger Takt zu hören".into())
}

/// In-place radix-2 FFT of `SIZE` points.
fn fft(re: &mut [f64], im: &mut [f64]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let (step_im, step_re) = (-2.0 * std::f64::consts::PI / len as f64).sin_cos();
        for start in (0..n).step_by(len) {
            let (mut wr, mut wi) = (1.0, 0.0);
            for k in start..start + len / 2 {
                let m = k + len / 2;
                let (tr, ti) = (re[m] * wr - im[m] * wi, re[m] * wi + im[m] * wr);
                (re[m], im[m]) = (re[k] - tr, im[k] - ti);
                (re[k], im[k]) = (re[k] + tr, im[k] + ti);
                (wr, wi) = (wr * step_re - wi * step_im, wr * step_im + wi * step_re);
            }
        }
        len <<= 1;
    }
}

/// How much new sound sets in, one value per `HOP` samples, without the slowly changing part.
fn onsets(sound: &[f64]) -> Vec<f64> {
    let window: Vec<f64> = (0..SIZE).map(|i| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / SIZE as f64).cos()).collect();
    let mut last = vec![0.0; SIZE / 2];
    let mut flux = Vec::with_capacity(sound.len() / HOP);
    let (mut re, mut im) = (vec![0.0; SIZE], vec![0.0; SIZE]);
    let mut start = 0;
    while start + SIZE <= sound.len() {
        for i in 0..SIZE {
            (re[i], im[i]) = (sound[start + i] * window[i], 0.0);
        }
        fft(&mut re, &mut im);
        let mut rise = 0.0;
        for bin in 0..SIZE / 2 {
            let level = (1.0 + 10.0 * (re[bin] * re[bin] + im[bin] * im[bin]).sqrt()).ln();
            rise += (level - last[bin]).max(0.0);
            last[bin] = level;
        }
        flux.push(rise);
        start += HOP;
    }
    // What is above the average of the half second around it.
    let half = (RATE / HOP as f64 / 4.0) as usize;
    (0..flux.len())
        .map(|i| {
            let around = &flux[i.saturating_sub(half)..(i + half + 1).min(flux.len())];
            (flux[i] - around.iter().sum::<f64>() / around.len() as f64).max(0.0)
        })
        .collect()
}

fn at(values: &[f64], position: f64) -> f64 {
    let i = position as usize;
    let part = position - i as f64;
    values.get(i).map_or(0.0, |&a| a + (values.get(i + 1).copied().unwrap_or(a) - a) * part)
}

fn analyse(sound: &[f64]) -> Option<Beats> {
    let rate = RATE / HOP as f64;
    let env = onsets(sound);
    if env.len() < (rate * 4.0) as usize || env.iter().all(|&v| v < 1e-6) {
        return None;
    }
    let (min, max) = ((rate * 60.0 / FASTEST) as usize, (rate * 60.0 / SLOWEST).ceil() as usize);
    let likeness = |lag: usize| env.iter().zip(&env[lag..]).map(|(a, b)| a * b).sum::<f64>() / (env.len() - lag) as f64;
    // Of tempos that fit equally well, the one nearest a walking pace is the one people tap.
    let weight = |lag: usize| (-0.5 * ((60.0 * rate / lag as f64 / 120.0).log2() / 0.9).powi(2)).exp();
    let rough = (min..=max.min(env.len() / 2)).max_by(|&a, &b| (likeness(a) * weight(a)).total_cmp(&(likeness(b) * weight(b))))?;

    // Fine search: a tenth of a percent off would be a fifth of a second after three minutes.
    let score = |period: f64, phase: f64| {
        let count = ((env.len() as f64 - phase) / period).ceil().max(1.0) as usize;
        (0..count).map(|k| at(&env, phase + k as f64 * period)).sum::<f64>() / count as f64
    };
    let mut best = (0.0, rough as f64, 0.0);
    for step in -100..=100 {
        let period = rough as f64 * (1.0 + f64::from(step) * 0.0003);
        let mut phase = 0.0;
        while phase < period {
            let value = score(period, phase);
            if value > best.0 {
                best = (value, period, phase);
            }
            phase += 1.0;
        }
    }
    let (_, period, phase) = best;
    // An onset is seen when it has moved well into the window.
    let beat = period / rate;
    let first = (phase / rate + (SIZE as f64 * 0.5) / RATE).rem_euclid(beat);
    // Music nearly always sits on a whole tempo; keep it if the measurement is that close.
    let bpm = 60.0 / beat;
    let bpm = if (bpm - bpm.round()).abs() < 0.3 { bpm.round() } else { (bpm * 100.0).round() / 100.0 };
    Some(Beats { bpm, first: (first * 1000.0).round() / 1000.0 })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A short noisy click at every beat over a quiet hum.
    fn clicks(bpm: f64, first: f64, seconds: f64) -> Vec<f64> {
        let mut sound: Vec<f64> = (0..(seconds * RATE) as usize).map(|i| 0.02 * (i as f64 * 0.06).sin()).collect();
        let mut at = first;
        while at < seconds - 0.05 {
            let start = (at * RATE) as usize;
            for (n, sample) in sound.iter_mut().skip(start).take(600).enumerate() {
                *sample += 0.8 * (-(n as f64) / 120.0).exp() * ((n * 7919 % 211) as f64 / 105.0 - 1.0);
            }
            at += 60.0 / bpm;
        }
        sound
    }

    #[test]
    fn finds_tempo_and_first_beat() {
        for (bpm, first) in [(128.0, 0.25), (90.0, 0.4), (150.0, 0.1)] {
            let found = analyse(&clicks(bpm, first, 40.0)).unwrap();
            assert!((found.bpm - bpm).abs() < 0.3, "{bpm}: {found:?}");
            assert!((found.first - first).abs() < 0.03, "{first}: {found:?}");
        }
    }

    #[test]
    fn silence_has_no_beat() {
        assert!(analyse(&vec![0.0; 220_500]).is_none());
    }
}
