//! Export sound: ffmpeg mixes all clips. The webview only renders video, so long
//! projects need no audio in memory. The same file also prepares processed sound
//! for clips with audio effects, which preview and export then both play.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::anim::{self, Ease};
use crate::effects;
use crate::model::{Clip, Project, Track};

/// The ffmpeg filter for a clip's audio effects, `None` if it has none.
pub fn effect_chain(clip: &Clip) -> Option<String> {
    let mut chain = Vec::new();
    for effect in clip.effects.iter().filter(|e| e.on) {
        let values = effects::values(&effect.kind, &effect.params);
        let v = |key: &str| values.get(key).and_then(Value::as_f64).unwrap_or(0.0);
        match effect.kind.as_str() {
            "denoise" => chain.push(format!("afftdn=nr={:.1}:nf=-28", v("amount"))),
            "equalizer" => chain.push(format!(
                "bass=g={:.1},equalizer=f=1200:t=q:w=1:g={:.1},treble=g={:.1}",
                v("bass"),
                v("mid"),
                v("treble")
            )),
            "compressor" => chain.push(format!(
                "acompressor=threshold={:.1}dB:ratio={:.2}:makeup={:.3}",
                v("threshold"),
                v("ratio"),
                10f64.powf(v("gain") / 20.0)
            )),
            "voice" => {
                let a = v("amount");
                chain.push(format!(
                    "highpass=f=85,acompressor=threshold=-21dB:ratio={:.2}:makeup={:.2},equalizer=f=3200:t=q:w=1:g={:.1}",
                    1.0 + 3.0 * a,
                    1.0 + a,
                    4.0 * a
                ));
            }
            "lowcut" => {
                if v("low") > 0.0 {
                    chain.push(format!("highpass=f={:.0}", v("low")));
                }
                if v("high") < 20_000.0 {
                    chain.push(format!("lowpass=f={:.0}", v("high")));
                }
            }
            "echo" => chain.push(format!("aecho=0.8:0.9:{:.0}:{:.2}", v("delay"), v("decay").max(0.01))),
            "loudness" => chain.push(format!("loudnorm=I={:.1}:TP=-1.5:LRA=11,aresample=48000", v("target"))),
            _ => {}
        }
    }
    (!chain.is_empty()).then(|| chain.join(","))
}

/// Where the processed sound of a source lives. The name changes with the filter.
pub fn processed_path(dir: &Path, source: &str, chain: &str) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    (source, chain).hash(&mut hasher);
    dir.join("proxies").join(format!("fx-{:016x}.mp4", hasher.finish()))
}

struct Sound<'a> {
    path: String,
    clip: &'a Clip,
    track_volume: f64,
    fade_in: u32,
    fade_out: u32,
}

/// Clips that are heard, with their fades. A transition also fades the sound.
fn sounds<'a>(project: &'a Project, dir: &Path) -> Vec<Sound<'a>> {
    let fades = |track: &Track, i: usize| {
        let clip = &track.clips[i];
        // On a cut the sound crosses over for half the length of the transition on each side;
        // at a loose end it fades for the whole length.
        let touching_before = i > 0 && track.clips[i - 1].end() == clip.start;
        let touching_after = track.clips.get(i + 1).is_some_and(|next| next.start == clip.end());
        let into = if touching_before {
            track.cut_transition(i - 1).map_or(0, |t| t.duration / 2)
        } else {
            clip.transition.as_ref().map_or(0, |t| t.duration)
        };
        let out = if touching_after {
            track.cut_transition(i).map_or(0, |t| t.duration / 2)
        } else {
            clip.transition_out.as_ref().map_or(0, |t| t.duration)
        };
        (clip.fade_in.max(into), clip.fade_out.max(out))
    };
    let mut list = Vec::new();
    for track in project.timeline.tracks.iter().filter(|t| project.timeline.plays(t) && t.volume > 0.0) {
        for (i, clip) in track.clips.iter().enumerate() {
            let audible = clip.volume > 0.0 || clip.keys.contains_key("volume");
            let Some(media) = project.media(&clip.media).filter(|m| m.has_audio && audible) else { continue };
            let (fade_in, fade_out) = fades(track, i);
            let path = match effect_chain(clip) {
                Some(chain) => processed_path(dir, &media.path, &chain).display().to_string(),
                None => media.path.clone(),
            };
            list.push(Sound { path, clip, track_volume: track.volume, fade_in, fade_out });
        }
    }
    list
}

