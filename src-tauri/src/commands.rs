//! Every change to the timeline. The window and Claude (MCP) both go through here.
//! Times in commands are seconds; they are snapped to whole frames.

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::anim::{self, Ease, Key, BEZIER};
use crate::effects;
use crate::model::{Blend, Caption, Clip, Effect, Fit, Marker, MediaKind, Project, Track, TrackKind, Transition, Media};

pub struct TransitionInfo {
    pub id: String,
    pub name: String,
    pub group: String,
    pub duration: f64,
    /// The library category of the sound that suits it, if one does.
    pub sound: Option<String>,
}

/// The designs that come with the app, the same file the window reads.
pub static DESIGNS: LazyLock<Vec<Value>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../src/engine/designs.json")).expect("designs.json"));

/// A design by id or name.
pub fn preset(name: &str) -> Option<&'static Value> {
    let wanted = name.trim().to_lowercase();
    DESIGNS.iter().find(|d| d["id"].as_str() == Some(&wanted) || d["name"].as_str().is_some_and(|n| n.to_lowercase() == wanted))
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
            sound: t["sound"].as_str().map(String::from),
        })
        .collect()
});

#[derive(Debug, Deserialize)]
pub struct Placement {
    pub clip: String,
    pub at: f64,
    pub track: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Pasted {
    pub track: String,
    pub clip: Box<Clip>,
}

#[derive(Debug, Deserialize)]
pub struct KeyInput {
    /// Seconds after the start of the clip.
    pub at: f64,
    pub value: f64,
    #[serde(default)]
    pub ease: Ease,
    /// Handles of a free curve to the next keyframe (x1, y1, x2, y2).
    pub bezier: Option<[f64; 4]>,
}

fn handles(b: [f64; 4]) -> Result<[f64; 4], String> {
    if b.iter().any(|v| !v.is_finite()) {
        return Err("bezier: vier Zahlen".into());
    }
    Ok([b[0].clamp(0.0, 1.0), b[1].clamp(-4.0, 5.0), b[2].clamp(0.0, 1.0), b[3].clamp(-4.0, 5.0)])
}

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
        /// Volume (0 to 4), fades in seconds: for sounds that come with their own level.
        volume: Option<f64>,
        fade_in: Option<f64>,
        fade_out: Option<f64>,
    },
    Split {
        at: f64,
        clip: Option<String>,
        /// Several clips at once, so linked halves stay linked among themselves.
        clips: Option<Vec<String>>,
    },
    Trim {
        clip: String,
        start: Option<f64>,
        end: Option<f64>,
        #[serde(default)]
        ripple: bool,
        /// Ripple on every unlocked track, not only on the clip's own (also markers and captions).
        #[serde(default)]
        ripple_all: bool,
    },
    /// Moves everything that starts at or after `at` on all unlocked tracks by `by` seconds
    /// (negative: earlier, only into free space), with markers, own captions and the range.
    ShiftAll {
        at: f64,
        by: f64,
    },
    Move {
        clip: String,
        at: Option<f64>,
        track: Option<String>,
    },
    /// Several clips at once, so they may trade places.
    MoveMany {
        moves: Vec<Placement>,
    },
    Delete {
        clip: String,
        #[serde(default)]
        ripple: bool,
        /// Closes the gap on every unlocked track.
        #[serde(default)]
        ripple_all: bool,
    },
    /// Copies of clips; the earliest of them starts at `at`.
    Paste {
        clips: Vec<Pasted>,
        at: f64,
    },
    CutRange {
        from: f64,
        to: f64,
        /// Leaves the hole instead of pulling the rest up.
        #[serde(default)]
        keep_gap: bool,
    },
    CloseGap {
        track: String,
        at: f64,
    },
    /// Shows another part of the source without moving the clip.
    Slip {
        clip: String,
        offset: f64,
    },
    /// Puts a clip at an exact place, with the part of the source it shows (sync of a sound).
    Align {
        clip: String,
        at: f64,
        offset: f64,
        duration: Option<f64>,
    },
    /// Moves the cut between a clip and the one before it.
    Roll {
        clip: String,
        at: f64,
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
        crop_left: Option<f64>,
        crop_top: Option<f64>,
        crop_right: Option<f64>,
        crop_bottom: Option<f64>,
        pan: Option<f64>,
        blend: Option<Blend>,
        fit: Option<Fit>,
        fade_in: Option<f64>,
        fade_out: Option<f64>,
        params: Option<Map<String, Value>>,
    },
    /// Replaces the whole curve of one property; an empty list removes it.
    SetKeys {
        clip: String,
        prop: String,
        keys: Vec<KeyInput>,
    },
    /// Adds or changes one keyframe. Without `value` it keeps the current one.
    SetKey {
        clip: String,
        prop: String,
        at: f64,
        value: Option<f64>,
        ease: Option<Ease>,
        bezier: Option<[f64; 4]>,
    },
    RemoveKey {
        clip: String,
        prop: String,
        at: f64,
    },
    AddEffect {
        clip: String,
        kind: String,
        #[serde(default)]
        params: Map<String, Value>,
    },
    SetEffect {
        clip: String,
        effect: String,
        on: Option<bool>,
        params: Option<Map<String, Value>>,
    },
    RemoveEffect {
        clip: String,
        effect: String,
    },
    MoveEffect {
        clip: String,
        effect: String,
        up: bool,
    },
    /// Puts the effects of one clip (with their keyframes) on other clips. Sound effects go only
    /// on clips with sound, picture effects only on clips with a picture.
    CopyEffects {
        from: String,
        to: Vec<String>,
        /// Removes the effects the target clips had first.
        #[serde(default)]
        replace: bool,
        /// Only these effect ids of the source clip.
        only: Option<Vec<String>>,
    },
    /// A transition at the start (`side` "in", the default) or end ("out") of a clip. On a cut both
    /// clips show the same one. `offset` -1 to 1 moves it before or after the cut.
    SetTransition {
        clip: String,
        transition: Option<String>,
        duration: Option<f64>,
        offset: Option<f64>,
        side: Option<String>,
    },
    /// Colour and name of clips in the timeline; an empty text removes it.
    SetLabel {
        clips: Vec<String>,
        color: Option<String>,
        label: Option<String>,
    },
    /// Puts the sound of a video clip on an audio track of its own.
    DetachAudio {
        clip: String,
    },
    AddTrack {
        kind: TrackKind,
        name: Option<String>,
    },
    RemoveTrack {
        track: String,
    },
    SetTrack {
        track: String,
        muted: Option<bool>,
        hidden: Option<bool>,
        locked: Option<bool>,
        solo: Option<bool>,
        name: Option<String>,
        volume: Option<f64>,
        /// Height of the lane in pixels (24 to 400); 0 brings back the standard.
        height: Option<u32>,
    },
    MoveTrack {
        track: String,
        up: bool,
    },
    AddMarker {
        at: f64,
        text: String,
    },
    UpdateMarker {
        id: String,
        text: Option<String>,
        done: Option<bool>,
        /// Seconds; moves the marker.
        at: Option<f64>,
    },
    /// Replaces a word or phrase in all subtitles, whatever its case ("vvps" also finds "VVPS").
    /// Sets or changes the beat grid of a music file; `first` is in seconds of that file.
    SetBeats {
        media: String,
        bpm: Option<f64>,
        first: Option<f64>,
        #[serde(default)]
        remove: bool,
    },
    ReplaceCaptions {
        find: String,
        replace: String,
    },
    RemoveMarker {
        id: String,
    },
    /// In and out point; `clear` removes both.
    SetRange {
        mark_in: Option<f64>,
        mark_out: Option<f64>,
        #[serde(default)]
        clear: bool,
        #[serde(default)]
        clear_in: bool,
        #[serde(default)]
        clear_out: bool,
    },
    AddCaption {
        at: f64,
        end: f64,
        text: String,
    },
    SetCaption {
        id: String,
        text: Option<String>,
        /// Shifts in seconds of the caption's beginning and end.
        start: Option<f64>,
        end: Option<f64>,
    },
    RemoveCaption {
        id: String,
    },
    ClearCaptions {
        media: Option<String>,
    },
    SetCaptionStyle {
        look: Option<String>,
        size: Option<f64>,
        y: Option<f64>,
        accent: Option<String>,
        visible: Option<bool>,
    },
    /// Clips that belong together from now on (two or more).
    Group {
        clips: Vec<String>,
    },
    /// Dissolves the groups the clips belong to.
    Ungroup {
        clips: Vec<String>,
    },
    /// The design of the graphics; null brings back the standard design.
    SetDesign {
        design: Option<Value>,
        /// Id or name of one of the designs that come with the app, instead of `design`.
        preset: Option<String>,
    },
    SetProject {
        name: Option<String>,
        width: Option<u32>,
        height: Option<u32>,
        fps: Option<u32>,
    },
}

/// Properties of a clip that can change over time, with their limits.
pub const ANIMATABLE: [(&str, f64, f64); 15] = [
    ("x", -4.0, 4.0),
    ("y", -4.0, 4.0),
    ("scale", 0.01, 20.0),
    ("rotation", -3600.0, 3600.0),
    ("opacity", 0.0, 1.0),
    ("volume", 0.0, 4.0),
    ("speed", 0.1, 16.0),
    ("brightness", -1.0, 1.0),
    ("contrast", 0.0, 3.0),
    ("saturation", 0.0, 3.0),
    ("cropLeft", 0.0, 0.95),
    ("cropTop", 0.0, 0.95),
    ("cropRight", 0.0, 0.95),
    ("cropBottom", 0.0, 0.95),
    ("pan", -1.0, 1.0),
];

fn frames(seconds: f64, fps: u32) -> Result<u32, String> {
    if !seconds.is_finite() || !(0.0..=86_400.0).contains(&seconds) {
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

fn unlocked(project: &Project, track: usize) -> Result<(), String> {
    let track = &project.timeline.tracks[track];
    if track.locked {
        return Err(format!("Spur {} ist gesperrt", track.id));
    }
    Ok(())
}

/// Position of a clip that may be changed.
fn editable(project: &Project, id: &str) -> Result<(usize, usize), String> {
    let (t, i) = find(project, id)?;
    unlocked(project, t)?;
    Ok((t, i))
}

fn clip_mut<'a>(project: &'a mut Project, id: &str) -> Result<&'a mut Clip, String> {
    let (t, i) = editable(project, id)?;
    Ok(&mut project.timeline.tracks[t].clips[i])
}

fn track_index(project: &Project, id: &str) -> Result<usize, String> {
    project
        .timeline
        .tracks
        .iter()
        .position(|t| t.id == id)
        .ok_or_else(|| format!("Spur {id} gibt es nicht"))
}

fn kind_of(project: &Project, media: &str) -> Result<MediaKind, String> {
    project.media(media).map(|m| m.kind).ok_or_else(|| format!("Medium {media} gibt es nicht"))
}

/// Source length in seconds, `None` for stills.
fn source_length(project: &Project, media: &str) -> Result<Option<f64>, String> {
    let m = project.media(media).ok_or_else(|| format!("Medium {media} gibt es nicht"))?;
    Ok((!matches!(m.kind, MediaKind::Image | MediaKind::Graphic | MediaKind::Adjustment)).then_some(m.duration))
}

/// The media id every adjustment layer uses.
pub const ADJUSTMENT: &str = "adjust";

/// A video track that is free there and lies above everything that plays in that time.
fn top_track(project: &mut Project, start: u32, end: u32) -> usize {
    let busy = |t: &Track| t.clips.iter().any(|c| c.start < end && c.end() > start);
    // Index 0 is the top track.
    let highest_busy = project.timeline.tracks.iter().position(|t| t.kind == TrackKind::Video && busy(t));
    let free = project.timeline.tracks[..highest_busy.unwrap_or(project.timeline.tracks.len())]
        .iter()
        .rposition(|t| t.kind == TrackKind::Video && !t.locked);
    free.unwrap_or_else(|| {
        let id = new_track_id(project, TrackKind::Video);
        push_track(project, Track::new(id, TrackKind::Video))
    })
}

