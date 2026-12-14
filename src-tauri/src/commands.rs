//! Every change to the timeline. The window and Claude (MCP) both go through here.
//! Times in commands are seconds; they are snapped to whole frames.

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::model::{Clip, Fit, Marker, MediaKind, Project, Track, TrackKind, Transition};

pub struct TransitionInfo {
    pub id: String,
    pub name: String,
    pub group: String,
    pub duration: f64,
}

pub static TRANSITIONS: LazyLock<Vec<TransitionInfo>> = LazyLock::new(|| {
    let raw: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../src/engine/transitions.json"))
            .expect("transitions.json");
    raw.iter()
        .map(|t| TransitionInfo {
            id: t["id"].as_str().unwrap_or_default().into(),
            name: t["name"].as_str().unwrap_or_default().into(),
            group: t["group"].as_str().unwrap_or_default().into(),
            duration: t["duration"].as_f64().unwrap_or(0.8),
        })
        .collect()
});

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case", deny_unknown_fields)]
pub enum Command {
    AddClip {
        media: String,
        track: Option<String>,
        at: Option<f64>,
        offset: Option<f64>,
        duration: Option<f64>,
        #[serde(default)]
        insert: bool,
        params: Option<Map<String, Value>>,
    },
    Split {
        at: f64,
        clip: Option<String>,
    },
    Trim {
        clip: String,
        start: Option<f64>,
        end: Option<f64>,
        #[serde(default)]
        ripple: bool,
    },
    Move {
        clip: String,
        at: Option<f64>,
        track: Option<String>,
    },
    Delete {
        clip: String,
        #[serde(default)]
        ripple: bool,
    },
    CutRange {
        from: f64,
        to: f64,
    },
    SetClip {
        clip: String,
        volume: Option<f64>,
        opacity: Option<f64>,
        scale: Option<f64>,
        x: Option<f64>,
        y: Option<f64>,
        rotation: Option<f64>,
        speed: Option<f64>,
        brightness: Option<f64>,
        contrast: Option<f64>,
        saturation: Option<f64>,
        fit: Option<Fit>,
        fade_in: Option<f64>,
        fade_out: Option<f64>,
        params: Option<Map<String, Value>>,
    },
    SetTransition {
        clip: String,
        transition: Option<String>,
        duration: Option<f64>,
    },
    AddTrack {
        kind: TrackKind,
    },
    SetTrack {
        track: String,
        muted: Option<bool>,
        hidden: Option<bool>,
    },
    AddMarker {
        at: f64,
        text: String,
    },
    UpdateMarker {
        id: String,
        text: Option<String>,
        done: Option<bool>,
    },
    RemoveMarker {
        id: String,
    },
    SetProject {
        name: Option<String>,
        width: Option<u32>,
        height: Option<u32>,
        fps: Option<u32>,
    },
}

fn frames(seconds: f64, fps: u32) -> Result<u32, String> {
    if !seconds.is_finite() || seconds < 0.0 || seconds > 86_400.0 {
        return Err(format!("ungültige Zeit: {seconds}"));
    }
    Ok((seconds * fps as f64).round() as u32)
}

fn find(project: &Project, id: &str) -> Result<(usize, usize), String> {
    project
        .timeline
        .tracks
        .iter()
        .enumerate()
        .find_map(|(t, track)| track.clips.iter().position(|c| c.id == id).map(|c| (t, c)))
        .ok_or_else(|| format!("Clip {id} gibt es nicht"))
}

fn track_index(project: &Project, id: &str) -> Result<usize, String> {
    project
        .timeline
        .tracks
        .iter()
        .position(|t| t.id == id)
        .ok_or_else(|| format!("Spur {id} gibt es nicht"))
}

/// Source length in seconds, `None` for stills.
fn source_length(project: &Project, media: &str) -> Result<Option<f64>, String> {
    let m = project
        .media
        .iter()
        .find(|m| m.id == media)
        .ok_or_else(|| format!("Medium {media} gibt es nicht"))?;
    Ok((!matches!(m.kind, MediaKind::Image | MediaKind::Graphic)).then_some(m.duration))
}

fn check_free(track: &Track, clip: &Clip) -> Result<(), String> {
    match track
        .clips
        .iter()
        .find(|c| c.id != clip.id && c.start < clip.end() && clip.start < c.end())
    {
        Some(c) => Err(format!("Platz auf {} ist von Clip {} belegt", track.id, c.id)),
        None => Ok(()),
    }
}