/// ffmpeg's atempo works best between 0.5 and 2, so larger changes are chained.
fn tempo(mut speed: f64) -> String {
    let mut chain = String::new();
    while speed > 2.0 {
        chain.push_str(",atempo=2");
        speed /= 2.0;
    }
    while speed < 0.5 {
        chain.push_str(",atempo=0.5");
        speed /= 0.5;
    }
    if (speed - 1.0).abs() > 1e-6 {
        chain.push_str(&format!(",atempo={speed:.6}"));
    }
    chain
}

/// A volume curve as an ffmpeg expression over the clip's own time.
fn volume_expression(clip: &Clip, fps: u32) -> Option<String> {
    let keys = clip.keys.get("volume")?;
    let (first, last) = (keys.first()?, keys.last()?);
    let at = |frame: f64| frame / fps as f64;
    let mut parts = vec![format!("{:.4}*lt(t,{:.4})", first.v, at(first.t as f64))];
    for pair in keys.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        // Curved eases become a few straight pieces.
        let steps = if matches!(a.e, Ease::Linear | Ease::Hold) { 1 } else { 6 };
        for i in 0..steps {
            let point = |n: u32| {
                let k = n as f64 / steps as f64;
                let t = a.t as f64 + (b.t - a.t) as f64 * k;
                (at(t), a.v + (b.v - a.v) * a.shape(k))
            };
            let ((t0, v0), (t1, v1)) = (point(i), point(i + 1));
            let value = if a.e == Ease::Hold {
                format!("{v0:.4}")
            } else {
                format!("({v0:.4}+{:.4}*(t-{t0:.4})/{:.4})", v1 - v0, t1 - t0)
            };
            parts.push(format!("{value}*gte(t,{t0:.4})*lt(t,{t1:.4})"));
        }
    }
    parts.push(format!("{:.4}*gte(t,{:.4})", last.v, at(last.t as f64)));
    Some(parts.join("+"))
}

/// Source and output length of the pieces a clip is cut into; one unless the speed changes.
fn pieces(clip: &Clip, fps: u32) -> Vec<(f64, f64, f64)> {
    let count = if clip.keys.contains_key("speed") {
        ((clip.duration as f64 / fps as f64 / 0.2).ceil() as u32).clamp(1, 120).min(clip.duration)
    } else {
        1
    };
    (0..count)
        .map(|i| {
            let (a, b) = (clip.duration * i / count, clip.duration * (i + 1) / count);
            let from = clip.offset + clip.source_span(a, fps);
            let to = clip.offset + clip.source_span(b, fps);
            (from, to - from, (b - a) as f64 / fps as f64)
        })
        .collect()
}

