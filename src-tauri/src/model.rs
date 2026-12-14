//! The project file. Timeline positions are whole frames, source times are seconds.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Video,
    Audio,
    Image,
    /// Titles and diagrams drawn by code.
    Graphic,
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
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Transition {
    pub id: String,
    /// Frames, centred on the cut.
    pub duration: u32,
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
    pub fit: Fit,
    pub fade_in: u32,
    pub fade_out: u32,
    /// Transition from the clip before (or from black) into this one.
    pub transition: Option<Transition>,
    /// Texts, colours and numbers of a graphic.
    pub params: serde_json::Map<String, serde_json::Value>,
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
            fit: Fit::Cover,
            fade_in: 0,
            fade_out: 0,
            transition: None,
            params: serde_json::Map::new(),
        }
    }
}

impl Clip {
    pub fn end(&self) -> u32 {
        self.start + self.duration
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub kind: TrackKind,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub hidden: bool,
    /// Sorted by start, never overlapping.
    pub clips: Vec<Clip>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Marker {
    pub id: String,
    pub at: u32,
    pub text: String,
    #[serde(default)]
    pub done: bool,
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
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    #[serde(flatten)]
    pub timeline: Timeline,
    pub media: Vec<Media>,
    pub next_id: u64,
}

impl Project {
    pub fn new(name: &str) -> Self {
        let track = |id: &str, kind| Track {
            id: id.into(),
            kind,
            muted: false,
            hidden: false,
            clips: Vec::new(),
        };
        Project {
            timeline: Timeline {
                name: name.into(),
                width: 1920,
                height: 1080,
                fps: 30,
                tracks: vec![
                    track("V2", TrackKind::Video),
                    track("V1", TrackKind::Video),
                    track("A1", TrackKind::Audio),
                    track("A2", TrackKind::Audio),
                ],
                markers: Vec::new(),
            },
            media: Vec::new(),
            next_id: 1,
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
}
