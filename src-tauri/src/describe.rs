//! The project as Claude reads it: seconds instead of frames, defaults left out.

use serde_json::{json, Map, Value};

use crate::model::{Clip, Project};

pub fn describe(project: &Project) -> Value {
    let fps = project.timeline.fps as f64;
    let secs = |f: u32| json!((f as f64 / fps * 1000.0).round() / 1000.0);
    let defaults = serde_json::to_value(Clip::default()).unwrap_or_default();
    let clip = |c: &Clip| {
        let mut out = Map::new();
        out.insert("id".into(), json!(c.id));
        out.insert("media".into(), json!(c.media));
        out.insert("start".into(), secs(c.start));
        out.insert("end".into(), secs(c.end()));
        out.insert("offset".into(), json!(c.offset));
        let all = serde_json::to_value(c).unwrap_or_default();
        for (key, value) in all.as_object().into_iter().flatten() {
            let skip = ["id", "media", "start", "duration", "offset", "fadeIn", "fadeOut", "transition"];
            if !skip.contains(&key.as_str()) && *value != defaults[key] {
                out.insert(key.clone(), value.clone());
            }
        }
        if c.fade_in > 0 {
            out.insert("fade_in".into(), secs(c.fade_in));
        }
        if c.fade_out > 0 {
            out.insert("fade_out".into(), secs(c.fade_out));
        }
        if let Some(t) = &c.transition {
            out.insert("transition".into(), json!({"id": t.id, "duration": secs(t.duration)}));
        }
        Value::Object(out)
    };
    let tl = &project.timeline;
    json!({
        "name": tl.name,
        "width": tl.width,
        "height": tl.height,
        "fps": tl.fps,
        "length": secs(project.length()),
        "media": project.media.iter().map(|m| json!({
            "id": m.id,
            "name": m.name,
            "kind": m.kind,
            "duration": m.duration,
            "size": [m.width, m.height],
            "audio": m.has_audio,
            "status": match (&m.error, &m.preview) {
                (Some(error), _) => error.as_str(),
                (None, None) => "wird vorbereitet",
                _ => "bereit",
            },
        })).collect::<Vec<_>>(),
        "tracks": tl.tracks.iter().map(|t| json!({
            "id": t.id,
            "kind": t.kind,
            "muted": t.muted,
            "hidden": t.hidden,
            "clips": t.clips.iter().map(&clip).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "markers": tl.markers.iter().map(|m| json!({
            "id": m.id, "at": secs(m.at), "text": m.text, "done": m.done,
        })).collect::<Vec<_>>(),
    })
}
