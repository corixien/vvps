//! The tools Claude calls through MCP.

use std::path::Path;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::commands::TRANSITIONS;
use crate::editor::{self, editor, lock};
use crate::effects::EFFECTS;
use crate::export::Options;
use crate::mcp::Content;
use crate::media::{self, ImportMode};
use crate::model::{Media, MediaKind};
use crate::{captions, describe, graphics, web};

fn list_graphics(app: &AppHandle) -> Vec<String> {
    let media: Vec<Media> = lock(&editor(app).store).project.media.clone();
    media
        .iter()
        .filter(|m| m.kind == MediaKind::Graphic)
        .map(|m| {
            let info = editor::ask_window(app, "graphic-info", json!({ "media": m.id }))
                .map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
            format!("{} {}", m.id, info.unwrap_or_else(|e| format!("FEHLER: {e}")))
        })
        .collect()
}

/// Tells Claude once when the human changed the design since the last look, if the project
/// uses graphics of its own that may no longer fit.
fn design_hint(dir: &std::path::Path, project: &crate::model::Project) -> Option<String> {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let now = project.timeline.design.as_ref().map_or("standard".to_string(), |d| d.to_string());
    let mut hasher = DefaultHasher::new();
    now.hash(&mut hasher);
    let stamp = format!("{:x}", hasher.finish());
    let file = dir.join(".vvps/design-told.txt");
    let before = std::fs::read_to_string(&file).ok();
    if before.as_deref() == Some(stamp.as_str()) {
        return None;
    }
    let _ = std::fs::write(&file, &stamp);
    // The first look only notes the design.
    before.as_ref()?;
    let own: Vec<&str> = project
        .media
        .iter()
        .filter(|m| m.kind == crate::model::MediaKind::Graphic && m.id.strip_prefix("g:").is_some_and(|n| !graphics::is_template(n)))
        .filter(|m| project.timeline.tracks.iter().flat_map(|t| &t.clips).any(|c| c.media == m.id))
        .map(|m| m.id.as_str())
        .collect();
    (!own.is_empty()).then(|| {
        format!(
            "Der Mensch hat das Video-Design geändert. Frage ihn jetzt zuerst kurz, ob du die eigenen Motion Graphics im Projekt ({}) an das neue Design anpassen sollst. Die mitgelieferten Vorlagen folgen dem Design von selbst. Mach nichts, bevor er geantwortet hat.",
            own.join(", ")
        )
    })
}

/// Writes a graphic and draws it once. A broken one is not kept.
fn save_graphic(app: &AppHandle, name: &str, code: &str) -> Result<Vec<Content>, String> {
    if code.len() > 200_000 {
        return Err("Grafik ist zu groß".into());
    }
    let dir = lock(&editor(app).store).dir.clone();
    let path = graphics::file(&dir, name)?;
    let previous = std::fs::read_to_string(&path).ok();
    std::fs::write(&path, code).map_err(|e| e.to_string())?;
    let id = graphics::id(name);
    editor::reload_graphic(app)?;
    match editor::ask_window(app, "graphic-check", json!({ "media": id })) {
        Ok(picture) => Ok(vec![
            Content::Text(format!("Gespeichert als {id}. So sieht sie nach 2 Sekunden aus:")),
            Content::Jpeg(picture),
        ]),
        Err(error) => {
            match previous {
                Some(code) => std::fs::write(&path, code).map_err(|e| e.to_string())?,
                None => {
                    let _ = std::fs::remove_file(&path);
                    lock(&editor(app).store).project.media.retain(|m| m.id != id);
                }
            }
            editor::reload_graphic(app)?;
            Err(format!("Nicht gespeichert: {error}"))
        }
    }
}