/// Picture goes on video tracks; audio tracks take anything that has sound.
fn fits_track(project: &Project, media: &str, kind: TrackKind) -> Result<(), String> {
    let m = project.media(media).ok_or_else(|| format!("Medium {media} gibt es nicht"))?;
    match kind {
        TrackKind::Video if m.kind == MediaKind::Audio => Err("Ton gehört auf A-Spuren".into()),
        TrackKind::Audio if !(m.kind == MediaKind::Audio || m.kind == MediaKind::Video && m.has_audio) => {
            Err("Auf A-Spuren liegt nur Ton".into())
        }
        _ => Ok(()),
    }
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
    if project.media(&clip.media).is_none_or(|m| m.kind != MediaKind::Graphic) {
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

fn new_track_id(project: &Project, kind: TrackKind) -> String {
    let letter = if kind == TrackKind::Video { "V" } else { "A" };
    let highest = project
        .timeline
        .tracks
        .iter()
        .filter_map(|t| t.id.strip_prefix(letter)?.parse::<u32>().ok())
        .max()
        .unwrap_or(0);
    format!("{letter}{}", highest + 1)
}

/// Video tracks stack upwards, audio tracks downwards.
fn push_track(project: &mut Project, track: Track) -> usize {
    if track.kind == TrackKind::Video {
        project.timeline.tracks.insert(0, track);
        0
    } else {
        project.timeline.tracks.push(track);
        project.timeline.tracks.len() - 1
    }
}

/// A track of this kind that is free there, or a new one.
fn free_track(project: &mut Project, kind: TrackKind, start: u32, end: u32) -> usize {
    let free = project.timeline.tracks.iter().position(|t| {
        t.kind == kind && !t.locked && t.clips.iter().all(|c| c.end() <= start || c.start >= end)
    });
    free.unwrap_or_else(|| {
        let id = new_track_id(project, kind);
        push_track(project, Track::new(id, kind))
    })
}

fn sort(track: &mut Track) {
    track.clips.sort_by_key(|c| c.start);
}

/// Keeps the curves of `clip` between two of its frames and counts from the first.
fn slice_keys(clip: &mut Clip, from: i64, to: i64) {
    for keys in clip.keys.values_mut() {
        *keys = anim::slice(keys, from, to);
    }
    clip.keys.retain(|_, keys| !keys.is_empty());
}

/// Splits one clip in place; `at` must lie strictly inside it.
fn split_at(project: &mut Project, track: usize, index: usize, at: u32) {
    let fps = project.timeline.fps;
    let id = project.fresh_id("c");
    let clips = &mut project.timeline.tracks[track].clips;
    let left = &mut clips[index];
    let mut right = left.clone();
    let left_len = at - left.start;
    right.id = id;
    right.start = at;
    right.duration = left.duration - left_len;
    right.offset = left.offset + left.source_span(left_len, fps);
    right.transition = None;
    right.transition_out = left.transition_out.take();
    right.fade_in = 0;
    right.fade_out = left.fade_out.min(right.duration);
    slice_keys(&mut right, left_len as i64, left.duration as i64);
    slice_keys(left, 0, left_len as i64);
    left.duration = left_len;
    left.fade_out = 0;
    left.fade_in = left.fade_in.min(left_len);
    clips.insert(index + 1, right);
}

/// After a cut at `at`: the parts of a group behind it become a group of their own, so that a
/// linked picture and sound fall into two linked pairs.
fn relink(project: &mut Project, at: u32) {
    let mut behind: Vec<String> = Vec::new();
    for clip in project.timeline.tracks.iter().flat_map(|t| &t.clips) {
        let Some(group) = &clip.group else { continue };
        let splits = project.timeline.tracks.iter().flat_map(|t| &t.clips).any(|other| other.group.as_ref() == Some(group) && other.start < at);
        if clip.start >= at && splits && !behind.contains(group) {
            behind.push(group.clone());
        }
    }
    for old in behind {
        let new = project.fresh_id("g");
        for clip in project.timeline.tracks.iter_mut().flat_map(|t| &mut t.clips) {
            if clip.start >= at && clip.group.as_ref() == Some(&old) {
                clip.group = Some(new.clone());
            }
        }
    }
}

/// Splits whatever clip of the track lies across `at`.
fn split_track(project: &mut Project, track: usize, at: u32) {
    let found = project.timeline.tracks[track].clips.iter().position(|c| c.start < at && at < c.end());
    if let Some(i) = found {
        split_at(project, track, i, at);
    }
}

fn shift_from(track: &mut Track, from: u32, by: i64, except: Option<&str>) {
    for c in &mut track.clips {
        if c.start >= from && Some(c.id.as_str()) != except {
            c.start = (c.start as i64 + by).max(0) as u32;
        }
    }
}

/// Position, old and new version of a clip with new start and end (seconds), not yet put back.
fn trimmed(project: &Project, clip: &str, start: Option<f64>, end: Option<f64>) -> Result<(usize, usize, Clip, Clip), String> {
    let fps = project.timeline.fps;
    let (t, i) = editable(project, clip)?;
    let old = project.timeline.tracks[t].clips[i].clone();
    let mut new = old.clone();
    let new_start = start.map(|s| frames(s, fps)).transpose()?.unwrap_or(old.start);
    let new_end = end.map(|e| frames(e, fps)).transpose()?.unwrap_or(old.end());
    if new_end <= new_start {
        return Err("Ende muss nach dem Anfang liegen".into());
    }
    let head = new_start as i64 - old.start as i64;
    // Pulling the start to the left continues with the speed of the first frame.
    let skipped = if head >= 0 {
        old.source_span(head as u32, fps)
    } else {
        head as f64 / fps as f64 * old.speed_at(0.0)
    };
    new.offset = old.offset + skipped;
    let length = source_length(project, &old.media)?;
    if length.is_some() && new.offset < -1e-6 {
        return Err("davor gibt es kein Material mehr".into());
    }
    new.offset = new.offset.max(0.0);
    new.start = new_start;
    new.duration = new_end - new_start;
    let length_now = new.duration as i64;
    slice_keys(&mut new, head, head + length_now);
    if head < 0 {
        for keys in new.keys.values_mut() {
            for k in keys.iter_mut().filter(|k| k.t > 0) {
                k.t += (-head) as u32;
            }
        }
    }
    if let Some(length) = length {
        let used = new.offset + new.source_span(new.duration, fps);
        if used > length + 0.5 / fps as f64 * new.speed + 1e-6 {
            return Err(format!("Quelle ist nur {length:.2}s lang"));
        }
    }
    new.fade_in = new.fade_in.min(new.duration);
    new.fade_out = new.fade_out.min(new.duration);
    Ok((t, i, old, new))
}

/// Moves everything that starts at or after `from` by `by` frames on every unlocked track, with
/// markers, hand written captions and the range. Clips in `except` stay. Moving earlier must not
/// run into anything, on no track.
fn shift_all(project: &mut Project, from: u32, by: i64, except: &[&str]) -> Result<usize, String> {
    if by == 0 {
        return Ok(0);
    }
    let mut tracks = project.timeline.tracks.clone();
    let mut moved = 0;
    for track in tracks.iter_mut().filter(|t| !t.locked) {
        for c in track.clips.iter_mut().filter(|c| c.start >= from && !except.contains(&c.id.as_str())) {
            let start = c.start as i64 + by;
            if start < 0 {
                return Err("so weit nach vorn geht es nicht, davor ist der Anfang".into());
            }
            c.start = start as u32;
            moved += 1;
        }
        sort(track);
        let clips = &track.clips;
        if let Some(w) = clips.windows(2).find(|w| w[0].end() > w[1].start) {
            return Err(format!("auf {} würde Clip {} auf Clip {} rutschen", track.id, w[1].id, w[0].id));
        }
    }
    project.timeline.tracks = tracks;
    let fps = project.timeline.fps as f64;
    let tl = &mut project.timeline;
    let shift = |f: u32| (f as i64 + by).max(0) as u32;
    for m in tl.markers.iter_mut().filter(|m| m.at >= from) {
        m.at = shift(m.at);
    }
    let (a, d) = (from as f64 / fps, by as f64 / fps);
    for c in tl.captions.iter_mut().filter(|c| c.media.is_empty() && c.start >= a - 1e-9) {
        c.start = (c.start + d).max(0.0);
        c.end = (c.end + d).max(c.start);
    }
    for mark in [&mut tl.mark_in, &mut tl.mark_out].into_iter().flatten() {
        if *mark >= from {
            *mark = shift(*mark);
        }
    }
    Ok(moved)
}

/// Removes a stretch of time from markers, hand written captions and the range.
fn cut_annotations(project: &mut Project, from: u32, to: u32) {
    let fps = project.timeline.fps as f64;
    let length = to - from;
    let tl = &mut project.timeline;
    tl.markers.retain(|m| m.at < from || m.at >= to);
    for m in tl.markers.iter_mut().filter(|m| m.at >= to) {
        m.at -= length;
    }
    let (a, b) = (from as f64 / fps, to as f64 / fps);
    let pull = |t: f64| if t <= a { t } else { (t - (b - a)).max(a) };
    tl.captions.retain(|c| !c.media.is_empty() || c.end <= a || c.start >= b || c.start < a || c.end > b);
    for c in tl.captions.iter_mut().filter(|c| c.media.is_empty()) {
        c.start = pull(c.start);
        c.end = pull(c.end);
    }
    for mark in [&mut tl.mark_in, &mut tl.mark_out].into_iter().flatten() {
        *mark = if *mark <= from { *mark } else { mark.saturating_sub(length).max(from) };
    }
}

fn colour(text: &str) -> Result<String, String> {
    let ok = text.len() == 7 && text.starts_with('#') && text[1..].chars().all(|c| c.is_ascii_hexdigit());
    ok.then(|| text.to_string()).ok_or_else(|| format!("Farbe als #rrggbb, nicht {text}"))
}

/// Limits and current fixed value of an animatable property of this clip.
fn property(clip: &Clip, prop: &str) -> Result<(f64, f64, f64), String> {
    if let Some(rest) = prop.strip_prefix("fx:") {
        let (id, name) = rest.split_once('.').ok_or("Effektwert als fx:<id>.<name>")?;
        let effect = clip.effects.iter().find(|e| e.id == id).ok_or_else(|| format!("Effekt {id} hat der Clip nicht"))?;
        let param = effects::info(&effect.kind)?.param(name)?;
        let default = param.default.as_f64().ok_or_else(|| format!("{name} lässt sich nicht animieren"))?;
        if param.choices.is_some() {
            return Err(format!("{name} lässt sich nicht animieren"));
        }
        let base = effect.params.get(name).and_then(Value::as_f64).unwrap_or(default);
        return Ok((param.min.unwrap_or(f64::MIN), param.max.unwrap_or(f64::MAX), base));
    }
    let (_, min, max) = ANIMATABLE.iter().find(|(name, ..)| *name == prop).ok_or_else(|| {
        let known: Vec<&str> = ANIMATABLE.iter().map(|a| a.0).collect();
        format!("{prop} lässt sich nicht animieren, nur: {}, fx:<id>.<name>", known.join(", "))
    })?;
    let all = serde_json::to_value(clip).unwrap_or_default();
    Ok((*min, *max, all[prop].as_f64().unwrap_or(0.0)))
}

/// Speed curves decide how much source a clip needs; it must not run past the end.
fn keep_inside_source(project: &Project, clip: &mut Clip) -> Result<(), String> {
    let Some(length) = source_length(project, &clip.media)? else { return Ok(()) };
    let fps = project.timeline.fps;
    let available = length - clip.offset;
    if clip.source_span(clip.duration, fps) > available + 1.0 / fps as f64 {
        let fit = clip.frame_of_source(available, fps).max(1);
        slice_keys(clip, 0, fit as i64);
        clip.duration = fit;
        clip.fade_in = clip.fade_in.min(fit);
        clip.fade_out = clip.fade_out.min(fit);
    }
    Ok(())
}

/// Applies one command and says in a short sentence what happened.
/// What an undo step is called in the history list.
/// `text` with every `find` swapped for `replace`, ignoring upper and lower case; None if it does not occur.
fn replaced(text: &str, find: &str, replace: &str) -> Option<String> {
    let lower = |c: char| c.to_lowercase().next().unwrap_or(c);
    let hay: Vec<char> = text.chars().collect();
    let needle: Vec<char> = find.chars().map(lower).collect();
    let mut out = String::new();
    let mut at = 0;
    let mut hit = false;
    while at < hay.len() {
        if at + needle.len() <= hay.len() && hay[at..at + needle.len()].iter().map(|&c| lower(c)).eq(needle.iter().copied()) {
            out.push_str(replace);
            at += needle.len();
            hit = true;
        } else {
            out.push(hay[at]);
            at += 1;
        }
    }
    hit.then_some(out)
}

/// How a clip is called in the history and in messages to the human.
pub fn clip_name(project: &Project, id: &str) -> String {
    let Some(clip) = project.timeline.tracks.iter().flat_map(|t| &t.clips).find(|c| c.id == id) else { return "Clip".into() };
    if let Some(label) = clip.label.as_ref().filter(|l| !l.is_empty()) {
        return label.clone();
    }
    media_name(project, &clip.media)
}

fn media_name(project: &Project, id: &str) -> String {
    let name = match id.strip_prefix("g:") {
        Some(graphic) => graphic.to_string(),
        None => project.media(id).map_or_else(|| id.to_string(), |m| m.name.clone()),
    };
    if id.starts_with("g:") {
        let mut chars = name.chars();
        chars.next().map_or_else(String::new, |first| first.to_uppercase().chain(chars).collect())
    } else {
        name
    }
}

/// What a command does, in words for the person: "sprecher.mp4: Lautstärke 40 %" instead of "Clip geändert".
pub fn describe(project: &Project, command: &Command) -> String {
    let percent = |v: f64| format!("{:.0} %", v * 100.0);
    let track = |id: &str| project.timeline.tracks.iter().find(|t| t.id == id).map(|t| t.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| id.to_string());
    let german = |prop: &str| match prop {
        "volume" => "Lautstärke",
        "opacity" => "Deckkraft",
        "scale" => "Größe",
        "x" | "y" => "Position",
        "rotation" => "Drehung",
        "speed" => "Tempo",
        "pan" => "Balance",
        "brightness" => "Helligkeit",
        "contrast" => "Kontrast",
        "saturation" => "Sättigung",
        "cropLeft" | "cropTop" | "cropRight" | "cropBottom" => "Zuschnitt",
        _ => "Wert",
    };
    match command {
        Command::AddClip { media, .. } => format!("{} eingefügt", media_name(project, media)),
        Command::Trim { clip, .. } => format!("{} gekürzt", clip_name(project, clip)),
        Command::Move { clip, .. } => format!("{} verschoben", clip_name(project, clip)),
        Command::MoveMany { moves } => format!("{} Clips verschoben", moves.len()),
        Command::Delete { clip, .. } => format!("{} gelöscht", clip_name(project, clip)),
        Command::SetClip { clip, volume, opacity, scale, x, y, rotation, speed, brightness, contrast, saturation, crop_left, crop_top, crop_right, crop_bottom, pan, blend, fit, fade_in, fade_out, params } => {
            let mut what: Vec<String> = Vec::new();
            if let Some(v) = volume {
                what.push(format!("Lautstärke {}", percent(*v)));
            }
            if let Some(v) = opacity {
                what.push(format!("Deckkraft {}", percent(*v)));
            }
            if let Some(v) = scale {
                what.push(format!("Größe {}", percent(*v)));
            }
            if x.is_some() || y.is_some() {
                what.push("Position".into());
            }
            if rotation.is_some() {
                what.push("Drehung".into());
            }
            if let Some(v) = speed {
                what.push(format!("Tempo {}", percent(*v)));
            }
            if brightness.is_some() || contrast.is_some() || saturation.is_some() {
                what.push("Farbe".into());
            }
            if crop_left.is_some() || crop_top.is_some() || crop_right.is_some() || crop_bottom.is_some() {
                what.push("Zuschnitt".into());
            }
            if pan.is_some() {
                what.push("Balance".into());
            }
            if blend.is_some() {
                what.push("Mischmodus".into());
            }
            if fit.is_some() {
                what.push("Bildgröße".into());
            }
            if fade_in.is_some() {
                what.push("Einblenden".into());
            }
            if fade_out.is_some() {
                what.push("Ausblenden".into());
            }
            if params.is_some() {
                what.push("Inhalt".into());
            }
            if what.is_empty() {
                what.push("geändert".into());
            }
            format!("{}: {}", clip_name(project, clip), what.join(", "))
        }
        Command::SetKeys { clip, prop, .. } | Command::SetKey { clip, prop, .. } | Command::RemoveKey { clip, prop, .. } => {
            format!("{}: Keyframes {}", clip_name(project, clip), german(prop))
        }
        Command::AddEffect { clip, kind, .. } => {
            let name = effects::info(kind).map_or_else(|_| kind.clone(), |e| e.name.to_string());
            format!("{}: Effekt {name}", clip_name(project, clip))
        }
        Command::SetEffect { clip, .. } => format!("{}: Effekt geändert", clip_name(project, clip)),
        Command::RemoveEffect { clip, .. } => format!("{}: Effekt entfernt", clip_name(project, clip)),
        Command::SetTransition { clip, transition, .. } => match transition {
            Some(_) => format!("Übergang an {}", clip_name(project, clip)),
            None => format!("Übergang von {} entfernt", clip_name(project, clip)),
        },
        Command::DetachAudio { clip } => format!("Ton von {} abgetrennt", clip_name(project, clip)),
        Command::SetTrack { track: id, muted, hidden, locked, solo, name, volume, height } => {
            let what = match (muted, hidden, locked, solo, name, volume, height) {
                (Some(on), ..) => if *on { "stumm" } else { "Ton an" }.to_string(),
                (_, Some(on), ..) => if *on { "ausgeblendet" } else { "eingeblendet" }.to_string(),
                (_, _, Some(on), ..) => if *on { "gesperrt" } else { "entsperrt" }.to_string(),
                (_, _, _, Some(on), ..) => if *on { "solo" } else { "Solo aus" }.to_string(),
                (_, _, _, _, Some(_), ..) => "umbenannt".to_string(),
                (_, _, _, _, _, Some(v), _) => format!("Lautstärke {}", percent(*v)),
                _ => "Höhe".to_string(),
            };
            format!("Spur {}: {what}", track(id))
        }
        other => label(other),
    }
}

pub fn label(command: &Command) -> String {
    let debug = format!("{command:?}");
    let name = debug.split([' ', '{', '(']).next().unwrap_or("");
    match name {
        "AddClip" => "Clip hinzugefügt",
        "Split" => "Geteilt",
        "Trim" => "Gekürzt",
        "Move" | "MoveMany" => "Verschoben",
        "Delete" => "Gelöscht",
        "Paste" => "Eingefügt",
        "CutRange" => "Bereich geschnitten",
        "CloseGap" => "Lücke geschlossen",
        "Slip" => "Ausschnitt verschoben",
        "Roll" => "Schnitt verschoben",
        "SetClip" => "Clip geändert",
        "SetKeys" | "SetKey" => "Keyframe",
        "RemoveKey" => "Keyframe entfernt",
        "AddEffect" => "Effekt hinzugefügt",
        "CopyEffects" => "Effekte übertragen",
        "Align" => "Ton synchronisiert",
        "ShiftAll" => "Alles dahinter verschoben",
        "SetEffect" => "Effekt geändert",
        "RemoveEffect" => "Effekt entfernt",
        "MoveEffect" => "Effekt verschoben",
        "SetTransition" => "Übergang",
        "DetachAudio" => "Ton abgetrennt",
        "AddTrack" => "Spur hinzugefügt",
        "RemoveTrack" => "Spur entfernt",
        "SetTrack" | "MoveTrack" => "Spur geändert",
        "SetLabel" => "Farbe und Beschriftung",
        "AddMarker" => "Marker gesetzt",
        "UpdateMarker" => "Marker geändert",
        "RemoveMarker" => "Marker gelöscht",
        "SetRange" => "In/Out-Bereich",
        "ReplaceCaptions" => "Untertitel: ersetzt",
        "SetBeats" => "Beat-Raster",
        "AddCaption" | "SetCaption" | "RemoveCaption" | "ClearCaptions" | "SetCaptionStyle" => "Untertitel",
        "Group" => "Gruppiert",
        "Ungroup" => "Gruppe gelöst",
        "SetDesign" => "Design",
        "SetProject" => "Projekt geändert",
        other => other,
    }
    .into()
}

pub fn apply(project: &mut Project, command: Command) -> Result<String, String> {
    let fps = project.timeline.fps;
    let secs = |f: u32| f as f64 / fps as f64;
    match command {
        Command::AddClip { media, track, at, offset, duration, insert, params, volume, fade_in, fade_out } => {
            if media == ADJUSTMENT && project.media(ADJUSTMENT).is_none() {
                project.media.push(Media::adjustment());
            }
            let length = source_length(project, &media)?;
            let kind = kind_of(project, &media)?;
            let graphic = matches!(kind, MediaKind::Graphic | MediaKind::Adjustment);
            let t = match track {
                Some(id) => track_index(project, &id)?,
                // Graphics lie above the picture, wherever there is room; an adjustment layer above all.
                None if graphic => {
                    let start = frames(at.unwrap_or(0.0), fps)?;
                    let end = start + frames(duration.unwrap_or(4.0), fps)?.max(1);
                    if kind == MediaKind::Adjustment {
                        top_track(project, start, end)
                    } else {
                        free_track(project, TrackKind::Video, start, end)
                    }
                }
                None => {
                    let wanted = if kind == MediaKind::Audio { "A1" } else { "V1" };
                    let side = if kind == MediaKind::Audio { TrackKind::Audio } else { TrackKind::Video };
                    // Sound put on a place that A1 already uses goes to a track that is free there.
                    let span = match at {
                        Some(at) if kind == MediaKind::Audio && !insert => {
                            let start = frames(at, fps)?;
                            let seconds = duration.or(length.map(|l| l - offset.unwrap_or(0.0).max(0.0))).unwrap_or(5.0);
                            Some((start, start + frames(seconds.max(0.0), fps)?.max(1)))
                        }
                        _ => None,
                    };
                    match track_index(project, wanted) {
                        Ok(t) if !project.timeline.tracks[t].locked && span.is_none_or(|(s, e)| project.timeline.tracks[t].clips.iter().all(|c| c.end() <= s || c.start >= e)) => t,
                        _ => free_track(project, side, span.map_or(0, |s| s.0), span.map_or(u32::MAX, |s| s.1)),
                    }
                }
            };
            unlocked(project, t)?;
            fits_track(project, &media, project.timeline.tracks[t].kind)?;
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
            if let Some(v) = volume.filter(|v| v.is_finite()) {
                clip.volume = v.clamp(0.0, 4.0);
            }
            for (fade, slot) in [(fade_in, &mut clip.fade_in), (fade_out, &mut clip.fade_out)] {
                if let Some(s) = fade.filter(|s| s.is_finite() && *s > 0.0) {
                    *slot = frames(s, fps)?.min(clip.duration);
                }
            }
            if insert {
                split_track(project, t, start);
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
        Command::Split { at, clip, clips } => {
            let at = frames(at, fps)?;
            let targets: Vec<String> = match clips.or_else(|| clip.map(|id| vec![id])) {
                Some(ids) => ids,
                None => project
                    .timeline
                    .tracks
                    .iter()
                    .filter(|t| !t.locked)
                    .flat_map(|t| &t.clips)
                    .filter(|c| c.start < at && at < c.end())
                    .map(|c| c.id.clone())
                    .collect(),
            };
            if targets.is_empty() {
                return Err("an dieser Stelle liegt kein Clip".into());
            }
            for id in &targets {
                let (t, i) = editable(project, id)?;
                let c = &project.timeline.tracks[t].clips[i];
                if at <= c.start || at >= c.end() {
                    return Err(format!("{:.2}s liegt nicht innerhalb von Clip {id}", secs(at)));
                }
                split_at(project, t, i, at);
            }
            relink(project, at);
            Ok(format!("{} Clip(s) bei {:.2}s geteilt", targets.len(), secs(at)))
        }
        Command::Trim { clip, start, end, ripple, ripple_all } => {
            let (t, i, old, mut new) = trimmed(project, &clip, start, end)?;
            if ripple_all {
                // The clip keeps its place; clips linked with it that cover the same time are cut
                // the same way, and everything behind them follows on all tracks.
                let partners: Vec<String> = match &old.group {
                    Some(g) => project
                        .timeline
                        .tracks
                        .iter()
                        .filter(|tr| !tr.locked)
                        .flat_map(|tr| &tr.clips)
                        .filter(|c| c.id != old.id && c.group.as_ref() == Some(g) && c.start == old.start && c.end() == old.end())
                        .map(|c| c.id.clone())
                        .collect(),
                    None => Vec::new(),
                };
                let mut cut = vec![(t, i, new)];
                for p in &partners {
                    let (pt, pi, _, pnew) = trimmed(project, p, start, end)?;
                    cut.push((pt, pi, pnew));
                }
                let delta = cut[0].2.duration as i64 - old.duration as i64;
                for (ct, ci, mut c) in cut {
                    c.start = old.start;
                    project.timeline.tracks[ct].clips[ci] = c;
                }
                let mut except: Vec<&str> = partners.iter().map(String::as_str).collect();
                except.push(&old.id);
                shift_all(project, old.end(), delta, &except)?;
                let c = &project.timeline.tracks[t].clips[i];
                return Ok(format!(
                    "Clip {clip} läuft jetzt von {:.2}s bis {:.2}s, alles dahinter auf allen Spuren um {:+.2}s verschoben",
                    secs(c.start),
                    secs(c.end()),
                    delta as f64 / fps as f64
                ));
            }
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
            let (t, i) = editable(project, &clip)?;
            let target = match track {
                Some(id) => track_index(project, &id)?,
                None => t,
            };
            unlocked(project, target)?;
            let mut moved = project.timeline.tracks[t].clips[i].clone();
            fits_track(project, &moved.media, project.timeline.tracks[target].kind)?;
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
        Command::MoveMany { moves } => {
            let mut lifted = Vec::new();
            for placement in &moves {
                let (t, i) = editable(project, &placement.clip)?;
                let target = match &placement.track {
                    Some(id) => track_index(project, id)?,
                    None => t,
                };
                unlocked(project, target)?;
                let mut clip = project.timeline.tracks[t].clips.remove(i);
                fits_track(project, &clip.media, project.timeline.tracks[target].kind)?;
                clip.start = frames(placement.at, fps)?;
                lifted.push((target, clip));
            }
            let count = lifted.len();
            for (target, clip) in lifted {
                let track = &mut project.timeline.tracks[target];
                check_free(track, &clip)?;
                track.clips.push(clip);
                sort(track);
            }
            Ok(format!("{count} Clip(s) verschoben"))
        }
        Command::Delete { clip, ripple, ripple_all } => {
            let (t, i) = editable(project, &clip)?;
            if ripple_all {
                // The time of the clip goes from every track that has nothing else there.
                let gone = project.timeline.tracks[t].clips.remove(i);
                let busy = project
                    .timeline
                    .tracks
                    .iter()
                    .filter(|tr| !tr.locked)
                    .flat_map(|tr| &tr.clips)
                    .find(|c| c.start < gone.end() && c.end() > gone.start);
                if let Some(other) = busy {
                    return Err(format!(
                        "Clip {} liegt in derselben Zeit; lösche ihn mit oder nimm cut_range, um die Zeit überall herauszuschneiden",
                        other.id
                    ));
                }
                shift_all(project, gone.end(), -(gone.duration as i64), &[])?;
                return Ok(format!("Clip {clip} gelöscht, alles dahinter auf allen Spuren nachgerückt"));
            }
            let track = &mut project.timeline.tracks[t];
            let gone = track.clips.remove(i);
            if ripple {
                shift_from(track, gone.end(), -(gone.duration as i64), None);
            }
            Ok(format!("Clip {clip} gelöscht"))
        }
        Command::Paste { clips, at } => {
            let at = frames(at, fps)?;
            let first = clips.iter().map(|p| p.clip.start).min().ok_or("nichts zum Einfügen")?;
            let mut made = Vec::new();
            // Pasted groups are new groups, and only if more than one of them came along.
            let mut groups: std::collections::HashMap<String, (usize, Option<String>)> = std::collections::HashMap::new();
            for pasted in &clips {
                if let Some(g) = &pasted.clip.group {
                    groups.entry(g.clone()).or_insert((0, None)).0 += 1;
                }
            }
            for (_, (count, new)) in groups.iter_mut() {
                if *count > 1 {
                    *new = Some(project.fresh_id("g"));
                }
            }
            for pasted in clips {
                let mut clip = *pasted.clip;
                clip.group = clip.group.and_then(|g| groups.get(&g).and_then(|(_, new)| new.clone()));
                let kind = kind_of(project, &clip.media)?;
                let side = match track_index(project, &pasted.track) {
                    Ok(t) => project.timeline.tracks[t].kind,
                    Err(_) if kind == MediaKind::Audio => TrackKind::Audio,
                    Err(_) => TrackKind::Video,
                };
                clip.start = at + (clip.start - first);
                clip.duration = clip.duration.max(1);
                clip.transition = None;
                clip.transition_out = None;
                clip.id = project.fresh_id("c");
                for effect in &mut clip.effects {
                    effects::info(&effect.kind)?;
                }
                // The old track if there is room, otherwise the next free one.
                let t = match track_index(project, &pasted.track) {
                    Ok(t) if !project.timeline.tracks[t].locked && check_free(&project.timeline.tracks[t], &clip).is_ok() => t,
                    _ => free_track(project, side, clip.start, clip.end()),
                };
                fits_track(project, &clip.media, project.timeline.tracks[t].kind)?;
                made.push(clip.id.clone());
                project.timeline.tracks[t].clips.push(clip);
                sort(&mut project.timeline.tracks[t]);
            }
            Ok(format!("Eingefügt: {}", made.join(" ")))
        }
        Command::CutRange { from, to, keep_gap } => {
            let (from, to) = (frames(from, fps)?, frames(to, fps)?);
            if to <= from {
                return Err("to muss größer als from sein".into());
            }
            let length = (to - from) as i64;
            for t in 0..project.timeline.tracks.len() {
                if project.timeline.tracks[t].locked {
                    continue;
                }
                split_track(project, t, from);
                split_track(project, t, to);
                let track = &mut project.timeline.tracks[t];
                track.clips.retain(|c| c.end() <= from || c.start >= to);
                if !keep_gap {
                    shift_from(track, to, -length, None);
                }
            }
            // What lies behind the cut is linked among itself again, not with what lies before it.
            relink(project, if keep_gap { to } else { from });
            if keep_gap {
                return Ok(format!("{:.2}s bis {:.2}s geleert", secs(from), secs(to)));
            }
            cut_annotations(project, from, to);
            Ok(format!("{:.2}s bis {:.2}s herausgeschnitten und Lücke geschlossen", secs(from), secs(to)))
        }
        Command::ShiftAll { at, by } => {
            if !by.is_finite() || by.abs() > 86_400.0 {
                return Err(format!("ungültige Verschiebung: {by}"));
            }
            let from = frames(at, fps)?;
            let by = (by * fps as f64).round() as i64;
            if by == 0 {
                return Err("by ist kürzer als ein Bild".into());
            }
            let moved = shift_all(project, from, by, &[])?;
            if moved == 0 {
                return Err(format!("ab {:.2}s beginnt kein Clip", secs(from)));
            }
            Ok(format!("{moved} Clip(s) ab {:.2}s auf allen Spuren um {:+.2}s verschoben", secs(from), by as f64 / fps as f64))
        }
        Command::CloseGap { track, at } => {
            let t = track_index(project, &track)?;
            unlocked(project, t)?;
            let at = frames(at, fps)?;
            let clips = &project.timeline.tracks[t].clips;
            let next = clips.iter().filter(|c| c.start > at).map(|c| c.start).min().ok_or("dahinter liegt nichts")?;
            let previous = clips.iter().filter(|c| c.end() <= at).map(Clip::end).max().unwrap_or(0);
            if clips.iter().any(|c| c.start <= at && at < c.end()) || next <= previous {
                return Err("dort ist keine Lücke".into());
            }
            shift_from(&mut project.timeline.tracks[t], next, -((next - previous) as i64), None);
            Ok(format!("Lücke auf {track} geschlossen"))
        }
        Command::Slip { clip, offset } => {
            let (t, i) = editable(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            if let Some(length) = source_length(project, &c.media)? {
                let used = c.source_span(c.duration, fps);
                c.offset = offset.clamp(0.0, (length - used).max(0.0));
            }
            project.timeline.tracks[t].clips[i] = c;
            Ok(format!("Ausschnitt von Clip {clip} verschoben"))
        }
        Command::Align { clip, at, offset, duration } => {
            let (t, i) = editable(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            if !offset.is_finite() || offset < 0.0 {
                return Err("offset ab 0 Sekunden".into());
            }
            c.start = frames(at, fps)?;
            c.offset = offset;
            if let Some(d) = duration {
                c.duration = frames(d, fps)?.max(1);
            }
            if let Some(length) = source_length(project, &c.media)? {
                if offset >= length {
                    return Err(format!("Quelle ist nur {length:.2}s lang"));
                }
            }
            keep_inside_source(project, &mut c)?;
            let track = &mut project.timeline.tracks[t];
            check_free(track, &c)?;
            let said = format!("Clip {clip} bei {:.2}s, Quelle ab {offset:.3}s", secs(c.start));
            track.clips[i] = c;
            sort(track);
            Ok(said)
        }
        Command::Roll { clip, at } => {
            let (t, i) = editable(project, &clip)?;
            let at = frames(at, fps)?;
            let clips = &project.timeline.tracks[t].clips;
            if i == 0 || clips[i - 1].end() != clips[i].start {
                return Err("davor liegt kein Clip ohne Lücke".into());
            }
            if at <= clips[i - 1].start || at >= clips[i].end() {
                return Err("der Schnitt muss innerhalb der beiden Clips bleiben".into());
            }
            let before = clips[i - 1].id.clone();
            let (first, second) = if at > clips[i].start { (clip.clone(), before.clone()) } else { (before.clone(), clip.clone()) };
            let time = secs(at);
            for id in [first, second] {
                let (start, end) = if id == clip { (Some(time), None) } else { (None, Some(time)) };
                apply(project, Command::Trim { clip: id, start, end, ripple: false, ripple_all: false })?;
            }
            Ok(format!("Schnitt bei {time:.2}s"))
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
            crop_left,
            crop_top,
            crop_right,
            crop_bottom,
            pan,
            blend,
            fit,
            fade_in,
            fade_out,
            params,
        } => {
            let (t, i) = editable(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            let old_end = c.end();
            for (name, value) in [
                ("volume", volume),
                ("opacity", opacity),
                ("scale", scale),
                ("x", x),
                ("y", y),
                ("rotation", rotation),
                ("brightness", brightness),
                ("contrast", contrast),
                ("saturation", saturation),
                ("cropLeft", crop_left),
                ("cropTop", crop_top),
                ("cropRight", crop_right),
                ("cropBottom", crop_bottom),
                ("pan", pan),
            ] {
                let Some(value) = value.filter(|v| v.is_finite()) else { continue };
                let (min, max, _) = property(&c, name)?;
                let slot = match name {
                    "volume" => &mut c.volume,
                    "opacity" => &mut c.opacity,
                    "scale" => &mut c.scale,
                    "x" => &mut c.x,
                    "y" => &mut c.y,
                    "rotation" => &mut c.rotation,
                    "brightness" => &mut c.brightness,
                    "contrast" => &mut c.contrast,
                    "saturation" => &mut c.saturation,
                    "cropLeft" => &mut c.crop_left,
                    "cropTop" => &mut c.crop_top,
                    "cropRight" => &mut c.crop_right,
                    "cropBottom" => &mut c.crop_bottom,
                    _ => &mut c.pan,
                };
                *slot = value.clamp(min, max);
                // A fixed value replaces the curve, otherwise nothing would change.
                c.keys.remove(name);
            }
            if let Some(params) = params {
                set_params(project, &mut c, params)?;
            }
            if let Some(fit) = fit {
                c.fit = fit;
            }
            if let Some(blend) = blend {
                c.blend = blend;
            }
            if let Some(speed) = speed.filter(|s| s.is_finite()) {
                let speed = speed.clamp(0.1, 16.0);
                // Same source material, so the length on the timeline changes.
                let material = c.source_span(c.duration, fps);
                let duration = ((material / speed * fps as f64).round() as u32).max(1);
                let factor = duration as f64 / c.duration as f64;
                c.keys.remove("speed");
                for keys in c.keys.values_mut() {
                    for k in keys.iter_mut() {
                        k.t = (k.t as f64 * factor).round() as u32;
                    }
                }
                c.duration = duration;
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
        Command::SetKeys { clip, prop, keys } => {
            let (t, i) = editable(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            let (min, max, _) = property(&c, &prop)?;
            let mut list = Vec::with_capacity(keys.len());
            for k in keys {
                if !k.value.is_finite() {
                    return Err("value: eine Zahl".into());
                }
                let (e, b) = match k.bezier {
                    Some(b) => (Ease::Bezier, Some(handles(b)?)),
                    None => (k.ease, (k.ease == Ease::Bezier).then_some(BEZIER)),
                };
                list.push(Key { t: frames(k.at, fps)?.min(c.duration), v: k.value.clamp(min, max), e, b });
            }
            list.sort_by_key(|k| k.t);
            list.dedup_by_key(|k| k.t);
            let count = list.len();
            if list.is_empty() {
                c.keys.remove(&prop);
            } else {
                c.keys.insert(prop.clone(), list);
            }
            keep_inside_source(project, &mut c)?;
            project.timeline.tracks[t].clips[i] = c;
            Ok(format!("{prop} von Clip {clip}: {count} Keyframes"))
        }
        Command::SetKey { clip, prop, at, value, ease, bezier } => {
            let (t, i) = editable(project, &clip)?;
            let mut c = project.timeline.tracks[t].clips[i].clone();
            let (min, max, base) = property(&c, &prop)?;
            let at = frames(at, fps)?.min(c.duration);
            let keys = c.keys.entry(prop.clone()).or_default();
            let current = anim::value_at(keys, at as f64, base);
            let previous = keys.iter().rev().find(|k| k.t <= at).map(|k| (k.e, k.b));
            let (e, b) = match (bezier, ease) {
                (Some(b), _) => (Ease::Bezier, Some(handles(b)?)),
                (None, Some(e)) => (e, (e == Ease::Bezier).then_some(BEZIER)),
                (None, None) => previous.unwrap_or((Ease::Smooth, None)),
            };
            let key = Key { t: at, v: value.filter(|v| v.is_finite()).unwrap_or(current).clamp(min, max), e, b };
            match keys.binary_search_by_key(&at, |k| k.t) {
                Ok(found) => keys[found] = key,
                Err(place) => keys.insert(place, key),
            }
            keep_inside_source(project, &mut c)?;
            project.timeline.tracks[t].clips[i] = c;
            Ok(format!("Keyframe {prop} bei {:.2}s", secs(at)))
        }
        Command::RemoveKey { clip, prop, at } => {
            let at = frames(at, fps)?;
            let c = clip_mut(project, &clip)?;
            let keys = c.keys.get_mut(&prop).ok_or_else(|| format!("{prop} hat keine Keyframes"))?;
            let found = keys.iter().position(|k| k.t.abs_diff(at) <= 1).ok_or("dort ist kein Keyframe")?;
            let gone = keys.remove(found);
            if keys.is_empty() {
                c.keys.remove(&prop);
                // The picture stays as it was at the removed key.
                let value = Value::from(gone.v);
                if let Some(rest) = prop.strip_prefix("fx:") {
                    if let Some((id, name)) = rest.split_once('.') {
                        if let Some(effect) = c.effects.iter_mut().find(|e| e.id == id) {
                            effect.params.insert(name.into(), value);
                        }
                    }
                } else {
                    let mut all = serde_json::to_value(&*c).map_err(|e| e.to_string())?;
                    all[prop.as_str()] = value;
                    *c = serde_json::from_value(all).map_err(|e| e.to_string())?;
                }
            }
            Ok(format!("Keyframe {prop} entfernt"))
        }
        Command::AddEffect { clip, kind, params } => {
            let info = effects::info(&kind)?;
            editable(project, &clip)?;
            let id = project.fresh_id("e");
            let mut effect = Effect { id: id.clone(), kind: kind.clone(), on: true, params: Map::new() };
            for (key, value) in params {
                let checked = info.param(&key)?.check(value)?;
                effect.params.insert(key, checked);
            }
            clip_mut(project, &clip)?.effects.push(effect);
            Ok(format!("{} ({id}) auf Clip {clip}", info.name))
        }
        Command::SetEffect { clip, effect, on, params } => {
            let c = clip_mut(project, &clip)?;
            let entry = c.effects.iter_mut().find(|e| e.id == effect).ok_or_else(|| format!("Effekt {effect} hat der Clip nicht"))?;
            entry.on = on.unwrap_or(entry.on);
            let info = effects::info(&entry.kind)?;
            let mut fixed = Vec::new();
            for (key, value) in params.unwrap_or_default() {
                if value.is_null() {
                    entry.params.remove(&key);
                } else {
                    let checked = info.param(&key)?.check(value)?;
                    entry.params.insert(key.clone(), checked);
                }
                fixed.push(format!("fx:{effect}.{key}"));
            }
            for prop in fixed {
                c.keys.remove(&prop);
            }
            Ok(format!("Effekt {effect} geändert"))
        }
        Command::RemoveEffect { clip, effect } => {
            let c = clip_mut(project, &clip)?;
            let before = c.effects.len();
            c.effects.retain(|e| e.id != effect);
            if c.effects.len() == before {
                return Err(format!("Effekt {effect} hat der Clip nicht"));
            }
            let prefix = format!("fx:{effect}.");
            c.keys.retain(|prop, _| !prop.starts_with(&prefix));
            Ok(format!("Effekt {effect} entfernt"))
        }
        Command::MoveEffect { clip, effect, up } => {
            let c = clip_mut(project, &clip)?;
            let i = c.effects.iter().position(|e| e.id == effect).ok_or_else(|| format!("Effekt {effect} hat der Clip nicht"))?;
            let j = if up { i.saturating_sub(1) } else { (i + 1).min(c.effects.len() - 1) };
            c.effects.swap(i, j);
            Ok("Reihenfolge geändert".into())
        }
        Command::CopyEffects { from, to, replace, only } => {
            let (ft, fi) = find(project, &from)?;
            let source = project.timeline.tracks[ft].clips[fi].clone();
            let chain: Vec<&Effect> = source
                .effects
                .iter()
                .filter(|e| only.as_ref().is_none_or(|o| o.contains(&e.id)))
                .collect();
            if chain.is_empty() {
                return Err(format!("Clip {from} hat keine Effekte zum Kopieren"));
            }
            let mut said = Vec::new();
            for target in to.iter().filter(|t| **t != from) {
                let (tt, ti) = editable(project, target)?;
                let media = project.media(&project.timeline.tracks[tt].clips[ti].media).ok_or("Medium fehlt")?;
                let sound = media.has_audio || media.kind == MediaKind::Audio;
                let picture = media.kind != MediaKind::Audio;
                let mut fresh = Vec::new();
                for effect in &chain {
                    let tone = effects::info(&effect.kind)?.group == "ton";
                    if (tone && sound) || (!tone && picture) {
                        fresh.push((project.fresh_id("e"), *effect));
                    }
                }
                let c = &mut project.timeline.tracks[tt].clips[ti];
                if replace {
                    c.effects.clear();
                    c.keys.retain(|prop, _| !prop.starts_with("fx:"));
                }
                for (id, effect) in &fresh {
                    c.effects.push(Effect { id: id.clone(), ..(*effect).clone() });
                    let old = format!("fx:{}.", effect.id);
                    for (prop, keys) in source.keys.iter().filter(|(p, _)| p.starts_with(&old)) {
                        // Keyframes stay at the same time after the clip start, as far as the clip is long.
                        let kept: Vec<Key> = keys.iter().filter(|k| k.t <= c.duration).cloned().collect();
                        if !kept.is_empty() {
                            c.keys.insert(format!("fx:{id}.{}", &prop[old.len()..]), kept);
                        }
                    }
                }
                said.push(format!("{target}: {}", fresh.len()));
            }
            if said.is_empty() {
                return Err("kein anderer Clip als Ziel".into());
            }
            Ok(format!("Effekte von {from} kopiert ({})", said.join(", ")))
        }
        Command::SetTransition { clip, transition, duration, offset, side } => {
            let outgoing = match side.as_deref() {
                None | Some("in") => false,
                Some("out") => true,
                Some(_) => return Err("side: \"in\" oder \"out\"".into()),
            };
            let (t, i) = editable(project, &clip)?;
            let (partner, graphics) = {
                let clips = &project.timeline.tracks[t].clips;
                // The clip on the other side of the cut, if it touches.
                let partner = if outgoing {
                    (i + 1 < clips.len() && clips[i + 1].start == clips[i].end()).then_some(i + 1)
                } else {
                    (i > 0 && clips[i - 1].end() == clips[i].start).then(|| i - 1)
                };
                let is_graphic = |c: &Clip| project.media(&c.media).is_some_and(|m| m.kind == MediaKind::Graphic);
                (partner, (is_graphic(&clips[i]), partner.is_some_and(|p| is_graphic(&clips[p]))))
            };
            let clips = &mut project.timeline.tracks[t].clips;
            // A graphic brings its own entrance and exit; a transition replaces it, and
            // taking the transition away brings it back.
            let own = |clips: &mut Vec<Clip>, i: usize, key: &str, on: bool| {
                if on {
                    clips[i].params.remove(key);
                } else {
                    clips[i].params.insert(key.into(), Value::from(0));
                }
            };
            let replace_own = |clips: &mut Vec<Clip>, on: bool| {
                // The owner's side, then the neighbour's side of the same cut.
                let (mine, theirs) = if outgoing { ("_aus", "_ein") } else { ("_ein", "_aus") };
                if graphics.0 {
                    own(clips, i, mine, on);
                }
                if let (Some(p), true) = (partner, graphics.1) {
                    own(clips, p, theirs, on);
                }
            };
            let Some(id) = transition else {
                if outgoing {
                    clips[i].transition_out = None;
                } else {
                    clips[i].transition = None;
                }
                if let Some(p) = partner {
                    if outgoing {
                        clips[p].transition = None;
                    } else {
                        clips[p].transition_out = None;
                    }
                }
                replace_own(clips, true);
                return Ok(format!("Übergang an Clip {clip} entfernt"));
            };
            let info = TRANSITIONS
                .iter()
                .find(|i| i.id == id)
                .ok_or_else(|| format!("Übergang {id} gibt es nicht (siehe list_transitions)"))?;
            let old = if outgoing { clips[i].transition_out.as_ref() } else { clips[i].transition.as_ref() };
            let length = match duration {
                Some(d) => frames(d, fps)?,
                None => match old {
                    Some(o) if o.id == id => o.duration,
                    _ => frames(info.duration, fps)?,
                },
            };
            let longest = clips[i].duration.max(partner.map_or(0, |p| clips[p].duration)) * 2;
            let offset = offset.filter(|o| o.is_finite()).or(old.map(|o| o.offset)).unwrap_or(0.0).clamp(-1.0, 1.0);
            let made = Transition { id, duration: length.clamp(2, longest.max(2)), offset };
            if outgoing {
                clips[i].transition_out = Some(made.clone());
            } else {
                clips[i].transition = Some(made.clone());
            }
            if let Some(p) = partner {
                if outgoing {
                    clips[p].transition = Some(made.clone());
                } else {
                    clips[p].transition_out = Some(made.clone());
                }
            }
            replace_own(clips, false);
            Ok(format!("{} an Clip {clip} ({:.2}s)", info.name, secs(made.duration)))
        }
        Command::SetLabel { clips, color, label } => {
            if let Some(c) = color.as_deref().filter(|c| !c.is_empty()) {
                if c.len() != 7 || !c.starts_with('#') || !c[1..].chars().all(|h| h.is_ascii_hexdigit()) {
                    return Err("color: #rrggbb oder leer".into());
                }
            }
            for id in &clips {
                let (t, i) = find(project, id)?;
                let c = &mut project.timeline.tracks[t].clips[i];
                if let Some(color) = &color {
                    c.color = (!color.is_empty()).then(|| color.to_lowercase());
                }
                if let Some(label) = &label {
                    let text: String = label.trim().chars().take(60).collect();
                    c.label = (!text.is_empty()).then_some(text);
                }
            }
            Ok(format!("{} Clip(s) beschriftet", clips.len()))
        }
        Command::DetachAudio { clip } => {
            let (t, i) = editable(project, &clip)?;
            let source = project.timeline.tracks[t].clips[i].clone();
            if project.timeline.tracks[t].kind != TrackKind::Video
                || project.media(&source.media).is_none_or(|m| !m.has_audio)
            {
                return Err("nur ein Videoclip mit Ton lässt sich trennen".into());
            }
            let target = free_track(project, TrackKind::Audio, source.start, source.end());
            let mut sound = Clip {
                id: project.fresh_id("c"),
                media: source.media.clone(),
                start: source.start,
                duration: source.duration,
                offset: source.offset,
                speed: source.speed,
                volume: source.volume,
                pan: source.pan,
                fade_in: source.fade_in,
                fade_out: source.fade_out,
                ..Clip::default()
            };
            for prop in ["speed", "volume", "pan"] {
                if let Some(keys) = source.keys.get(prop) {
                    sound.keys.insert(prop.into(), keys.clone());
                }
            }
            sound.effects = source
                .effects
                .iter()
                .filter(|e| effects::info(&e.kind).is_ok_and(|i| i.group == "ton"))
                .cloned()
                .collect();
            let id = sound.id.clone();
            // Picture and sound stay linked: they are picked, moved and deleted together.
            let link = match &source.group {
                Some(group) => group.clone(),
                None => project.fresh_id("g"),
            };
            sound.group = Some(link.clone());
            project.timeline.tracks[target].clips.push(sound);
            sort(&mut project.timeline.tracks[target]);
            // The track list may have grown, so look the clip up again.
            let (t, i) = find(project, &clip)?;
            let video = &mut project.timeline.tracks[t].clips[i];
            video.group = Some(link);
            video.volume = 0.0;
            video.keys.remove("volume");
            Ok(format!("Ton von Clip {clip} liegt jetzt als Clip {id} auf einer eigenen Spur"))
        }
        Command::AddTrack { kind, name } => {
            let id = new_track_id(project, kind);
            let mut track = Track::new(id.clone(), kind);
            track.name = name.unwrap_or_default();
            push_track(project, track);
            Ok(format!("Spur {id} angelegt"))
        }
        Command::RemoveTrack { track } => {
            let t = track_index(project, &track)?;
            unlocked(project, t)?;
            let kind = project.timeline.tracks[t].kind;
            if project.timeline.tracks.iter().filter(|x| x.kind == kind).count() == 1 {
                return Err("die letzte Spur ihrer Art bleibt".into());
            }
            let gone = project.timeline.tracks.remove(t);
            Ok(format!("Spur {track} mit {} Clip(s) gelöscht", gone.clips.len()))
        }
        Command::SetTrack { track, muted, hidden, locked, solo, name, volume, height } => {
            let t = track_index(project, &track)?;
            let entry = &mut project.timeline.tracks[t];
            entry.muted = muted.unwrap_or(entry.muted);
            entry.hidden = hidden.unwrap_or(entry.hidden);
            entry.locked = locked.unwrap_or(entry.locked);
            entry.solo = solo.unwrap_or(entry.solo);
            if let Some(height) = height {
                entry.height = (height > 0).then(|| height.clamp(24, 400));
            }
            if let Some(name) = name {
                entry.name = name.chars().take(30).collect();
            }
            if let Some(volume) = volume.filter(|v| v.is_finite()) {
                entry.volume = volume.clamp(0.0, 4.0);
            }
            Ok(format!("Spur {track} geändert"))
        }
        Command::MoveTrack { track, up } => {
            let t = track_index(project, &track)?;
            let other = if up { t.checked_sub(1) } else { Some(t + 1) };
            let tracks = &mut project.timeline.tracks;
            match other.filter(|&o| o < tracks.len() && tracks[o].kind == tracks[t].kind) {
                Some(o) => {
                    tracks.swap(t, o);
                    Ok(format!("Spur {track} verschoben"))
                }
                None => Err("weiter geht es nicht".into()),
            }
        }
        Command::AddMarker { at, text } => {
            let at = frames(at, fps)?;
            let id = project.fresh_id("m");
            project.timeline.markers.push(Marker { id: id.clone(), at, text, done: false });
            project.timeline.markers.sort_by_key(|m| m.at);
            Ok(format!("Marker {id} bei {:.2}s", secs(at)))
        }
        Command::UpdateMarker { id, text, done, at } => {
            let moved = at.map(|at| frames(at, fps)).transpose()?;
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
            if let Some(frame) = moved {
                marker.at = frame;
                project.timeline.markers.sort_by_key(|m| m.at);
            }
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
        Command::SetRange { mark_in, mark_out, clear, clear_in, clear_out } => {
            let tl = &mut project.timeline;
            if clear {
                tl.mark_in = None;
                tl.mark_out = None;
                return Ok("In- und Out-Punkt entfernt".into());
            }
            if clear_in {
                tl.mark_in = None;
            }
            if clear_out {
                tl.mark_out = None;
            }
            if let Some(t) = mark_in {
                tl.mark_in = Some(frames(t, fps)?);
            }
            if let Some(t) = mark_out {
                tl.mark_out = Some(frames(t, fps)?);
            }
            // The newer point wins when they cross.
            if let (Some(a), Some(b)) = (tl.mark_in, tl.mark_out) {
                if a >= b {
                    if mark_in.is_some() {
                        tl.mark_out = None;
                    } else {
                        tl.mark_in = None;
                    }
                }
            }
            Ok("Bereich gesetzt".into())
        }
        Command::AddCaption { at, end, text } => {
            let (start, end) = (secs(frames(at, fps)?), secs(frames(end, fps)?));
            if end <= start {
                return Err("end muss nach at liegen".into());
            }
            let id = project.fresh_id("s");
            project.timeline.captions.push(Caption { id: id.clone(), media: String::new(), start, end, text, words: Vec::new() });
            Ok(format!("Untertitel {id}"))
        }
        Command::SetCaption { id, text, start, end } => {
            let caption = project
                .timeline
                .captions
                .iter_mut()
                .find(|c| c.id == id)
                .ok_or_else(|| format!("Untertitel {id} gibt es nicht"))?;
            if let Some(text) = text {
                if text != caption.text {
                    // The old word times no longer match the new text.
                    caption.words.clear();
                    caption.text = text;
                }
            }
            let shift = |value: Option<f64>| value.filter(|v| v.is_finite()).unwrap_or(0.0);
            let (a, b) = (caption.start + shift(start), caption.end + shift(end));
            if b - a < 0.1 {
                return Err("so kurz kann ein Untertitel nicht sein".into());
            }
            caption.start = a.max(0.0);
            caption.end = b;
            Ok(format!("Untertitel {id} geändert"))
        }
        Command::SetBeats { media, bpm, first, remove } => {
            if project.media(&media).is_none_or(|m| !m.has_audio) {
                return Err(format!("{media} hat keinen Ton"));
            }
            if remove {
                project.timeline.beats.remove(&media);
                return Ok(format!("Beat-Raster von {media} entfernt"));
            }
            let old = project.timeline.beats.get(&media);
            let bpm = bpm.or(old.map(|b| b.bpm)).ok_or("bpm fehlt")?;
            if !(20.0..=400.0).contains(&bpm) {
                return Err("bpm zwischen 20 und 400".into());
            }
            let first = first.or(old.map(|b| b.first)).unwrap_or(0.0);
            if !first.is_finite() {
                return Err("first: Sekunden in der Quelle".into());
            }
            let beats = crate::model::Beats { bpm, first: (first.rem_euclid(60.0 / bpm) * 1000.0).round() / 1000.0 };
            let said = format!("{media}: {} BPM, erster Schlag bei {:.3}s", beats.bpm, beats.first);
            project.timeline.beats.insert(media, beats);
            Ok(said)
        }
        Command::ReplaceCaptions { find, replace } => {
            let find = find.trim();
            if find.is_empty() {
                return Err("find: der Text, der gesucht wird".into());
            }
            let mut changed = 0;
            for caption in &mut project.timeline.captions {
                let Some(text) = replaced(&caption.text, find, &replace) else { continue };
                changed += 1;
                // Word times stay where each word changed on its own; a phrase across words loses them.
                let words: Vec<_> = caption.words.iter().map(|w| replaced(&w.w, find, &replace).unwrap_or_else(|| w.w.clone())).collect();
                if words.join(" ") == text {
                    for (word, new) in caption.words.iter_mut().zip(words) {
                        word.w = new;
                    }
                } else {
                    caption.words.clear();
                }
                caption.text = text;
            }
            if changed == 0 {
                return Err(format!("„{find}“ kommt in den Untertiteln nicht vor"));
            }
            Ok(format!("In {changed} Untertiteln ersetzt"))
        }
        Command::RemoveCaption { id } => {
            let before = project.timeline.captions.len();
            project.timeline.captions.retain(|c| c.id != id);
            if project.timeline.captions.len() == before {
                return Err(format!("Untertitel {id} gibt es nicht"));
            }
            Ok(format!("Untertitel {id} gelöscht"))
        }
        Command::ClearCaptions { media } => {
            let captions = &mut project.timeline.captions;
            let before = captions.len();
            captions.retain(|c| media.as_ref().is_some_and(|m| m != &c.media));
            Ok(format!("{} Untertitel gelöscht", before - captions.len()))
        }
        Command::SetCaptionStyle { look, size, y, accent, visible } => {
            let style = &mut project.timeline.caption_style;
            if let Some(look) = look {
                if !["ruhig", "box", "wort"].contains(&look.as_str()) {
                    return Err("look: ruhig, box oder wort".into());
                }
                style.look = look;
            }
            if let Some(size) = size.filter(|v| v.is_finite()) {
                style.size = size.clamp(20.0, 200.0);
            }
            if let Some(y) = y.filter(|v| v.is_finite()) {
                style.y = y.clamp(0.05, 0.97);
            }
            if let Some(accent) = accent {
                style.accent = colour(&accent)?;
            }
            style.visible = visible.unwrap_or(style.visible);
            Ok("Untertitel-Stil geändert".into())
        }
        Command::Group { clips } => {
            let mut touched: Vec<String> = Vec::new();
            for id in &clips {
                let clip = clip_mut(project, id)?;
                // Clips that were grouped before join the new group with all of theirs.
                if let Some(old) = clip.group.clone() {
                    touched.push(old);
                }
            }
            let members: Vec<String> = project
                .timeline
                .tracks
                .iter()
                .flat_map(|t| &t.clips)
                .filter(|c| clips.contains(&c.id) || c.group.as_ref().is_some_and(|g| touched.contains(g)))
                .map(|c| c.id.clone())
                .collect();
            if members.len() < 2 {
                return Err("zum Gruppieren braucht es mindestens zwei Clips".into());
            }
            let group = project.fresh_id("g");
            for track in &mut project.timeline.tracks {
                for clip in &mut track.clips {
                    if members.contains(&clip.id) {
                        clip.group = Some(group.clone());
                    }
                }
            }
            Ok(format!("Gruppe {group} aus {} Clips", members.len()))
        }
        Command::Ungroup { clips } => {
            let mut groups: Vec<String> = Vec::new();
            for id in &clips {
                if let Some(group) = clip_mut(project, id)?.group.clone() {
                    groups.push(group);
                }
            }
            let mut freed = 0;
            for track in &mut project.timeline.tracks {
                for clip in &mut track.clips {
                    if clip.group.as_ref().is_some_and(|g| groups.contains(g)) {
                        clip.group = None;
                        freed += 1;
                    }
                }
            }
            if freed == 0 {
                return Err("diese Clips gehören zu keiner Gruppe".into());
            }
            Ok(format!("{freed} Clips aus der Gruppe gelöst"))
        }
        Command::SetDesign { design, preset: wanted } => {
            let design = match wanted {
                Some(name) => {
                    let found = preset(&name).ok_or_else(|| {
                        let names: Vec<&str> = DESIGNS.iter().filter_map(|d| d["id"].as_str()).collect();
                        format!("Design {name} gibt es nicht ({})", names.join(", "))
                    })?;
                    let mut copy = found.clone();
                    copy.as_object_mut().map(|o| o.remove("notes"));
                    // The first one is the standard design.
                    (found["id"] != DESIGNS[0]["id"]).then_some(copy)
                }
                None => design,
            };
            if let Some(design) = &design {
                if !design.is_object() || design.to_string().len() > 300_000 {
                    return Err("design: ein Objekt, höchstens 300 KB".into());
                }
            }
            project.timeline.design = design;
            Ok("Design geändert".into())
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
                        for k in c.keys.values_mut().flatten() {
                            k.t = scale(k.t);
                        }
                        for t in [&mut c.transition, &mut c.transition_out].into_iter().flatten() {
                            t.duration = scale(t.duration).max(2);
                        }
                    }
                }
                for m in &mut tl.markers {
                    m.at = scale(m.at);
                }
                tl.mark_in = tl.mark_in.map(scale);
                tl.mark_out = tl.mark_out.map(scale);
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
    use serde_json::json;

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
            peaks: None,
            strip: None,
            credit: None,
        });
        p
    }

    fn run(p: &mut Project, json: serde_json::Value) -> Result<String, String> {
        apply(p, serde_json::from_value(json).map_err(|e| e.to_string())?)
    }

    #[test]
    fn detached_sound_stays_linked_and_falls_into_two_pairs_when_cut() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","at":0})).unwrap();
        let video = p.timeline.tracks.iter().flat_map(|t| &t.clips).next().unwrap().id.clone();
        run(&mut p, json!({"cmd":"detach_audio","clip":video})).unwrap();
        let groups = |p: &Project| p.timeline.tracks.iter().flat_map(|t| &t.clips).map(|c| (c.start, c.group.clone().unwrap())).collect::<Vec<_>>();
        let linked = groups(&p);
        assert_eq!(linked.len(), 2);
        assert_eq!(linked[0].1, linked[1].1);

        let ids: Vec<String> = p.timeline.tracks.iter().flat_map(|t| &t.clips).map(|c| c.id.clone()).collect();
        run(&mut p, json!({"cmd":"split","at":4,"clips":ids})).unwrap();
        let all = groups(&p);
        let before: Vec<_> = all.iter().filter(|c| c.0 == 0).collect();
        let after: Vec<_> = all.iter().filter(|c| c.0 > 0).collect();
        assert_eq!((before.len(), after.len()), (2, 2));
        assert_eq!(before[0].1, before[1].1);
        assert_eq!(after[0].1, after[1].1);
        assert_ne!(before[0].1, after[0].1);

        run(&mut p, json!({"cmd":"cut_range","from":1,"to":2,"keep_gap":true})).unwrap();
        assert_eq!(v1(&p).iter().map(|c| c.0).collect::<Vec<_>>(), vec![0, 60, 120]);
        run(&mut p, json!({"cmd":"cut_range","from":1,"to":2})).unwrap();
        assert_eq!(v1(&p).iter().map(|c| c.0).collect::<Vec<_>>(), vec![0, 30, 90]);
    }

    fn v1(p: &Project) -> Vec<(u32, u32, f64)> {
        p.timeline.tracks[1].clips.iter().map(|c| (c.start, c.end(), c.offset)).collect()
    }

    fn with_clip(extra: serde_json::Value) -> (Project, String) {
        let mut p = project();
        let mut add = json!({"cmd":"add_clip","media":"v"});
        add.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        run(&mut p, add).unwrap();
        let id = p.timeline.tracks[1].clips[0].id.clone();
        (p, id)
    }

    #[test]
    fn appends_clips_one_after_another() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","offset":5})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 210, 5.0)]);
    }

    #[test]
    fn refuses_overlap_unless_inserting() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":4})).unwrap();
        let add = json!({"cmd":"add_clip","media":"v","at":1,"duration":1});
        assert!(run(&mut p, add.clone()).is_err());
        let mut insert = add;
        insert["insert"] = true.into();
        run(&mut p, insert).unwrap();
        assert_eq!(v1(&p), vec![(0, 30, 0.0), (30, 60, 0.0), (60, 150, 1.0)]);
    }

    #[test]
    fn cut_range_removes_the_middle_and_closes_the_gap() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v"})).unwrap();
        run(&mut p, json!({"cmd":"add_marker","at":8,"text":"x"})).unwrap();
        run(&mut p, json!({"cmd":"add_caption","at":6,"end":7,"text":"hand"})).unwrap();
        run(&mut p, json!({"cmd":"cut_range","from":2,"to":5})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 210, 5.0)]);
        assert_eq!(p.timeline.markers[0].at, 150);
        assert_eq!((p.timeline.captions[0].start, p.timeline.captions[0].end), (3.0, 4.0));
    }

    #[test]
    fn a_locked_track_stays_as_it_is() {
        let (mut p, id) = with_clip(json!({}));
        run(&mut p, json!({"cmd":"set_track","track":"V1","locked":true})).unwrap();
        assert!(run(&mut p, json!({"cmd":"delete","clip":id})).is_err());
        run(&mut p, json!({"cmd":"cut_range","from":1,"to":2})).unwrap();
        assert_eq!(v1(&p), vec![(0, 300, 0.0)]);
    }

    #[test]
    fn trim_moves_the_source_position_and_respects_its_length() {
        let (mut p, id) = with_clip(json!({"offset":2,"duration":4}));
        run(&mut p, json!({"cmd":"trim","clip":id,"start":1})).unwrap();
        assert_eq!(v1(&p), vec![(30, 120, 3.0)]);
        assert!(run(&mut p, json!({"cmd":"trim","clip":id,"end":20})).is_err());
    }

    #[test]
    fn speed_changes_length_and_pushes_the_following_clip() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":4})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        let id = p.timeline.tracks[1].clips[0].id.clone();
        run(&mut p, json!({"cmd":"set_clip","clip":id,"speed":2})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 0.0), (60, 120, 0.0)]);
    }

    #[test]
    fn keyframes_follow_a_split() {
        let (mut p, id) = with_clip(json!({"duration":4}));
        run(&mut p, json!({"cmd":"set_keys","clip":id,"prop":"scale","keys":[
            {"at":0,"value":1,"ease":"linear"},{"at":4,"value":2}]}))
        .unwrap();
        run(&mut p, json!({"cmd":"split","at":1,"clip":id})).unwrap();
        let clips = &p.timeline.tracks[1].clips;
        let curve = |i: usize| clips[i].keys["scale"].iter().map(|k| (k.t, k.v)).collect::<Vec<_>>();
        assert_eq!(curve(0), [(0, 1.0), (30, 1.25)]);
        assert_eq!(curve(1), [(0, 1.25), (90, 2.0)]);
    }

    #[test]
    fn a_speed_ramp_never_runs_past_the_source() {
        let (mut p, id) = with_clip(json!({}));
        run(&mut p, json!({"cmd":"set_keys","clip":id,"prop":"speed","keys":[{"at":0,"value":2}]})).unwrap();
        // Ten seconds of source at double speed are five seconds.
        assert_eq!(p.timeline.tracks[1].clips[0].duration, 150);
    }

    #[test]
    fn removing_the_last_key_keeps_its_value() {
        let (mut p, id) = with_clip(json!({}));
        run(&mut p, json!({"cmd":"set_key","clip":id,"prop":"scale","at":1,"value":1.5})).unwrap();
        run(&mut p, json!({"cmd":"remove_key","clip":id,"prop":"scale","at":1})).unwrap();
        let clip = &p.timeline.tracks[1].clips[0];
        assert!(clip.keys.is_empty());
        assert_eq!(clip.scale, 1.5);
    }

    #[test]
    fn effects_are_checked_and_can_be_animated() {
        let (mut p, id) = with_clip(json!({}));
        assert!(run(&mut p, json!({"cmd":"add_effect","clip":id,"kind":"nix"})).is_err());
        assert!(run(&mut p, json!({"cmd":"add_effect","clip":id,"kind":"blur","params":{"raduis":1}})).is_err());
        run(&mut p, json!({"cmd":"add_effect","clip":id,"kind":"blur","params":{"radius":500}})).unwrap();
        let effect = p.timeline.tracks[1].clips[0].effects[0].clone();
        assert_eq!(effect.params["radius"], json!(80.0));
        let prop = format!("fx:{}.radius", effect.id);
        run(&mut p, json!({"cmd":"set_key","clip":id,"prop":prop,"at":0,"value":0})).unwrap();
        run(&mut p, json!({"cmd":"remove_effect","clip":id,"effect":effect.id})).unwrap();
        assert!(p.timeline.tracks[1].clips[0].keys.is_empty());
    }

    #[test]
    fn detaching_audio_silences_the_video() {
        let (mut p, id) = with_clip(json!({}));
        run(&mut p, json!({"cmd":"detach_audio","clip":id})).unwrap();
        assert_eq!(p.timeline.tracks[1].clips[0].volume, 0.0);
        assert_eq!(p.timeline.tracks[2].clips[0].volume, 1.0);
    }

    #[test]
    fn a_sound_on_a_busy_place_goes_to_a_free_track_and_carries_its_level() {
        let mut p = project();
        p.media.push(Media { id: "s".into(), name: "s.mp3".into(), kind: MediaKind::Audio, duration: 3.0, width: 0, height: 0, has_audio: true, ..p.media[0].clone() });
        run(&mut p, json!({"cmd":"add_clip","media":"s","at":1,"volume":0.5,"fade_in":0.5})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"s","at":2,"volume":9})).unwrap();
        let audio: Vec<(String, f64)> = p.timeline.tracks.iter().filter(|t| t.kind == TrackKind::Audio).flat_map(|t| t.clips.iter().map(|c| (t.id.clone(), c.volume))).collect();
        assert_eq!(audio, vec![("A1".to_string(), 0.5), ("A2".to_string(), 4.0)]);
        assert_eq!(p.timeline.tracks.iter().find(|t| t.id == "A1").unwrap().clips[0].fade_in, 15);
        // A later place on A1 stays on A1.
        run(&mut p, json!({"cmd":"add_clip","media":"s","at":8})).unwrap();
        assert_eq!(p.timeline.tracks.iter().find(|t| t.id == "A1").unwrap().clips.len(), 2);
    }

    #[test]
    fn several_clips_can_trade_places() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","offset":2,"duration":2})).unwrap();
        let ids: Vec<String> = p.timeline.tracks[1].clips.iter().map(|c| c.id.clone()).collect();
        run(&mut p, json!({"cmd":"move_many","moves":[{"clip":ids[0],"at":2},{"clip":ids[1],"at":0}]})).unwrap();
        assert_eq!(v1(&p), vec![(0, 60, 2.0), (60, 120, 0.0)]);
    }

    #[test]
    fn pasting_finds_room() {
        let (mut p, _) = with_clip(json!({"duration":2}));
        let clip = serde_json::to_value(&p.timeline.tracks[1].clips[0]).unwrap();
        run(&mut p, json!({"cmd":"paste","at":0,"clips":[{"track":"V1","clip":clip}]})).unwrap();
        assert_eq!(p.timeline.tracks[0].clips.len(), 1);
    }

    #[test]
    fn rolling_moves_the_cut_between_two_clips() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","offset":4,"duration":2})).unwrap();
        let second = p.timeline.tracks[1].clips[1].id.clone();
        run(&mut p, json!({"cmd":"roll","clip":second,"at":3})).unwrap();
        assert_eq!(v1(&p), vec![(0, 90, 0.0), (90, 120, 5.0)]);
    }

    #[test]
    fn tracks_can_be_added_and_removed() {
        let mut p = project();
        run(&mut p, json!({"cmd":"add_track","kind":"video"})).unwrap();
        run(&mut p, json!({"cmd":"add_track","kind":"audio","name":"Musik"})).unwrap();
        let ids = |p: &Project| p.timeline.tracks.iter().map(|t| t.id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(&p), ["V3", "V2", "V1", "A1", "A2", "A3"]);
        run(&mut p, json!({"cmd":"remove_track","track":"V2"})).unwrap();
        run(&mut p, json!({"cmd":"add_track","kind":"video"})).unwrap();
        assert_eq!(ids(&p)[0], "V4");
    }

    #[test]
    fn transitions_must_exist() {
        let (mut p, id) = with_clip(json!({}));
        assert!(run(&mut p, json!({"cmd":"set_transition","clip":id,"transition":"nix"})).is_err());
        run(&mut p, json!({"cmd":"set_transition","clip":id,"transition":"blitz"})).unwrap();
        assert_eq!(p.timeline.tracks[1].clips[0].transition.as_ref().unwrap().duration, 18);
    }

    #[test]
    fn a_transition_on_a_cut_belongs_to_both_clips() {
        let (mut p, first) = with_clip(json!({"duration": 2}));
        run(&mut p, json!({"cmd":"add_clip","media":"v","duration":2})).unwrap();
        let clips = |p: &Project| p.timeline.tracks[1].clips.clone();
        let second = clips(&p)[1].id.clone();
        run(&mut p, json!({"cmd":"set_transition","clip":first,"side":"out","transition":"blitz","offset":0.5})).unwrap();
        let both = clips(&p);
        assert_eq!(both[0].transition_out.as_ref().unwrap().offset, 0.5);
        assert_eq!(both[1].transition.as_ref().unwrap(), both[0].transition_out.as_ref().unwrap());
        // Changing it from the second clip changes the first one's too.
        run(&mut p, json!({"cmd":"set_transition","clip":second,"transition":"blitz","duration":0.4,"offset":-1})).unwrap();
        assert_eq!(clips(&p)[0].transition_out.as_ref().unwrap().offset, -1.0);
        assert_eq!(p.timeline.tracks[1].cut_transition(0).unwrap().duration, 12);
        // Moved apart, both keep their half.
        run(&mut p, json!({"cmd":"move","clip":second,"at":5})).unwrap();
        let apart = clips(&p);
        assert!(apart[0].transition_out.is_some() && apart[1].transition.is_some());
        assert!(p.timeline.tracks[1].cut_transition(0).is_none());
        // Removing it from one side removes it from the other when they touch.
        run(&mut p, json!({"cmd":"move","clip":second,"at":2})).unwrap();
        run(&mut p, json!({"cmd":"set_transition","clip":first,"side":"out","transition":null})).unwrap();
        assert!(clips(&p)[1].transition.is_none());
    }

    #[test]
    fn designs_come_by_name() {
        let mut p = project();
        run(&mut p, json!({"cmd":"set_design","preset":"Neon"})).unwrap();
        let design = p.timeline.design.clone().unwrap();
        assert_eq!(design["id"], "neon");
        assert!(design.get("notes").is_none());
        assert!(run(&mut p, json!({"cmd":"set_design","preset":"nix"})).is_err());
        run(&mut p, json!({"cmd":"set_design","preset":"klar"})).unwrap();
        assert!(p.timeline.design.is_none());
        assert_eq!(DESIGNS.len(), 11);
    }

    #[test]
    fn clips_get_colours_and_names() {
        let (mut p, id) = with_clip(json!({}));
        run(&mut p, json!({"cmd":"set_label","clips":[id],"color":"#FF6B6B","label":"  Intro  "})).unwrap();
        let c = &p.timeline.tracks[1].clips[0];
        assert_eq!((c.color.as_deref(), c.label.as_deref()), (Some("#ff6b6b"), Some("Intro")));
        assert!(run(&mut p, json!({"cmd":"set_label","clips":[id],"color":"rot"})).is_err());
        run(&mut p, json!({"cmd":"set_label","clips":[id],"color":"","label":""})).unwrap();
        assert!(p.timeline.tracks[1].clips[0].color.is_none() && p.timeline.tracks[1].clips[0].label.is_none());
    }

    #[test]
    fn typos_in_commands_are_reported() {
        let mut p = project();
        let err = run(&mut p, json!({"cmd":"add_clip","media":"v","durration":2}));
        assert!(err.unwrap_err().contains("durration"));
    }

    #[test]
    fn graphics_go_above_the_picture_and_take_params() {
        let mut p = project();
        p.media.push(Media { id: "g:titel".into(), kind: MediaKind::Graphic, duration: 0.0, ..p.media[0].clone() });
        run(&mut p, json!({"cmd":"add_clip","media":"v"})).unwrap();
        for _ in 0..3 {
            run(&mut p, json!({"cmd":"add_clip","media":"g:titel","at":1,"params":{"titel":"Hallo"}})).unwrap();
        }
        // V2, then two new tracks above, because V1 holds the video.
        let ids: Vec<&str> = p.timeline.tracks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, ["V4", "V3", "V2", "V1", "A1", "A2"]);
        let clip = p.timeline.tracks[2].clips[0].clone();
        assert_eq!((clip.start, clip.end(), &clip.params["titel"]), (30, 150, &json!("Hallo")));
        run(&mut p, json!({"cmd":"set_clip","clip":clip.id,"params":{"titel":null,"akzent":"#fff"}})).unwrap();
        assert_eq!(p.timeline.tracks[2].clips[0].params.keys().collect::<Vec<_>>(), ["akzent"]);
        let video = p.timeline.tracks[3].clips[0].id.clone();
        assert!(run(&mut p, json!({"cmd":"set_clip","clip":video,"params":{"a":1}})).is_err());
    }

    #[test]
    fn changing_fps_keeps_the_times() {
        let (mut p, _) = with_clip(json!({"duration":4}));
        run(&mut p, json!({"cmd":"set_project","fps":60})).unwrap();
        assert_eq!(v1(&p), vec![(0, 240, 0.0)]);
    }

    /// V1: A 0–4 s and B 4–6 s; above them on the top track C from 6 s; a marker at 5 s.
    fn three_clips() -> (Project, String, String, String) {
        let mut p = project();
        let (top, v1) = (p.timeline.tracks[0].id.clone(), p.timeline.tracks[1].id.clone());
        run(&mut p, json!({"cmd":"add_clip","media":"v","track":v1,"at":0,"duration":4})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","track":v1,"at":4,"offset":4,"duration":2})).unwrap();
        run(&mut p, json!({"cmd":"add_clip","media":"v","track":top,"at":6,"duration":1})).unwrap();
        run(&mut p, json!({"cmd":"add_marker","at":5,"text":"hier"})).unwrap();
        let a = p.timeline.tracks[1].clips[0].id.clone();
        let b = p.timeline.tracks[1].clips[1].id.clone();
        let c = p.timeline.tracks[0].clips[0].id.clone();
        (p, a, b, c)
    }

    fn start_of(p: &Project, id: &str) -> u32 {
        let (t, i) = find(p, id).unwrap();
        p.timeline.tracks[t].clips[i].start
    }

    #[test]
    fn ripple_all_moves_every_track_and_the_markers() {
        let (mut p, a, b, c) = three_clips();
        run(&mut p, json!({"cmd":"trim","clip":a,"end":3,"ripple_all":true})).unwrap();
        assert_eq!((start_of(&p, &a), start_of(&p, &b), start_of(&p, &c)), (0, 90, 150));
        assert_eq!(p.timeline.markers[0].at, 120);
        // Longer again: everything goes back.
        run(&mut p, json!({"cmd":"trim","clip":a,"end":4,"ripple_all":true})).unwrap();
        assert_eq!((start_of(&p, &b), start_of(&p, &c)), (120, 180));
    }

    #[test]
    fn ripple_all_cuts_linked_sound_of_the_same_length_along() {
        let (mut p, a, _, _) = three_clips();
        run(&mut p, json!({"cmd":"detach_audio","clip":a})).unwrap();
        let sound = p.timeline.tracks.iter().find(|t| t.kind == TrackKind::Audio).unwrap().clips[0].id.clone();
        run(&mut p, json!({"cmd":"trim","clip":a,"end":3.5,"ripple_all":true})).unwrap();
        let (t, i) = find(&p, &sound).unwrap();
        assert_eq!(p.timeline.tracks[t].clips[i].end(), 105);
    }

    #[test]
    fn shift_all_makes_room_and_refuses_to_overlap() {
        let (mut p, _, b, c) = three_clips();
        run(&mut p, json!({"cmd":"shift_all","at":4,"by":1.5})).unwrap();
        assert_eq!((start_of(&p, &b), start_of(&p, &c)), (165, 225));
        assert_eq!(p.timeline.markers[0].at, 195);
        // Back into the free 1.5 s works, further runs into A.
        assert!(run(&mut p, json!({"cmd":"shift_all","at":5.5,"by":-2})).is_err());
        run(&mut p, json!({"cmd":"shift_all","at":5.5,"by":-1.5})).unwrap();
        assert_eq!((start_of(&p, &b), start_of(&p, &c)), (120, 180));
    }

    #[test]
    fn delete_ripple_all_closes_the_gap_everywhere_if_nothing_else_is_there() {
        let (mut p, a, b, c) = three_clips();
        run(&mut p, json!({"cmd":"delete","clip":b,"ripple_all":true})).unwrap();
        assert_eq!(start_of(&p, &c), 120);
        // A shares its time with nothing else either.
        run(&mut p, json!({"cmd":"delete","clip":a,"ripple_all":true})).unwrap();
        assert_eq!(start_of(&p, &c), 0);
    }

    #[test]
    fn copy_effects_brings_the_chain_with_keyframes() {
        let (mut p, a, b, _) = three_clips();
        run(&mut p, json!({"cmd":"add_effect","clip":a,"kind":"mask","params":{"x":0.3}})).unwrap();
        run(&mut p, json!({"cmd":"add_effect","clip":a,"kind":"loudness"})).unwrap();
        let mask = p.timeline.tracks[1].clips[0].effects[0].id.clone();
        run(&mut p, json!({"cmd":"set_keys","clip":a,"prop":format!("fx:{mask}.y"),"keys":[{"at":0,"value":0.2},{"at":1,"value":0.8}]})).unwrap();
        run(&mut p, json!({"cmd":"copy_effects","from":a,"to":[b]})).unwrap();
        let target = &p.timeline.tracks[1].clips[1];
        assert_eq!(target.effects.iter().map(|e| e.kind.as_str()).collect::<Vec<_>>(), ["mask", "loudness"]);
        assert_ne!(target.effects[0].id, mask);
        assert_eq!(target.effects[0].params["x"], json!(0.3));
        assert_eq!(target.keys[&format!("fx:{}.y", target.effects[0].id)].len(), 2);
        // Replacing leaves only the copied ones.
        run(&mut p, json!({"cmd":"copy_effects","from":a,"to":[b],"replace":true,"only":[mask]})).unwrap();
        assert_eq!(p.timeline.tracks[1].clips[1].effects.len(), 1);
    }

    #[test]
    fn align_places_a_clip_with_its_source() {
        let (mut p, _, b, _) = three_clips();
        run(&mut p, json!({"cmd":"align","clip":b,"at":7,"offset":1.25,"duration":1})).unwrap();
        let (t, i) = find(&p, &b).unwrap();
        let clip = &p.timeline.tracks[t].clips[i];
        assert_eq!((clip.start, clip.duration, clip.offset), (210, 30, 1.25));
    }
}