/// Merges the given values into the clip; `null` goes back to the default.
fn set_params(project: &Project, clip: &mut Clip, params: Map<String, Value>) -> Result<(), String> {
    let graphic = project.media.iter().any(|m| m.id == clip.media && m.kind == MediaKind::Graphic);
    if !graphic {
        return Err("params gibt es nur bei Grafiken".into());
    }
    for (key, value) in params {
        match value {
            Value::Null => clip.params.remove(&key),
            Value::String(_) | Value::Number(_) => clip.params.insert(key, value),
            _ => return Err(format!("params.{key}: nur Text oder Zahl")),
        };
    }
    Ok(())
}

/// The topmost video track that is free there, or a new one above.
fn free_video_track(project: &mut Project, start: u32, end: u32) -> usize {
    let free = project.timeline.tracks.iter().position(|t| {
        t.kind == TrackKind::Video && t.clips.iter().all(|c| c.end() <= start || c.start >= end)
    });
    free.unwrap_or_else(|| {
        let n = 1 + project.timeline.tracks.iter().filter(|t| t.kind == TrackKind::Video).count();
        let track = Track { id: format!("V{n}"), kind: TrackKind::Video, muted: false, hidden: false, clips: Vec::new() };
        project.timeline.tracks.insert(0, track);
        0
    })
}

fn sort(track: &mut Track) {
    track.clips.sort_by_key(|c| c.start);
}

/// Splits one clip in place; `at` must lie strictly inside it.
fn split_at(project: &mut Project, track: usize, index: usize, at: u32) {
    let fps = project.timeline.fps as f64;
    let id = project.fresh_id("c");
    let clips = &mut project.timeline.tracks[track].clips;
    let left = &mut clips[index];
    let mut right = left.clone();
    let left_len = at - left.start;
    right.id = id;
    right.start = at;
    right.duration = left.duration - left_len;
    right.offset = left.offset + left_len as f64 / fps * left.speed;
    right.transition = None;
    right.fade_in = 0;
    right.fade_out = left.fade_out.min(right.duration);
    left.duration = left_len;
    left.fade_out = 0;
    left.fade_in = left.fade_in.min(left_len);
    clips.insert(index + 1, right);
}

fn shift_from(track: &mut Track, from: u32, by: i64, except: Option<&str>) {
    for c in &mut track.clips {
        if c.start >= from && Some(c.id.as_str()) != except {
            c.start = (c.start as i64 + by).max(0) as u32;
        }
    }
}

