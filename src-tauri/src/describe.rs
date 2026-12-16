//! The project as Claude reads it: seconds instead of frames, defaults left out.

use serde_json::{json, Map, Value};

use crate::effects;
use crate::model::{Clip, Project, Transition};

pub fn describe(project: &Project) -> Value {
    let fps = project.timeline.fps as f64;
    let secs = |f: u32| json!((f as f64 / fps * 1000.0).round() / 1000.0);
    let transition = |t: &Transition| {
        let mut out = json!({"id": t.id, "duration": secs(t.duration)});
        if t.offset != 0.0 {
            out["offset"] = json!(t.offset);
        }
        out
    };
    let defaults = serde_json::to_value(Clip::default()).unwrap_or_default();
    let clip = |c: &Clip| {
        let mut out = Map::new();
        out.insert("id".into(), json!(c.id));
        out.insert("media".into(), json!(c.media));
        out.insert("start".into(), secs(c.start));
        out.insert("end".into(), secs(c.end()));
        out.insert("offset".into(), json!(c.offset));
        let all = serde_json::to_value(c).unwrap_or_default();
        let skip = ["id", "media", "start", "duration", "offset", "fadeIn", "fadeOut", "transition", "transitionOut", "keys", "effects"];
        for (key, value) in all.as_object().into_iter().flatten() {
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
            out.insert("transition".into(), transition(t));
        }
        if let Some(t) = &c.transition_out {
            out.insert("transition_out".into(), transition(t));
        }
        if !c.keys.is_empty() {
            let curves: Map<String, Value> = c
                .keys
                .iter()
                .map(|(prop, keys)| {
                    let list: Vec<Value> = keys.iter().map(|k| {
                        let mut key = json!({"at": secs(k.t), "value": k.v, "ease": k.e});
                        if let Some(b) = k.b {
                            key["bezier"] = json!(b);
                        }
                        key
                    }).collect();
                    (prop.clone(), json!(list))
                })
                .collect();
            out.insert("keys".into(), Value::Object(curves));
        }
        if !c.effects.is_empty() {
            let list: Vec<Value> = c
                .effects
                .iter()
                .map(|e| {
                    let mut entry = json!({"id": e.id, "kind": e.kind, "params": effects::values(&e.kind, &e.params)});
                    if !e.on {
                        entry["on"] = json!(false);
                    }
                    entry
                })
                .collect();
            out.insert("effects".into(), json!(list));
        }
        Value::Object(out)
    };
    let tl = &project.timeline;
    let mut out = json!({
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
        "tracks": tl.tracks.iter().map(|t| {
            let mut track = json!({
                "id": t.id,
                "kind": t.kind,
                "clips": t.clips.iter().map(&clip).collect::<Vec<_>>(),
            });
            for (key, set) in [("muted", t.muted), ("hidden", t.hidden), ("locked", t.locked), ("solo", t.solo)] {
                if set {
                    track[key] = json!(true);
                }
            }
            if !t.name.is_empty() {
                track["name"] = json!(t.name);
            }
            if t.volume != 1.0 {
                track["volume"] = json!(t.volume);
            }
            track
        }).collect::<Vec<_>>(),
        "markers": tl.markers.iter().map(|m| json!({
            "id": m.id, "at": secs(m.at), "text": m.text, "done": m.done,
        })).collect::<Vec<_>>(),
    });
    if !tl.beats.is_empty() {
        out["beats"] = json!(tl.beats);
    }
    if tl.mark_in.is_some() || tl.mark_out.is_some() {
        out["range"] = json!({"in": tl.mark_in.map(&secs), "out": tl.mark_out.map(&secs)});
    }
    // The design that is in effect, always: Claude is meant to use it for everything it draws.
    let design = tl.design.clone().unwrap_or_else(|| {
        let mut standard = crate::commands::DESIGNS[0].clone();
        standard.as_object_mut().map(|o| o.remove("notes"));
        standard
    });
    let mut shown = design.clone();
    if let Some(layouts) = shown.as_object_mut().and_then(|o| o.remove("layouts")) {
        let kinds: Vec<&String> = layouts.as_object().map(|o| o.keys().collect()).unwrap_or_default();
        shown["frei_geaenderte_grafiken"] = json!(kinds);
    }
    if let Some(found) = design["id"].as_str().and_then(crate::commands::preset) {
        shown["notes"] = found["notes"].clone();
    }
    out["design"] = shown;
    out["verfuegbare_designs"] = json!(crate::commands::DESIGNS.iter().filter_map(|d| d["id"].as_str()).collect::<Vec<_>>());
    if !tl.captions.is_empty() {
        out["captions"] = json!({
            "count": tl.captions.len(),
            "style": tl.caption_style,
            "hint": "Texte mit get_transcript",
        });
    }
    out
}