/// Input files and a filter graph ending in `[a]` for the seconds `from..to`,
/// or `None` for silence. `first` is the ffmpeg index of the first of the files.
pub fn graph(project: &Project, dir: &Path, from: f64, to: f64, first: usize) -> Option<(Vec<String>, String)> {
    let fps = project.timeline.fps;
    let sounds = sounds(project, dir);
    if sounds.is_empty() {
        return None;
    }
    let mut inputs: Vec<String> = Vec::new();
    // Which input each piece of each sound reads.
    let mut taps: Vec<(usize, usize)> = Vec::new();
    let cut: Vec<Vec<(f64, f64, f64)>> = sounds.iter().map(|s| pieces(s.clip, fps)).collect();
    for (i, s) in sounds.iter().enumerate() {
        let n = match inputs.iter().position(|p| *p == s.path) {
            Some(n) => n,
            None => {
                inputs.push(s.path.clone());
                inputs.len() - 1
            }
        };
        taps.extend((0..cut[i].len()).map(|_| (n, i)));
    }
    let mut graph = Vec::new();
    let mut labels: Vec<Vec<String>> = vec![Vec::new(); sounds.len()];
    for n in 0..inputs.len() {
        let users: Vec<usize> = taps.iter().filter(|t| t.0 == n).map(|t| t.1).collect();
        let source = format!("[{}:a:0]", n + first);
        if users.len() == 1 {
            labels[users[0]].push(source);
        } else {
            let outs: String = (0..users.len()).map(|k| format!("[s{n}_{k}]")).collect();
            graph.push(format!("{source}asplit={}{outs}", users.len()));
            for (k, &i) in users.iter().enumerate() {
                labels[i].push(format!("[s{n}_{k}]"));
            }
        }
    }
    for (i, s) in sounds.iter().enumerate() {
        let c = s.clip;
        let length = c.duration as f64 / fps as f64;
        let trim = |label: &str, (start, material, out): (f64, f64, f64)| {
            format!(
                "{label}atrim=start={start:.6}:duration={material:.6},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo{},atrim=duration={out:.6}",
                tempo(material / out)
            )
        };
        let mut chain = if cut[i].len() == 1 {
            trim(&labels[i][0], cut[i][0])
        } else {
            for (k, piece) in cut[i].iter().enumerate() {
                // Short pieces are padded so the parts join without gaps. The padding has an end:
                // an endless one (plain `apad`) kept ffmpeg running forever behind `atrim`.
                graph.push(format!("{},apad=whole_dur={:.6},atrim=duration={:.6}[p{i}_{k}]", trim(&labels[i][k], *piece), piece.2, piece.2));
            }
            let parts: String = (0..cut[i].len()).map(|k| format!("[p{i}_{k}]")).collect();
            format!("{parts}concat=n={}:v=0:a=1", cut[i].len())
        };
        match volume_expression(c, fps) {
            Some(curve) => chain.push_str(&format!(",volume='({curve})*{:.4}':eval=frame", s.track_volume)),
            None => chain.push_str(&format!(",volume={:.4}", c.volume * s.track_volume)),
        }
        if c.pan.abs() > 1e-3 || c.keys.contains_key("pan") {
            let pan = anim::value_at(c.keys.get("pan").map_or(&[], Vec::as_slice), 0.0, c.pan);
            chain.push_str(&format!(",stereotools=balance_out={pan:.3}"));
        }
        if s.fade_in > 0 {
            chain.push_str(&format!(",afade=t=in:d={:.6}", s.fade_in as f64 / fps as f64));
        }
        if s.fade_out > 0 {
            let d = s.fade_out as f64 / fps as f64;
            chain.push_str(&format!(",afade=t=out:st={:.6}:d={d:.6}", (length - d).max(0.0)));
        }
        let delay = (c.start as f64 / fps as f64 * 1000.0).round() as u64;
        chain.push_str(&format!(",adelay={delay}:all=1[c{i}]"));
        graph.push(chain);
    }
    let mixed: String = (0..sounds.len()).map(|i| format!("[c{i}]")).collect();
    let mix = if sounds.len() == 1 {
        String::new()
    } else {
        format!("amix=inputs={}:normalize=0:duration=longest,", sounds.len())
    };
    graph.push(format!(
        "{mixed}{mix}alimiter=limit=0.97,apad=whole_dur={to:.6},atrim=start={from:.6}:end={to:.6},asetpts=PTS-STARTPTS[a]"
    ));
    Some((inputs, graph.join(";\n")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anim::Key;
    use crate::model::{Effect, Media, MediaKind, TrackKind, Transition};

    fn project() -> Project {
        let mut p = Project::new("x");
        p.media.push(Media {
            id: "v".into(),
            name: "v".into(),
            path: "v.mp4".into(),
            kind: MediaKind::Video,
            duration: 10.0,
            width: 1,
            height: 1,
            has_audio: true,
            preview: None,
            full: None,
            error: None,
            revision: 0,
            peaks: None,
            strip: None,
            credit: None,
        });
        p
    }

    fn clip(id: &str, start: u32) -> Clip {
        Clip { id: id.into(), media: "v".into(), start, duration: 30, ..Clip::default() }
    }

    #[test]
    fn builds_one_chain_per_clip_and_reuses_inputs() {
        let mut p = project();
        let mut second = clip("b", 30);
        second.transition = Some(Transition { id: "blitz".into(), duration: 20, offset: 0.0 });
        second.speed = 5.0;
        p.timeline.tracks[1].clips = vec![clip("a", 0), second];
        let (inputs, graph) = graph(&p, Path::new("."), 0.0, 2.0, 1).unwrap();
        assert_eq!(inputs, ["v.mp4"]);
        assert!(graph.contains("[1:a:0]asplit=2[s0_0][s0_1]"), "{graph}");
        assert!(graph.contains("afade=t=out:st=0.666667:d=0.333333"));
        assert!(graph.contains(",atempo=2,atempo=2,atempo=1.250000"));
        assert!(graph.contains("adelay=1000:all=1[c1]"));
        assert!(graph.ends_with("atrim=start=0.000000:end=2.000000,asetpts=PTS-STARTPTS[a]"));
        // Endless padding behind atrim kept ffmpeg running forever on a large mix.
        assert!(graph.contains("apad=whole_dur=2.000000,atrim=start="), "{graph}");
        assert!(!graph.contains("apad,"), "{graph}");
    }

    #[test]
    fn speed_and_volume_curves_become_pieces_and_an_expression() {
        let mut p = project();
        let mut c = clip("a", 0);
        c.keys.insert("speed".into(), vec![Key::new(0, 1.0, Ease::Linear), Key::new(30, 2.0, Ease::Linear)]);
        c.keys.insert("volume".into(), vec![Key::new(0, 0.0, Ease::Linear), Key::new(30, 1.0, Ease::Linear)]);
        p.timeline.tracks[1].clips = vec![c];
        let (_, graph) = graph(&p, Path::new("."), 0.0, 1.0, 1).unwrap();
        assert!(graph.contains("concat=n=5:v=0:a=1"), "{graph}");
        assert!(graph.contains("*gte(t,0.0000)*lt(t,1.0000)"), "{graph}");
    }

    #[test]
    fn audio_effects_read_a_processed_copy() {
        let mut p = project();
        let mut c = clip("a", 0);
        c.effects.push(Effect { id: "e1".into(), kind: "denoise".into(), on: true, params: Default::default() });
        assert_eq!(effect_chain(&c).unwrap(), "afftdn=nr=12.0:nf=-28");
        p.timeline.tracks[1].clips = vec![c];
        let (inputs, _) = graph(&p, Path::new("proj"), 0.0, 1.0, 1).unwrap();
        assert!(inputs[0].contains("fx-"), "{inputs:?}");
    }

    #[test]
    fn solo_silences_the_other_tracks() {
        let mut project = Project::new("x");
        project.timeline.tracks.push(Track::new("A1", TrackKind::Audio));
        project.timeline.tracks.push(Track::new("A2", TrackKind::Audio));
        assert!(project.timeline.tracks.iter().all(|t| project.timeline.plays(t)));
        project.timeline.tracks[1].solo = true;
        assert!(!project.timeline.plays(&project.timeline.tracks[0]));
        assert!(project.timeline.plays(&project.timeline.tracks[1]));
        project.timeline.tracks[1].muted = true;
        assert!(!project.timeline.plays(&project.timeline.tracks[1]));
    }

    #[test]
    fn a_muted_project_has_no_graph() {
        assert!(graph(&Project::new("x"), Path::new("."), 0.0, 1.0, 1).is_none());
    }
}