/// Applies one command and says in a short sentence what happened.
pub fn apply(project: &mut Project, command: Command) -> Result<String, String> {
    let fps = project.timeline.fps;
    let secs = |f: u32| f as f64 / fps as f64;
    match command {
        Command::AddClip { media, track, at, offset, duration, insert, params } => {
            let length = source_length(project, &media)?;
            let kind = project.media.iter().find(|m| m.id == media).map(|m| m.kind);
            let graphic = kind == Some(MediaKind::Graphic);
            let t = match track {
                Some(id) => track_index(project, &id)?,
                // Graphics lie above the picture, wherever there is room.
                None if graphic => {
                    let start = frames(at.unwrap_or(0.0), fps)?;
                    let end = start + frames(duration.unwrap_or(4.0), fps)?.max(1);
                    free_video_track(project, start, end)
                }
                None => track_index(project, if kind == Some(MediaKind::Audio) { "A1" } else { "V1" })?,
            };
            if (project.timeline.tracks[t].kind == TrackKind::Audio) != (kind == Some(MediaKind::Audio)) {
                return Err("Ton gehört auf A-Spuren, Bild und Video auf V-Spuren".into());
            }
            let offset = offset.unwrap_or(0.0).max(0.0);
            let available = length.map(|l| l - offset);
            if available.is_some_and(|a| a <= 0.0) {
                return Err("offset liegt hinter dem Ende der Quelle".into());
            }
            let seconds = duration.or(available).unwrap_or(if graphic { 4.0 } else { 5.0 });
            let seconds = available.map_or(seconds, |a| seconds.min(a));
            let start = match at {
                Some(at) => frames(at, fps)?,
                None if graphic => 0,
                None => project.timeline.tracks[t].clips.last().map_or(0, Clip::end),
            };
            let mut clip = Clip {
                id: project.fresh_id("c"),
                media,
                start,
                duration: frames(seconds, fps)?.max(1),
                offset,
                ..Clip::default()
            };
            if let Some(params) = params {
                set_params(project, &mut clip, params)?;
            }
            if insert {
                if let Some(i) = project.timeline.tracks[t]
                    .clips
                    .iter()
                    .position(|c| c.start < start && start < c.end())
                {
                    split_at(project, t, i, start);
                }
                shift_from(&mut project.timeline.tracks[t], start, clip.duration as i64, None);
            }
            let track = &mut project.timeline.tracks[t];
            check_free(track, &clip)?;
            let said = format!(
                "Clip {} auf {} von {:.2}s bis {:.2}s",
                clip.id,
                track.id,
                secs(clip.start),
                secs(clip.end())
            );
            track.clips.push(clip);
            sort(track);
            Ok(said)
        }
        Command::Split { at, clip } => {
            let at = frames(at, fps)?;
            let targets: Vec<String> = match clip {
                Some(id) => vec![id],
                None => project
                    .timeline
                    .tracks
                    .iter()
                    .flat_map(|t| &t.clips)
                    .filter(|c| c.start < at && at < c.end())
                    .map(|c| c.id.clone())
                    .collect(),
            };
            if targets.is_empty() {
                return Err("an dieser Stelle liegt kein Clip".into());
            }
            for id in &targets {
                let (t, i) = find(project, id)?;
                let c = &project.timeline.tracks[t].clips[i];
                if at <= c.start || at >= c.end() {
                    return Err(format!("{:.2}s liegt nicht innerhalb von Clip {id}", secs(at)));
                }
                split_at(project, t, i, at);
            }
            Ok(format!("{} Clip(s) bei {:.2}s geteilt", targets.len(), secs(at)))
        }
        Command::Trim { clip, start, end, ripple } => {
            let (t, i) = find(project, &clip)?;
            let old = project.timeline.tracks[t].clips[i].clone();
            let mut new = old.clone();
            let new_start = start.map(|s| frames(s, fps)).transpose()?.unwrap_or(old.start);
            let new_end = end.map(|e| frames(e, fps)).transpose()?.unwrap_or(old.end());
            if new_end <= new_start {
                return Err("Ende muss nach dem Anfang liegen".into());
            }
            new.offset = old.offset + (new_start as f64 - old.start as f64) / fps as f64 * old.speed;
            let length = source_length(project, &old.media)?;
            if length.is_some() && new.offset < -1e-6 {
                return Err("davor gibt es kein Material mehr".into());
            }
            new.offset = new.offset.max(0.0);
            new.start = new_start;
            new.duration = new_end - new_start;
            if let Some(length) = length {
                let used = new.offset + new.duration as f64 / fps as f64 * new.speed;
                if used > length + 0.5 / fps as f64 * new.speed + 1e-6 {
                    return Err(format!("Quelle ist nur {length:.2}s lang"));
                }
            }
            new.fade_in = new.fade_in.min(new.duration);
            new.fade_out = new.fade_out.min(new.duration);
            let track = &mut project.timeline.tracks[t];
            if ripple {
                // The clip keeps its place, everything behind it follows.
                new.start = old.start;
                shift_from(track, old.end(), new.duration as i64 - old.duration as i64, Some(&old.id));
            }
            check_free(track, &new)?;
            let said = format!("Clip {clip} läuft jetzt von {:.2}s bis {:.2}s", secs(new.start), secs(new.end()));
            track.clips[i] = new;
            sort(track);
            Ok(said)
        }
        Command::Move { clip, at, track } => {
            let (t, i) = find(project, &clip)?;
            let target = match track {
                Some(id) => track_index(project, &id)?,
                None => t,
            };
            if project.timeline.tracks[target].kind != project.timeline.tracks[t].kind {
                return Err("Ton und Bild können nicht auf die Spurart des anderen".into());
            }
            let mut moved = project.timeline.tracks[t].clips[i].clone();
            if let Some(at) = at {
                moved.start = frames(at, fps)?;
            }
            check_free(&project.timeline.tracks[target], &moved)?;
            project.timeline.tracks[t].clips.remove(i);
            let said = format!("Clip {clip} jetzt auf {} bei {:.2}s", project.timeline.tracks[target].id, secs(moved.start));
            project.timeline.tracks[target].clips.push(moved);
            sort(&mut project.timeline.tracks[target]);
            Ok(said)
        }
        Command::Delete { clip, ripple } => {
            let (t, i) = find(project, &clip)?;
            let track = &mut project.timeline.tracks[t];
            let gone = track.clips.remove(i);
            if ripple {
                shift_from(track, gone.end(), -(gone.duration as i64), None);
            }
            Ok(format!("Clip {clip} gelöscht"))
        }
        Command::CutRange { from, to } => {
            let (from, to) = (frames(from, fps)?, frames(to, fps)?);
            if to <= from {
                return Err("to muss größer als from sein".into());
            }
            let length = (to - from) as i64;
            for t in 0..project.timeline.tracks.len() {
                for at in [from, to] {
                    if let Some(i) = project.timeline.tracks[t]
                        .clips
                        .iter()
                        .position(|c| c.start < at && at < c.end())
                    {
                        split_at(project, t, i, at);
                    }
                }
                let track = &mut project.timeline.tracks[t];
                track.clips.retain(|c| c.end() <= from || c.start >= to);
                shift_from(track, to, -length, None);
            }
            let markers = &mut project.timeline.markers;
            markers.retain(|m| m.at < from || m.at >= to);
            for m in markers.iter_mut().filter(|m| m.at >= to) {
                m.at -= length as u32;
            }
            Ok(format!("{:.2}s bis {:.2}s herausgeschnitten und Lücke geschlossen", secs(from), secs(to)))
        }
        Command::SetClip {
            clip,
            volume,
            opacity,
            scale,
            x,
            y,
            rotation,
            speed,
            brightness,
            contrast,
            saturation,
            fit,
            fade_in,
            fade_out,
            params,
        } => {
            let (t, i) = find(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            let old_end = c.end();
            let set = |slot: &mut f64, value: Option<f64>, min: f64, max: f64| {
                if let Some(v) = value.filter(|v| v.is_finite()) {
                    *slot = v.clamp(min, max);
                }
            };
            set(&mut c.volume, volume, 0.0, 4.0);
            set(&mut c.opacity, opacity, 0.0, 1.0);
            set(&mut c.scale, scale, 0.05, 20.0);
            set(&mut c.x, x, -4.0, 4.0);
            set(&mut c.y, y, -4.0, 4.0);
            set(&mut c.rotation, rotation, -3600.0, 3600.0);
            set(&mut c.brightness, brightness, -1.0, 1.0);
            set(&mut c.contrast, contrast, 0.0, 3.0);
            set(&mut c.saturation, saturation, 0.0, 3.0);
            if let Some(params) = params {
                set_params(project, &mut c, params)?;
            }
            if let Some(fit) = fit {
                c.fit = fit;
            }
            if let Some(speed) = speed.filter(|s| s.is_finite()) {
                let speed = speed.clamp(0.1, 16.0);
                // Same source material, so the length on the timeline changes.
                c.duration = ((c.duration as f64 * c.speed / speed).round() as u32).max(1);
                c.speed = speed;
            }
            if let Some(v) = fade_in {
                c.fade_in = frames(v, fps)?;
            }
            if let Some(v) = fade_out {
                c.fade_out = frames(v, fps)?;
            }
            c.fade_in = c.fade_in.min(c.duration);
            c.fade_out = c.fade_out.min(c.duration);
            let track = &mut project.timeline.tracks[t];
            shift_from(track, old_end, c.end() as i64 - old_end as i64, Some(&clip));
            track.clips[i] = c;
            Ok(format!("Clip {clip} geändert"))
        }
        Command::SetTransition { clip, transition, duration } => {
            let (t, i) = find(project, &clip)?;
            let c = &mut project.timeline.tracks[t].clips[i];
            let Some(id) = transition else {
                c.transition = None;
                return Ok(format!("Übergang vor Clip {clip} entfernt"));
            };
            let info = TRANSITIONS
                .iter()
                .find(|i| i.id == id)
                .ok_or_else(|| format!("Übergang {id} gibt es nicht (siehe list_transitions)"))?;
            let length = frames(duration.unwrap_or(info.duration), fps)?.clamp(2, (c.duration * 2).max(2));
            c.transition = Some(Transition { id, duration: length });
            Ok(format!("{} vor Clip {clip} ({:.2}s)", info.name, secs(length)))
        }
        Command::AddTrack { kind } => {
            let letter = if kind == TrackKind::Video { "V" } else { "A" };
            let n = 1 + project.timeline.tracks.iter().filter(|t| t.kind == kind).count();
            let id = format!("{letter}{n}");
            let track = Track { id: id.clone(), kind, muted: false, hidden: false, clips: Vec::new() };
            // Video tracks stack upwards, audio tracks downwards.
            if kind == TrackKind::Video {
                project.timeline.tracks.insert(0, track);
            } else {
                project.timeline.tracks.push(track);
            }
            Ok(format!("Spur {id} angelegt"))
        }
        Command::SetTrack { track, muted, hidden } => {
            let t = track_index(project, &track)?;
            let entry = &mut project.timeline.tracks[t];
            entry.muted = muted.unwrap_or(entry.muted);
            entry.hidden = hidden.unwrap_or(entry.hidden);
            Ok(format!("Spur {track} geändert"))
        }
        Command::AddMarker { at, text } => {
            let at = frames(at, fps)?;
            let id = project.fresh_id("m");
            project.timeline.markers.push(Marker { id: id.clone(), at, text, done: false });
            project.timeline.markers.sort_by_key(|m| m.at);
            Ok(format!("Marker {id} bei {:.2}s", secs(at)))
        }
        Command::UpdateMarker { id, text, done } => {
            let marker = project
                .timeline
                .markers
                .iter_mut()
                .find(|m| m.id == id)
                .ok_or_else(|| format!("Marker {id} gibt es nicht"))?;
            if let Some(text) = text {
                marker.text = text;
            }
            marker.done = done.unwrap_or(marker.done);
            Ok(format!("Marker {id} geändert"))
        }
        Command::RemoveMarker { id } => {
            let before = project.timeline.markers.len();
            project.timeline.markers.retain(|m| m.id != id);
            if project.timeline.markers.len() == before {
                return Err(format!("Marker {id} gibt es nicht"));
            }
            Ok(format!("Marker {id} gelöscht"))
        }
        Command::SetProject { name, width, height, fps: new_fps } => {
            let tl = &mut project.timeline;
            if let Some(name) = name {
                tl.name = name;
            }
            for (slot, value) in [(&mut tl.width, width), (&mut tl.height, height)] {
                if let Some(v) = value {
                    if !(64..=4096).contains(&v) || v % 2 != 0 {
                        return Err("Breite und Höhe: gerade Zahlen von 64 bis 4096".into());
                    }
                    *slot = v;
                }
            }
            if let Some(new_fps) = new_fps {
                if ![24, 25, 30, 50, 60].contains(&new_fps) {
                    return Err("fps: 24, 25, 30, 50 oder 60".into());
                }
                let scale = |f: u32| (f as f64 * new_fps as f64 / tl.fps as f64).round() as u32;
                for track in &mut tl.tracks {
                    for c in &mut track.clips {
                        let end = scale(c.end());
                        c.start = scale(c.start);
                        c.duration = (end - c.start).max(1);
                        c.fade_in = scale(c.fade_in);
                        c.fade_out = scale(c.fade_out);
                        if let Some(t) = &mut c.transition {
                            t.duration = scale(t.duration).max(2);
                        }
                    }
                }
                for m in &mut tl.markers {
                    m.at = scale(m.at);
                }
                tl.fps = new_fps;
            }
            Ok(format!("Projekt: {}×{} bei {} fps", tl.width, tl.height, tl.fps))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Media;

    fn project() -> Project {
        let mut p = Project::new("Test");
        p.media.push(Media {
            id: "v".into(),
            name: "v.mp4".into(),
            path: "v.mp4".into(),
            kind: MediaKind::Video,
            duration: 10.0,
            width: 1920,
            height: 1080,
            has_audio: true,
            preview: None,
            full: None,
            error: None,
            revision: 0,
        });
        p
    }

    fn run(p: &mut Project, json: serde_json::Value) -> Result<String, String> {
        apply(p, serde_json::from_value(json).map_err(|e| e.to_string())?)
    }

    fn v1(p: &Project) -> Vec<(u32, u32, f64)> {
        p.timeline.tracks[1].clips.iter().map(|c| (c.start, c.end(), c.offset)).collect()
    }

    #[test]
    fn appends_clips_one_after_another() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","offset":5})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 210, 5.0)]);
    }

    #[test]
    fn refuses_overlap_unless_inserting() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","duration":4})).unwrap();
        let add = serde_json::json!({"cmd":"add_clip","media":"v","at":1,"duration":1});
        assert!(run(&mut p, add.clone()).is_err());
        let mut insert = add;
        insert["insert"] = true.into();
        run(&mut p, insert).unwrap();
        assert_eq!(v1(&p), vec![(0, 30, 0.0), (30, 60, 0.0), (60, 150, 1.0)]);
    }

    #[test]
    fn cut_range_removes_the_middle_and_closes_the_gap() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v"})).unwrap();
        run(&mut p, serde_json::json!({"cmd":"add_marker","at":8,"text":"x"})).unwrap();
        run(&mut p, serde_json::json!({"cmd":"cut_range","from":2,"to":5})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 210, 5.0)]);
        assert_eq!(p.timeline.markers[0].at, 150);
    }

    #[test]
    fn trim_moves_the_source_position_and_respects_its_length() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","offset":2,"duration":4})).unwrap();
        let id = p.timeline.tracks[1].clips[0].id.clone();
        run(&mut p, serde_json::json!({"cmd":"trim","clip":id,"start":1})).unwrap();
        assert_eq!(v1(&p), vec![(30, 120, 3.0)]);
        assert!(run(&mut p, serde_json::json!({"cmd":"trim","clip":id,"end":20})).is_err());
    }

    #[test]
    fn speed_changes_length_and_pushes_the_following_clip() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","duration":4})).unwrap();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        let id = p.timeline.tracks[1].clips[0].id.clone();
        run(&mut p, serde_json::json!({"cmd":"set_clip","clip":id,"speed":2})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 120, 0.0)]);
    }

    #[test]
    fn transitions_must_exist() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v"})).unwrap();
        let id = p.timeline.tracks[1].clips[0].id.clone();
        assert!(run(&mut p, serde_json::json!({"cmd":"set_transition","clip":id,"transition":"nix"})).is_err());
        run(&mut p, serde_json::json!({"cmd":"set_transition","clip":id,"transition":"blitz"})).unwrap();
        assert_eq!(p.timeline.tracks[1].clips[0].transition.as_ref().unwrap().duration, 18);
    }

    #[test]
    fn typos_in_commands_are_reported() {
        let mut p = project();
        let err = run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","durration":2}));
        assert!(err.unwrap_err().contains("durration"));
    }

    #[test]
    fn graphics_go_above_the_picture_and_take_params() {
        let mut p = project();
        p.media.push(Media { id: "g:titel".into(), kind: MediaKind::Graphic, duration: 0.0, ..p.media[0].clone() });
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v"})).unwrap();
        for _ in 0..3 {
            run(&mut p, serde_json::json!({"cmd":"add_clip","media":"g:titel","at":1,"params":{"titel":"Hallo"}})).unwrap();
        }
        // V2, then two new tracks above, because V1 holds the video.
        let ids: Vec<&str> = p.timeline.tracks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, ["V4", "V3", "V2", "V1", "A1", "A2"]);
        let clip = p.timeline.tracks[2].clips[0].clone();
        assert_eq!((clip.start, clip.end(), &clip.params["titel"]), (30, 150, &serde_json::json!("Hallo")));
        run(&mut p, serde_json::json!({"cmd":"set_clip","clip":clip.id,"params":{"titel":null,"akzent":"#fff"}})).unwrap();
        assert_eq!(p.timeline.tracks[2].clips[0].params.keys().collect::<Vec<_>>(), ["akzent"]);
        let video = p.timeline.tracks[3].clips[0].id.clone();
        assert!(run(&mut p, serde_json::json!({"cmd":"set_clip","clip":video,"params":{"a":1}})).is_err());
    }

    #[test]
    fn changing_fps_keeps_the_times() {
        let mut p = project();
        run(&mut p, serde_json::json!({"cmd":"add_clip","media":"v","duration":4})).unwrap();
        run(&mut p, serde_json::json!({"cmd":"set_project","fps":60})).unwrap();
        assert_eq!(v1(&p), vec![(0, 240, 0.0)]);
    }
}
