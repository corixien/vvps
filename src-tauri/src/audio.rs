//! Export sound: ffmpeg mixes all clips and joins them with the rendered picture.
//! The webview only renders video, so long projects need no audio in memory.

use std::path::Path;

use crate::media::{run, tool};
use crate::model::{Clip, Project, Track};

struct Sound<'a> {
    path: &'a str,
    clip: &'a Clip,
    fade_in: u32,
    fade_out: u32,
}

/// Clips that are heard, with their fades. A transition also fades the sound.
fn sounds(project: &Project) -> Vec<Sound<'_>> {
    let fades = |track: &Track, i: usize| {
        let clip = &track.clips[i];
        let into = clip.transition.as_ref().map_or(0, |t| t.duration / 2);
        let out = track
            .clips
            .get(i + 1)
            .filter(|next| next.start == clip.end())
            .and_then(|next| next.transition.as_ref())
            .map_or(0, |t| t.duration / 2);
        (clip.fade_in.max(into), clip.fade_out.max(out))
    };
    let mut list = Vec::new();
    for track in project.timeline.tracks.iter().filter(|t| !t.muted) {
        for (i, clip) in track.clips.iter().enumerate() {
            let media = project.media.iter().find(|m| m.id == clip.media);
            let Some(media) = media.filter(|m| m.has_audio && clip.volume > 0.0) else { continue };
            let (fade_in, fade_out) = fades(track, i);
            list.push(Sound { path: &media.path, clip, fade_in, fade_out });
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

/// Returns the input files and the filter graph ending in `[a]`, or `None` for silence.
pub fn graph(project: &Project) -> Option<(Vec<String>, String)> {
    let sounds = sounds(project);
    if sounds.is_empty() {
        return None;
    }
    let fps = project.timeline.fps as f64;
    let total = project.length() as f64 / fps;
    let mut inputs: Vec<String> = Vec::new();
    for s in &sounds {
        if !inputs.iter().any(|i| i == s.path) {
            inputs.push(s.path.to_string());
        }
    }
    let mut graph = Vec::new();
    // Input 0 is the picture, so media files start at 1.
    let mut labels = vec![String::new(); sounds.len()];
    for (n, path) in inputs.iter().enumerate() {
        let users: Vec<usize> = (0..sounds.len()).filter(|&i| sounds[i].path == path).collect();
        if users.len() == 1 {
            labels[users[0]] = format!("[{}:a:0]", n + 1);
        } else {
            let outs: String = users.iter().map(|i| format!("[s{i}]")).collect();
            graph.push(format!("[{}:a:0]asplit={}{outs}", n + 1, users.len()));
            for i in users {
                labels[i] = format!("[s{i}]");
            }
        }
    }
    for (i, s) in sounds.iter().enumerate() {
        let c = s.clip;
        let length = c.duration as f64 / fps;
        let mut chain = format!(
            "{}atrim=start={:.6}:duration={:.6},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo{},atrim=duration={length:.6},volume={:.4}",
            labels[i],
            c.offset,
            length * c.speed,
            tempo(c.speed),
            c.volume,
        );
        if s.fade_in > 0 {
            chain.push_str(&format!(",afade=t=in:d={:.6}", s.fade_in as f64 / fps));
        }
        if s.fade_out > 0 {
            let d = s.fade_out as f64 / fps;
            chain.push_str(&format!(",afade=t=out:st={:.6}:d={d:.6}", (length - d).max(0.0)));
        }
        let delay = (c.start as f64 / fps * 1000.0).round() as u64;
        chain.push_str(&format!(",adelay={delay}:all=1[c{i}]"));
        graph.push(chain);
    }
    let mixed: String = (0..sounds.len()).map(|i| format!("[c{i}]")).collect();
    let mix = if sounds.len() == 1 {
        String::new()
    } else {
        format!("amix=inputs={}:normalize=0:duration=longest,", sounds.len())
    };
    graph.push(format!("{mixed}{mix}alimiter=limit=0.97,apad,atrim=duration={total:.6}[a]"));
    Some((inputs, graph.join(";\n")))
}

/// Writes the final file from the silent `picture` and the project's sound.
pub fn mux(project: &Project, picture: &Path, out: &Path) -> Result<(), String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-y", "-i"]).arg(picture);
    let script = picture.with_extension("filter");
    match graph(project) {
        Some((inputs, graph)) => {
            for input in inputs {
                command.args(["-i", &input]);
            }
            std::fs::write(&script, graph).map_err(|e| e.to_string())?;
            command.arg("-/filter_complex").arg(&script);
            command.args(["-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k"]);
        }
        None => {
            command.args(["-c", "copy"]);
        }
    }
    command.args(["-movflags", "+faststart"]).arg(out);
    let result = run(command).map(|_| ());
    let _ = std::fs::remove_file(script);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Media, MediaKind, Transition};

    #[test]
    fn builds_one_chain_per_clip_and_reuses_inputs() {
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
        });
        let clip = |id: &str, start| Clip {
            id: id.into(),
            media: "v".into(),
            start,
            duration: 30,
            ..Clip::default()
        };
        let mut second = clip("b", 30);
        second.transition = Some(Transition { id: "blitz".into(), duration: 20 });
        second.speed = 5.0;
        p.timeline.tracks[1].clips = vec![clip("a", 0), second];
        let (inputs, graph) = graph(&p).unwrap();
        assert_eq!(inputs, ["v.mp4"]);
        assert!(graph.contains("[1:a:0]asplit=2[s0][s1]"));
        assert!(graph.contains("afade=t=out:st=0.666667:d=0.333333"));
        assert!(graph.contains(",atempo=2,atempo=2,atempo=1.250000"));
        assert!(graph.contains("adelay=1000:all=1[c1]"));
        assert!(graph.ends_with("atrim=duration=2.000000[a]"));
    }

    #[test]
    fn a_muted_project_has_no_graph() {
        assert!(graph(&Project::new("x")).is_none());
    }
}
