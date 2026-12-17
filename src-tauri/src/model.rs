//! The project file. Timeline positions are whole frames, source times are seconds.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::anim::{self, Key};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Video,
    Audio,
    Image,
    /// Titles and diagrams drawn by code.
    Graphic,
    /// No picture of its own: its effects apply to everything below while it lasts.
    Adjustment,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrackKind {
    Video,
    Audio,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Fit {
    #[default]
    Cover,
    Contain,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Blend {
    #[default]
    Normal,
    Multiply,
    Screen,
    Add,
    Overlay,
    Darken,
    Lighten,
    Difference,
    SoftLight,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: MediaKind,
    /// Seconds; images have 0 and may be any length on the timeline.
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
    /// Small file for the preview, `None` while it is being prepared.
    pub preview: Option<String>,
    /// Full quality file the webview can decode (the original if possible).
    pub full: Option<String>,
    pub error: Option<String>,
    /// Fingerprint of a graphic's code, so the window reloads it when it changes.
    #[serde(default)]
    pub revision: u32,
    /// Loudness curve of the sound, for the waveform in the timeline.
    #[serde(default)]
    pub peaks: Option<String>,
    /// Small pictures side by side, for the clips in the timeline.
    #[serde(default)]
    pub strip: Option<String>,
    /// The line to show with it when its license asks for one (sounds from the library).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credit: Option<String>,
}

impl Media {
    /// The one entry all adjustment layers point at. It has no file.
    pub fn adjustment() -> Media {
        Media {
            id: "adjust".into(),
            name: "Einstellungsebene".into(),
            path: String::new(),
            kind: MediaKind::Adjustment,
            duration: 0.0,
            width: 0,
            height: 0,
            has_audio: false,
            preview: None,
            full: None,
            error: None,
            revision: 0,
            peaks: None,
            strip: None,
            credit: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Transition {
    pub id: String,
    /// Frames.
    pub duration: u32,
    /// Where it lies around the cut: -1 entirely before it, 0 centred, 1 entirely after it.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub offset: f64,
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Effect {
    pub id: String,
    pub kind: String,
    #[serde(default = "yes")]
    pub on: bool,
    #[serde(default)]
    pub params: serde_json::Map<String, serde_json::Value>,
}

fn yes() -> bool {
    true
}

fn one() -> f64 {
    1.0
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Clip {
    pub id: String,
    pub media: String,
    pub start: u32,
    pub duration: u32,
    /// Position in the source (seconds) shown at `start`.
    pub offset: f64,
    pub speed: f64,
    pub volume: f64,
    pub opacity: f64,
    pub scale: f64,
    /// Shift as a fraction of the frame width / height.
    pub x: f64,
    pub y: f64,
    /// Degrees, clockwise.
    pub rotation: f64,
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    /// Parts cut off the source, as a fraction of its width / height.
    pub crop_left: f64,
    pub crop_top: f64,
    pub crop_right: f64,
    pub crop_bottom: f64,
    /// -1 left, 1 right.
    pub pan: f64,
    pub blend: Blend,
    pub fit: Fit,
    pub fade_in: u32,
    pub fade_out: u32,
    /// Transition from the clip before (or from black) into this one.
    pub transition: Option<Transition>,
    /// Texts, colours and numbers of a graphic.
    pub params: serde_json::Map<String, serde_json::Value>,
    /// Keyframes by property; effect parameters as `fx:<effect id>.<param>`.
    pub keys: BTreeMap<String, Vec<Key>>,
    pub effects: Vec<Effect>,
    /// Clips with the same group move, trim and get selected together.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// The transition at the end of the clip. On a cut it is the same one as the `transition` of the
    /// next clip; each keeps its half when the clips are moved apart.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition_out: Option<Transition>,
    /// Colour of the clip in the timeline, as `#rrggbb`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// A name of its own shown on the clip instead of the file name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

impl Default for Clip {
    fn default() -> Self {
        Clip {
            id: String::new(),
            media: String::new(),
            start: 0,
            duration: 1,
            offset: 0.0,
            speed: 1.0,
            volume: 1.0,
            opacity: 1.0,
            scale: 1.0,
            x: 0.0,
            y: 0.0,
            rotation: 0.0,
            brightness: 0.0,
            contrast: 1.0,
            saturation: 1.0,
            crop_left: 0.0,
            crop_top: 0.0,
            crop_right: 0.0,
            crop_bottom: 0.0,
            pan: 0.0,
            blend: Blend::Normal,
            fit: Fit::Cover,
            fade_in: 0,
            fade_out: 0,
            transition: None,
            params: serde_json::Map::new(),
            keys: BTreeMap::new(),
            effects: Vec::new(),
            group: None,
            transition_out: None,
            color: None,
            label: None,
        }
    }
}

impl Clip {
    pub fn end(&self) -> u32 {
        self.start + self.duration
    }

    fn keys_of(&self, prop: &str) -> &[Key] {
        self.keys.get(prop).map_or(&[], Vec::as_slice)
    }

    pub fn speed_at(&self, local: f64) -> f64 {
        anim::value_at(self.keys_of("speed"), local, self.speed).clamp(0.1, 16.0)
    }

    /// Seconds of source material used up after `local` frames.
    pub fn source_span(&self, local: u32, fps: u32) -> f64 {
        if self.keys_of("speed").is_empty() {
            return local as f64 / fps as f64 * self.speed;
        }
        (0..local).map(|f| self.speed_at(f as f64 + 0.5)).sum::<f64>() / fps as f64
    }

    /// Where the beats of this clip's sound lie on the timeline, in frames.
    pub fn beat_frames(&self, beats: &Beats, fps: u32) -> Vec<u32> {
        let step = 60.0 / beats.bpm;
        let span = self.source_span(self.duration, fps);
        let mut beat = ((self.offset - beats.first) / step - 1e-6).ceil().max(0.0);
        let mut frames = Vec::new();
        loop {
            let used = beats.first + beat * step - self.offset;
            if used > span {
                return frames;
            }
            let frame = self.frame_of_source(used.max(0.0), fps);
            if frame < self.duration {
                frames.push(self.start + frame);
            }
            beat += 1.0;
        }
    }

    /// The frame (from the clip start) at which `seconds` of source are used up.
    pub fn frame_of_source(&self, seconds: f64, fps: u32) -> u32 {
        if self.keys_of("speed").is_empty() {
            return (seconds / self.speed * fps as f64).round().max(0.0) as u32;
        }
        let mut used = 0.0;
        for f in 0..self.duration {
            let next = used + self.speed_at(f as f64 + 0.5) / fps as f64;
            if next >= seconds {
                return if seconds - used < next - seconds { f } else { f + 1 };
            }
            used = next;
        }
        self.duration
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub kind: TrackKind,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub locked: bool,
    /// While any track is solo, only solo tracks are heard.
    #[serde(default, skip_serializing_if = "is_false")]
    pub solo: bool,
    /// Height of the lane in the timeline in pixels; `None` follows the size setting.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    /// Volume of the whole track.
    #[serde(default = "one")]
    pub volume: f64,
    /// Sorted by start, never overlapping.
    pub clips: Vec<Clip>,
}

fn is_false(v: &bool) -> bool {
    !*v
}

impl Track {
    /// The transition on the cut between `clips[i]` and the clip after it, if they touch.
    pub fn cut_transition(&self, i: usize) -> Option<&Transition> {
        let (a, b) = (self.clips.get(i)?, self.clips.get(i + 1)?);
        (a.end() == b.start).then(|| b.transition.as_ref().or(a.transition_out.as_ref())).flatten()
    }

    pub fn new(id: impl Into<String>, kind: TrackKind) -> Self {
        Track {
            id: id.into(),
            kind,
            name: String::new(),
            muted: false,
            hidden: false,
            locked: false,
            solo: false,
            height: None,
            volume: 1.0,
            clips: Vec::new(),
        }
    }
}

/// The beat of a piece of music, in seconds of the source file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Beats {
    pub bpm: f64,
    /// Where the first beat lies, within the first beat length.
    pub first: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Marker {
    pub id: String,
    pub at: u32,
    pub text: String,
    #[serde(default)]
    pub done: bool,
}

/// One spoken word; times like the caption it belongs to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Word {
    pub s: f64,
    pub e: f64,
    pub w: String,
}

/// A subtitle. From speech recognition it belongs to a source file and follows
/// every cut of it; written by hand (`media` empty) it sits on the timeline.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Caption {
    pub id: String,
    #[serde(default)]
    pub media: String,
    /// Seconds in the source, or on the timeline when `media` is empty.
    pub start: f64,
    pub end: f64,
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<Word>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CaptionStyle {
    /// "ruhig", "box" or "wort" (word by word).
    pub look: String,
    /// Letter height on a picture whose short side is 1080.
    pub size: f64,
    /// 0 top, 1 bottom.
    pub y: f64,
    pub accent: String,
    pub visible: bool,
}

impl Default for CaptionStyle {
    fn default() -> Self {
        CaptionStyle { look: "box".into(), size: 54.0, y: 0.86, accent: "#5b8fce".into(), visible: true }
    }
}

/// Everything that undo restores.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timeline {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub tracks: Vec<Track>,
    pub markers: Vec<Marker>,
    /// Beat grids by media id.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub beats: std::collections::BTreeMap<String, Beats>,
    #[serde(default)]
    pub captions: Vec<Caption>,
    #[serde(default)]
    pub caption_style: CaptionStyle,
    /// In and out point for playing and exporting a part.
    #[serde(default)]
    pub mark_in: Option<u32>,
    #[serde(default)]
    pub mark_out: Option<u32>,
    /// The look of titles, lower thirds and other graphics; `None` is the standard design.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub design: Option<serde_json::Value>,
}

impl Timeline {
    /// Whether the sound of a track is heard: not muted, and solo if any track is.
    pub fn plays(&self, track: &Track) -> bool {
        !track.muted && (track.solo || !self.tracks.iter().any(|t| t.solo))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    #[serde(flatten)]
    pub timeline: Timeline,
    pub media: Vec<Media>,
    pub next_id: u64,
    /// The Claude conversation that belongs to this project.
    #[serde(default)]
    pub claude_session: Option<String>,
}

impl Project {
    pub fn new(name: &str) -> Self {
        Project {
            timeline: Timeline {
                name: name.into(),
                width: 1920,
                height: 1080,
                fps: 30,
                tracks: vec![
                    Track::new("V2", TrackKind::Video),
                    Track::new("V1", TrackKind::Video),
                    Track::new("A1", TrackKind::Audio),
                    Track::new("A2", TrackKind::Audio),
                ],
                markers: Vec::new(),
                beats: Default::default(),
                captions: Vec::new(),
                caption_style: CaptionStyle::default(),
                mark_in: None,
                mark_out: None,
                design: None,
            },
            media: Vec::new(),
            next_id: 1,
            claude_session: None,
        }
    }

    pub fn fresh_id(&mut self, prefix: &str) -> String {
        let id = format!("{prefix}{}", self.next_id);
        self.next_id += 1;
        id
    }

    /// End of the last clip in frames.
    pub fn length(&self) -> u32 {
        self.timeline
            .tracks
            .iter()
            .flat_map(|t| t.clips.iter().map(Clip::end))
            .max()
            .unwrap_or(0)
    }

    pub fn media(&self, id: &str) -> Option<&Media> {
        self.media.iter().find(|m| m.id == id)
    }
}