fn effect_list() -> String {
    EFFECTS
        .iter()
        .map(|e| {
            let params: Vec<String> = e
                .params
                .iter()
                .map(|p| match (&p.choices, p.min, p.max) {
                    (Some(c), ..) => format!("{} (0..{}: {})", p.key, c.len() - 1, c.join("/")),
                    (None, Some(min), Some(max)) => format!("{} ({min}..{max}, sonst {})", p.key, p.default),
                    _ => format!("{} (Text, sonst {})", p.key, p.default),
                })
                .collect();
            format!("{} – {} [{}]: {}", e.kind, e.name, e.group, params.join(", "))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Waits for a running job, but not so long that the call times out.
fn wait_for_job(app: &AppHandle, seconds: u64) -> editor::Job {
    for _ in 0..seconds * 2 {
        if editor::job(app).state != "running" {
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    editor::job(app)
}

fn transcript(app: &AppHandle) -> String {
    let job = editor::job(app);
    if job.state == "running" && job.what == "transcribe" {
        let seconds = job.started.map_or(0, |s| s.elapsed().as_secs());
        return format!(
            "Spracherkennung läuft seit {seconds} s: {:.0} % ({}). Bei kurzen Aufnahmen meldet Whisper erst am Ende einen Fortschritt; \
             mach inzwischen etwas, das keine Zeiten braucht, und rufe später noch einmal get_transcript auf.",
            job.progress * 100.0,
            job.message
        );
    }
    let lines: Vec<String> = captions::shown(&lock(&editor(app).store).project)
        .iter()
        .map(|c| format!("{} {:.2}-{:.2} {}", c.id, c.from, c.to, c.text))
        .collect();
    if lines.is_empty() {
        "Noch keine Untertitel. Mit transcribe erzeugen.".into()
    } else {
        lines.join("\n")
    }
}

fn voice_track(app: &AppHandle, args: &Value) -> Result<String, String> {
    match args["track"].as_str() {
        Some(t) => Ok(t.into()),
        None => editor::default_voice_track(&lock(&editor(app).store).project).ok_or_else(|| "keine Spur mit Ton".into()),
    }
}

/// The instructions of the open project: for a Claude that does not run inside the project folder
/// and so does not read its CLAUDE.md and skills by itself.
fn guide(app: &AppHandle, name: Option<&str>) -> Result<String, String> {
    let dir = lock(&editor(app).store).dir.clone();
    let skills = dir.join(".claude").join("skills");
    let read = |path: std::path::PathBuf| std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()));
    match name {
        Some("CLAUDE") => read(dir.join("CLAUDE.md")),
        Some(n) if !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => read(skills.join(n).join("SKILL.md")),
        Some(_) => Err("name: nur Buchstaben, Ziffern und -".into()),
        None => {
            let mut text = read(dir.join("CLAUDE.md")).unwrap_or_default();
            text.push_str("\n\nSkills des Projekts (mit read_guide und name lesen, bevor du die Art Arbeit beginnst):\n");
            let mut names: Vec<String> = std::fs::read_dir(&skills).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).collect();
            names.sort();
            for n in names {
                let description = std::fs::read_to_string(skills.join(&n).join("SKILL.md"))
                    .ok()
                    .and_then(|t| t.lines().find_map(|l| l.strip_prefix("description:").map(|d| d.trim().to_string())))
                    .unwrap_or_default();
                text.push_str(&format!("- {n}: {description}\n"));
            }
            text.push_str("- CLAUDE: die Projektanleitung oben\n");
            Ok(text)
        }
    }
}

pub fn call(app: &AppHandle, name: &str, args: Value) -> Result<Vec<Content>, String> {
    let text = |t: String| Ok(vec![Content::Text(t)]);
    let times = || -> Result<Vec<f64>, String> {
        let list: Vec<f64> = serde_json::from_value(args["times"].clone())
            .map_err(|_| "times: Liste von Sekunden".to_string())?;
        if list.is_empty() || list.len() > 8 {
            return Err("times: 1 bis 8 Zeitpunkte".into());
        }
        Ok(list)
    };
    let number = |key: &str| args[key].as_f64();
    let string = |key: &str| args[key].as_str().ok_or_else(|| format!("{key} fehlt"));
    let steps = || args["steps"].as_u64().unwrap_or(1).clamp(1, 200) as u32;
    // Lets the window highlight what changes now.
    let start = || {
        web::emit(app, "claude-start", ());
    };
    let did = |said: String| {
        web::emit(app, "claude-did", vec![said.clone()]);
        text(said)
    };
    let editor_state = editor(app);
    match name {
        "get_project" => {
            let (mut state, hint) = {
                let store = lock(&editor_state.store);
                (describe::describe(&store.project), design_hint(&store.dir, &store.project))
            };
            if let Some(hint) = hint {
                state["design_geaendert"] = json!(hint);
            }
            state["oberflaeche"] = json!(web::surface(app));
            let ui = lock(&editor_state.ui);
            state["playhead"] = json!(ui.playhead);
            state["selected"] = json!(ui.selected);
            text(state.to_string())
        }
        "edit" => {
            let commands: Vec<Value> = match &args["commands"] {
                Value::Array(list) => list.clone(),
                // Some models send the list as a string.
                Value::String(s) => serde_json::from_str(s).map_err(|e| format!("commands: {e}"))?,
                _ => return Err("commands: Liste von Befehlen".into()),
            };
            start();
            let said = editor::run(app, commands)?;
            // Claude gets the ids, the person reads what happened in words.
            let words = lock(&editor_state.store).history().0.last().map(|label| label.to_string());
            web::emit(app, "claude-did", words.map_or_else(|| said.clone(), |w| vec![w]));
            text(said.join("\n"))
        }
        "import_media" => {
            let paths: Vec<String> =
                serde_json::from_value(args["paths"].clone()).map_err(|e| format!("paths: {e}"))?;
            // Claude never deletes originals: at most they are copied.
            let mode = if args["copy"].as_bool() == Some(true) { ImportMode::Copy } else { ImportMode::Keep };
            text(editor::import(app, &paths, mode)?.join("\n"))
        }
        "view_media" => {
            let id = args["media"].as_str().unwrap_or_default();
            let item = lock(&editor_state.store)
                .project
                .media(id)
                .cloned()
                .ok_or_else(|| format!("Medium {id} gibt es nicht"))?;
            let mut content = Vec::new();
            for time in times()? {
                content.push(Content::Text(format!("{} bei {time:.2}s", item.name)));
                content.push(Content::Jpeg(media::still(&item.path, time, 640)?));
            }
            Ok(content)
        }
        "view_frames" => {
            let mut content = Vec::new();
            for time in times()? {
                content.push(Content::Text(format!("Timeline bei {time:.2}s")));
                content.push(Content::Jpeg(editor::ask_window(app, "frame-request", json!({ "time": time }))?));
            }
            Ok(content)
        }
        "list_graphics" => text(list_graphics(app).join("\n")),
        "save_graphic" => save_graphic(app, args["name"].as_str().unwrap_or_default(), string("code")?),
        "list_effects" => text(effect_list()),
        "list_transitions" => text(
            TRANSITIONS
                .iter()
                .map(|t| format!("{} – {} ({}, {}s{})", t.id, t.name, t.group, t.duration, t.sound.as_ref().map_or(String::new(), |s| format!(", passender Sound: {s}"))))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        "seek" => {
            let time = number("time").ok_or("time: Sekunden")?.max(0.0);
            web::emit(app, "seek", time);
            text(format!("Abspielposition bei {time:.2}s"))
        }
        "transcribe" => {
            let language = args["language"].as_str().unwrap_or("auto").to_string();
            let vocabulary = args["vocabulary"].as_str().unwrap_or_default().to_string();
            let model = args["model"].as_str().unwrap_or("small");
            editor::transcribe(app, args["track"].as_str().map(str::to_string), model, language, vocabulary)?;
            let job = wait_for_job(app, 90);
            if job.state == "error" {
                return Err(job.message);
            }
            text(transcript(app))
        }
        "get_transcript" => text(transcript(app)),
        "find_pauses" => {
            let track = voice_track(app, &args)?;
            let found = editor::find_pauses(app, &track, number("min").unwrap_or(0.6), number("pad").unwrap_or(0.12), number("threshold"))?;
            // The human sees the same marks and can take them over or not.
            web::emit(app, "pauses", json!({ "track": track, "ranges": found }));
            let list: Vec<String> = found.iter().map(|r| format!("{:.2}-{:.2}", r.from, r.to)).collect();
            text(format!(
                "{} Pausen auf {track}: {}\nSchneiden: edit mit cut_range je Pause, von der letzten zur ersten.",
                list.len(),
                list.join(", ")
            ))
        }
        "cut_pauses" => {
            let track = voice_track(app, &args)?;
            let found = editor::find_pauses(app, &track, number("min").unwrap_or(0.6), number("pad").unwrap_or(0.12), number("threshold"))?;
            if found.is_empty() {
                return text("Keine Pausen gefunden".into());
            }
            start();
            let commands = found.iter().rev().map(|r| json!({"cmd": "cut_range", "from": r.from, "to": r.to})).collect();
            editor::run(app, commands)?;
            let saved: f64 = found.iter().map(|r| r.to - r.from).sum();
            did(format!("{} Pausen geschnitten, {saved:.1}s kürzer", found.len()))
        }
        "duck_music" => {
            start();
            let voice: Vec<String> = match &args["voice"] {
                Value::Array(list) => list.iter().filter_map(|v| v.as_str().map(String::from)).collect(),
                Value::String(v) => vec![v.clone()],
                _ => vec![voice_track(app, &Value::Null)?],
            };
            did(editor::duck(app, string("music")?, &voice, number("level").unwrap_or(0.25))?)
        }
        "freeze_frame" => {
            start();
            did(editor::freeze_frame(app, string("clip")?, number("at").ok_or("at: Sekunden")?, number("duration").unwrap_or(2.0))?)
        }
        "reverse_clip" => {
            start();
            did(editor::reverse_clip(app, string("clip")?)?)
        }
        "measure_loudness" => {
            let m = editor::loudness(app, number("from"), number("to"))?;
            text(format!(
                "{:.2}s bis {:.2}s: integriert {} LUFS ({}), Lautheitsumfang {} LU, True Peak {} dBTP{}, lauteste 3 s {} LUFS ab {}s",
                m["from"].as_f64().unwrap_or(0.0),
                m["to"].as_f64().unwrap_or(0.0),
                m["integrated"],
                m["verdict"].as_str().unwrap_or_default(),
                m["range"],
                m["peak"],
                if m["clipping"].as_bool() == Some(true) { " (zu hoch, über -1)" } else { "" },
                m["loudest"],
                m["loudestAt"]
            ))
        }
        "track_motion" => {
            start();
            let area = match &args["area"] {
                Value::Object(a) => {
                    let get = |k: &str| a.get(k).and_then(Value::as_f64).ok_or_else(|| format!("area.{k}: eine Zahl"));
                    Some([get("x")?, get("y")?, get("width")?, get("height")?])
                }
                _ => None,
            };
            let follow = args["follow"].as_array().map(|l| l.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
            did(editor::track_motion(
                app,
                editor::TrackOrder {
                    clip: string("clip")?.to_string(),
                    mask: args["mask"].as_str().map(String::from),
                    area,
                    at: number("at"),
                    scale: args["scale"].as_bool().unwrap_or(false),
                    follow,
                    stabilize: number("stabilize"),
                },
            )?)
        }
        "sync_audio" => {
            start();
            did(editor::sync_audio(app, string("clip")?, string("to")?, args["mute_camera"].as_bool().unwrap_or(false))?)
        }
        "undo" => {
            start();
            text(format!("{} Schritt(e) zurückgenommen", editor::history(app, false, steps())?))
        }
        "redo" => {
            start();
            text(format!("{} Schritt(e) wiederhergestellt", editor::history(app, true, steps())?))
        }
        "export" => {
            let options: Options = serde_json::from_value(args.clone()).map_err(|e| format!("Export: {e}"))?;
            text(format!("Export gestartet: {}", editor::export(app, options)?))
        }
        "export_status" => {
            let status = editor::export_status(app);
            text(serde_json::to_string(&status).map_err(|e| e.to_string())?)
        }
        "search_library" => {
            let _ = crate::library::scan();
            let query: crate::library::Query = serde_json::from_value(args.clone()).map_err(|e| format!("Suche: {e}"))?;
            let found = crate::library::search(&query);
            if found.is_empty() {
                let status = crate::library::status();
                return text(format!("Nichts gefunden. In der Bibliothek: {} Sounds, {} Musikstücke. Mit find_online_sounds im Netz suchen oder die Suche lockern.", status["sfx"], status["musik"]));
            }
            let lines: Vec<String> = found
                .iter()
                .map(|i| {
                    format!(
                        "{} | {} | {:.1}s | Lautstärke {} | {} | Qualität {}{}{}",
                        i.id,
                        i.title,
                        i.duration,
                        i.gain,
                        crate::library::license_name(&i.license),
                        i.quality,
                        i.bpm.map_or(String::new(), |b| format!(" | {b} BPM")),
                        if i.mood.is_empty() { String::new() } else { format!(" | {}", i.mood.join(", ")) },
                    )
                })
                .collect();
            text(lines.join("\n"))
        }
        "use_library" => {
            start();
            did(editor::library_use(app, string("id")?, number("at"), args["track"].as_str().map(String::from), number("volume"), number("duration"), number("fade_in"), number("fade_out"))?)
        }
        "find_online_sounds" => {
            let found = crate::library::search_online(string("query")?, args["kind"].as_str().unwrap_or("sfx"), args["only_cc0"].as_bool().unwrap_or(false), 12)?;
            if found.is_empty() {
                return text("Nichts gefunden, anderes Suchwort versuchen (englische Wörter finden mehr).".into());
            }
            let lines: Vec<String> = found
                .iter()
                .map(|x| format!("{} | {} | {} | {} | {}s | {} MB", x["id"].as_str().unwrap_or(""), x["title"].as_str().unwrap_or(""), x["creator"].as_str().unwrap_or(""), crate::library::license_name(x["license"].as_str().unwrap_or("")), x["seconds"], x["megabytes"]))
                .collect();
            text(lines.join("\n"))
        }
        "fetch_online_sound" => {
            start();
            let item = crate::library::fetch_online(string("id")?, args["kind"].as_str().unwrap_or("sfx"), args["category"].as_str().unwrap_or(""), false)?;
            text(format!("In der Bibliothek als {} (Qualität {}, Lautstärke {}). Mit use_library einsetzen.", item.id, item.quality, item.gain))
        }
        "add_sound_from_url" => {
            start();
            let item = crate::library::fetch_url(
                string("url")?,
                args["kind"].as_str().unwrap_or("sfx"),
                args["category"].as_str().unwrap_or(""),
                string("title")?,
                args["creator"].as_str().unwrap_or(""),
                string("license")?,
                string("page")?,
                args["credit"].as_str().unwrap_or(""),
            )?;
            text(format!("In der Bibliothek als {} (Qualität {}, Lautstärke {}). Mit use_library einsetzen.", item.id, item.quality, item.gain))
        }
        "get_credits" => {
            let lines = editor::credits(app);
            text(if lines.is_empty() { "Nichts, was genannt werden muss.".into() } else { lines.join("\n\n") })
        }
        "detect_beats" => {
            let project = lock(&editor_state.store).project.clone();
            let clips = || project.timeline.tracks.iter().flat_map(|t| &t.clips);
            let media = match (args["media"].as_str(), args["clip"].as_str()) {
                (Some(media), _) => media.to_string(),
                (None, Some(clip)) => clips().find(|c| c.id == clip).ok_or_else(|| format!("Clip {clip} gibt es nicht"))?.media.clone(),
                _ => return Err("clip oder media angeben".into()),
            };
            start();
            let beats = editor::detect_beats(app, &media)?;
            web::emit(app, "claude-did", vec!["Takt erkannt".to_string()]);
            let fps = project.timeline.fps;
            let mut said = format!("{} BPM (ein Schlag alle {:.3}s), erster Schlag bei {:.3}s der Quelle.", beats.bpm, 60.0 / beats.bpm, beats.first);
            for clip in clips().filter(|c| c.media == media) {
                let times: Vec<String> = clip.beat_frames(&beats, fps).iter().take(256).map(|&f| format!("{:.2}", f64::from(f) / f64::from(fps))).collect();
                said.push_str(&format!("\nSchläge in Clip {} auf der Timeline (s): {}", clip.id, times.join(" ")));
            }
            text(said)
        }
        "cancel_transcribe" => {
            crate::speech::cancel();
            text("Spracherkennung abgebrochen".into())
        }
        "import_lut" => {
            let name = editor::import_lut(app, &Path::new(string("path")?).display().to_string())?;
            text(format!("Look liegt im Projekt: {name}. Als file-Wert am Effekt lut verwenden."))
        }
        "ui_url" => {
            let (port, token) = editor_state.web.get().ok_or("Die Adresse für Browser ist nicht gestartet")?;
            text(format!(
                "http://127.0.0.1:{port}/#t={token}\nIm Browser-Bereich öffnen: Vorschau und Timeline zum Zuschauen und Eingreifen. view_frames und Export brauchen die Seite nicht."
            ))
        }
        "list_projects" => {
            let current = lock(&editor_state.store).dir.display().to_string();
            let mut lines = vec![format!("Offen: {current}")];
            for item in editor::recent_list(app).as_array().into_iter().flatten() {
                lines.push(format!("{} | {}", item["name"].as_str().unwrap_or(""), item["dir"].as_str().unwrap_or("")));
            }
            text(lines.join("\n"))
        }
        "open_project" => {
            let wanted = string("project")?;
            let found = editor::recent_list(app)
                .as_array()
                .into_iter()
                .flatten()
                .find(|item| item["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(wanted)))
                .and_then(|item| item["dir"].as_str().map(String::from));
            editor::open_project(app, Path::new(found.as_deref().unwrap_or(wanted)))?;
            let name = lock(&editor_state.store).project.timeline.name.clone();
            let dir = lock(&editor_state.store).dir.display().to_string();
            did(format!("Projekt {name} geöffnet. Ordner: {dir}. Arbeitest du im Chat, wechsle dein Arbeitsverzeichnis dorthin (dort liegen CLAUDE.md und die Skills)."))
        }
        "new_project" => {
            let files: Vec<String> = args["files"].as_array().map(|l| l.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
            let mode = if args["copy"].as_bool().unwrap_or(false) { ImportMode::Copy } else { ImportMode::Keep };
            editor::new_project(app, args["name"].as_str().unwrap_or(""), args["brief"].as_str().unwrap_or(""), &files, mode)?;
            let (name, dir) = {
                let store = lock(&editor_state.store);
                (store.project.timeline.name.clone(), store.dir.display().to_string())
            };
            did(format!("Neues Projekt {name} angelegt. Ordner: {dir} (mit medien, exports, grafiken, CLAUDE.md und Skills{}). Arbeitest du im Chat und steht der Name noch nicht fest, erst nach rename_project das Arbeitsverzeichnis dorthin wechseln (Windows kann einen Ordner nicht umbenennen, in dem ein Programm arbeitet). Danach Skill planung (read_guide name planung).", if args["brief"].as_str().is_some_and(|b| !b.trim().is_empty()) { ", AUFTRAG.md" } else { "" }))
        }
        "read_guide" => text(guide(app, args["name"].as_str())?),
        "blank_project" => {
            start();
            editor::blank_project(app)?;
            did("Leeres Startprojekt offen (namenlos, nicht unter Videos\\VVPS gespeichert). Für das echte Video new_project, zum Weiterarbeiten open_project.".into())
        }
        "rename_project" => {
            // In the window Claude runs in the project folder: renaming it would end this very Claude.
            if lock(&editor_state.terminal).is_some() {
                return Err("Im VVPS-Fenster läuft Claude im Projektordner und würde beim Umbenennen beendet. Den Menschen bitten, oben auf den Projektnamen zu klicken und ihn dort zu ändern.".into());
            }
            start();
            editor::rename(app, string("name")?)?;
            let (name, dir) = {
                let store = lock(&editor_state.store);
                (store.project.timeline.name.clone(), store.dir.display().to_string())
            };
            did(format!("Projekt heißt jetzt {name}. Ordner: {dir}"))
        }
        other => Err(format!("unbekanntes Werkzeug {other}")),
    }
}
