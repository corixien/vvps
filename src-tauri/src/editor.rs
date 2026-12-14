//! The running editor: one open project, shared by the window and Claude.

use std::collections::HashMap;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::{Command, TRANSITIONS};
use crate::mcp::Content;
use crate::model::{Media, MediaKind, Project};
use crate::store::Store;
use crate::{audio, describe, graphics, media, project, pty};

#[derive(Default)]
pub struct Ui {
    pub playhead: f64,
    pub selected: Option<String>,
}

#[derive(Clone, Default, Serialize)]
pub struct Export {
    /// "", "rendering", "mixing", "done" or "error"
    pub state: String,
    pub progress: f64,
    pub path: String,
    pub message: String,
}

impl Export {
    fn busy(&self) -> bool {
        self.state == "rendering" || self.state == "mixing"
    }
}

type FrameReply = mpsc::Sender<Result<Vec<u8>, String>>;

pub struct Editor {
    pub store: Mutex<Store>,
    pub ui: Mutex<Ui>,
    frames: Mutex<HashMap<u64, FrameReply>>,
    next_request: AtomicU64,
    export: Mutex<Export>,
    /// The project as it was when the export started.
    exporting: Mutex<Option<Project>>,
    pub terminal: Mutex<Option<pty::Pty>>,
    /// Videos are converted one after another, the laptop has four cores.
    converting: Mutex<()>,
    pub port: u16,
    pub token: String,
}

/// A panic in one request must not take the whole editor down.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn editor(app: &AppHandle) -> tauri::State<'_, Editor> {
    app.state::<Editor>()
}

impl Editor {
    pub fn new(store: Store, port: u16, token: String) -> Self {
        Editor {
            store: Mutex::new(store),
            ui: Mutex::default(),
            frames: Mutex::default(),
            next_request: AtomicU64::new(1),
            export: Mutex::default(),
            exporting: Mutex::default(),
            terminal: Mutex::default(),
            converting: Mutex::default(),
            port,
            token,
        }
    }
}

pub fn snapshot(app: &AppHandle) -> Value {
    let editor = editor(app);
    let store = lock(&editor.store);
    json!({
        "dir": store.dir.display().to_string(),
        "project": store.project,
        "canUndo": store.can_undo(),
        "canRedo": store.can_redo(),
    })
}

/// Tells the window that the project changed.
pub fn publish(app: &AppHandle) {
    let _ = app.emit("state", snapshot(app));
}

fn allow_files(app: &AppHandle, media: &Media) {
    let scope = app.asset_protocol_scope();
    for file in [Some(&media.path), media.preview.as_ref(), media.full.as_ref()].into_iter().flatten() {
        let _ = scope.allow_file(file);
    }
}

fn remember(app: &AppHandle, dir: &Path) {
    if let Ok(config) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&config);
        let _ = std::fs::write(config.join("last.txt"), dir.display().to_string());
    }
}

pub fn projects_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().video_dir().map_err(|e| e.to_string())?.join("VVPS"))
}

/// Makes the files of the open project usable: access, skills, unfinished proxies.
pub fn activate(app: &AppHandle) -> Result<(), String> {
    let editor = editor(app);
    let (dir, media) = {
        let store = lock(&editor.store);
        (store.dir.clone(), store.project.media.clone())
    };
    project::prepare(&dir, editor.port, &editor.token)?;
    graphics::install(&dir)?;
    {
        let mut store = lock(&editor.store);
        if graphics::scan(&mut store.project, &dir) {
            store.save()?;
        }
    }
    remember(app, &dir);
    for item in media.into_iter().filter(|m| m.kind != MediaKind::Graphic) {
        allow_files(app, &item);
        let missing = |p: &Option<String>| p.as_ref().is_none_or(|p| !Path::new(p).is_file());
        if item.error.is_none() && (missing(&item.preview) || missing(&item.full)) {
            process(app.clone(), dir.clone(), item);
        }
    }
    Ok(())
}

pub fn open_project(app: &AppHandle, dir: &Path) -> Result<(), String> {
    let next = Store::open(dir)?;
    let editor = editor(app);
    if lock(&editor.export).busy() {
        return Err("Erst den laufenden Export abwarten".into());
    }
    *lock(&editor.terminal) = None;
    *lock(&editor.store) = next;
    *lock(&editor.ui) = Ui::default();
    activate(app)?;
    publish(app);
    Ok(())
}

fn process(app: AppHandle, dir: PathBuf, item: Media) {
    std::thread::spawn(move || {
        let editor = editor(&app);
        let result = {
            let _turn = lock(&editor.converting);
            media::prepare(&item, &dir)
        };
        {
            let mut store = lock(&editor.store);
            if store.dir != dir {
                return;
            }
            let Some(entry) = store.project.media.iter_mut().find(|m| m.id == item.id) else { return };
            match result {
                Ok((preview, full)) => {
                    entry.preview = Some(preview);
                    entry.full = Some(full);
                }
                Err(error) => entry.error = Some(error),
            }
            allow_files(&app, entry);
            let _ = store.save();
        }
        publish(&app);
    });
}

/// Adds files to the project and returns one line per file.
pub fn import(app: &AppHandle, paths: &[String]) -> Result<Vec<String>, String> {
    let editor = editor(app);
    let mut said = Vec::new();
    let mut added = 0;
    for path in paths {
        if let Some(known) = lock(&editor.store).project.media.iter().find(|m| &m.path == path) {
            said.push(format!("{}: schon im Projekt als {}", known.name, known.id));
            added += 1;
            continue;
        }
        match media::inspect(Path::new(path), String::new()) {
            Ok(mut item) => {
                let dir = {
                    let mut store = lock(&editor.store);
                    item.id = store.project.fresh_id("v");
                    store.project.media.push(item.clone());
                    store.save()?;
                    store.dir.clone()
                };
                allow_files(app, &item);
                said.push(format!("{}: {} ({:.1}s)", item.name, item.id, item.duration));
                added += 1;
                process(app.clone(), dir, item);
            }
            Err(error) => said.push(format!("{path}: {error}")),
        }
    }
    publish(app);
    if added == 0 {
        return Err(said.join("\n"));
    }
    Ok(said)
}

pub fn parse_commands(values: Vec<Value>) -> Result<Vec<Command>, String> {
    values
        .into_iter()
        .enumerate()
        .map(|(i, v)| serde_json::from_value(v).map_err(|e| format!("Befehl {}: {e}", i + 1)))
        .collect()
}

pub fn run(app: &AppHandle, values: Vec<Value>) -> Result<Vec<String>, String> {
    let commands = parse_commands(values)?;
    let said = lock(&editor(app).store).run(commands)?;
    publish(app);
    Ok(said)
}

/// Undoes (or redoes) up to `steps` changes and returns how many it did.
pub fn history(app: &AppHandle, redo: bool, steps: u32) -> Result<u32, String> {
    let mut done = 0;
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        while done < steps && if redo { store.redo()? } else { store.undo()? } {
            done += 1;
        }
    }
    publish(app);
    Ok(done)
}

/// Asks the window for something only it can do (rendering) and waits.
fn ask_window(app: &AppHandle, event: &str, mut payload: Value) -> Result<Vec<u8>, String> {
    let editor = editor(app);
    let id = editor.next_request.fetch_add(1, Ordering::Relaxed);
    let (send, receive) = mpsc::channel();
    lock(&editor.frames).insert(id, send);
    payload["id"] = json!(id);
    app.emit(event, payload).map_err(|e| e.to_string())?;
    let result = receive.recv_timeout(Duration::from_secs(45));
    lock(&editor.frames).remove(&id);
    result.map_err(|_| "das Editorfenster hat nicht geantwortet".to_string())?
}

fn frame(app: &AppHandle, time: f64) -> Result<Vec<u8>, String> {
    ask_window(app, "frame-request", json!({ "time": time }))
}

pub fn graphic_source(app: &AppHandle, id: &str) -> Result<String, String> {
    let editor = editor(app);
    let dir = lock(&editor.store).dir.clone();
    let name = id.strip_prefix("g:").ok_or("keine Grafik")?;
    std::fs::read_to_string(graphics::file(&dir, name)?).map_err(|e| format!("Grafik {name}: {e}"))
}

fn list_graphics(app: &AppHandle) -> Vec<String> {
    let media: Vec<Media> = lock(&editor(app).store).project.media.clone();
    media
        .iter()
        .filter(|m| m.kind == MediaKind::Graphic)
        .map(|m| {
            let info = ask_window(app, "graphic-info", json!({ "media": m.id }))
                .map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
            format!("{} {}", m.id, info.unwrap_or_else(|e| format!("FEHLER: {e}")))
        })
        .collect()
}

/// Makes the window load the graphic again.
fn reload_graphic(app: &AppHandle) -> Result<(), String> {
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        let dir = store.dir.clone();
        if graphics::scan(&mut store.project, &dir) {
            store.save()?;
        }
    }
    publish(app);
    Ok(())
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
    reload_graphic(app)?;
    match ask_window(app, "graphic-check", json!({ "media": id })) {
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
            reload_graphic(app)?;
            Err(format!("Nicht gespeichert: {error}"))
        }
    }
}

pub fn answer_frame(app: &AppHandle, id: u64, result: Result<Vec<u8>, String>) {
    if let Some(reply) = lock(&editor(app).frames).remove(&id) {
        let _ = reply.send(result);
    }
}

pub fn export_status(app: &AppHandle) -> Export {
    lock(&editor(app).export).clone()
}

fn set_export(app: &AppHandle, change: impl FnOnce(&mut Export)) {
    let status = {
        let editor = editor(app);
        let mut export = lock(&editor.export);
        change(&mut export);
        export.clone()
    };
    let _ = app.emit("export", status);
}

fn render_file(dir: &Path) -> PathBuf {
    dir.join(".vvps").join("render.mp4")
}

/// Letters, digits, spaces, `-` and `_` only, so the name cannot leave the folder.
fn file_name(wanted: &str) -> String {
    let cleaned: String = wanted
        .trim_end_matches(".mp4")
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_') { c } else { '-' })
        .collect();
    let cleaned = cleaned.trim_matches([' ', '-']);
    if cleaned.is_empty() { "video".into() } else { cleaned.chars().take(80).collect() }
}

/// Starts rendering; the window sends the picture, then ffmpeg adds the sound.
pub fn export(app: &AppHandle, name: Option<String>) -> Result<String, String> {
    let editor = editor(app);
    let (dir, project) = {
        let store = lock(&editor.store);
        (store.dir.clone(), store.project.clone())
    };
    if project.length() == 0 {
        return Err("die Timeline ist leer".into());
    }
    if project.media.iter().any(|m| m.full.is_none() && m.error.is_none()) {
        return Err("Medien werden noch vorbereitet, gleich noch einmal versuchen".into());
    }
    if lock(&editor.export).busy() {
        return Err("es läuft schon ein Export".into());
    }
    let folder = dir.join("exports");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let base = file_name(name.as_deref().unwrap_or(&project.timeline.name));
    let mut out = folder.join(format!("{base}.mp4"));
    let mut n = 2;
    while out.exists() {
        out = folder.join(format!("{base}-{n}.mp4"));
        n += 1;
    }
    let _ = std::fs::remove_file(render_file(&dir));
    *lock(&editor.exporting) = Some(project);
    let path = out.display().to_string();
    set_export(app, |e| {
        *e = Export { state: "rendering".into(), path: path.clone(), ..Export::default() };
    });
    app.emit("export-request", ()).map_err(|e| e.to_string())?;
    Ok(path)
}

pub fn export_chunk(app: &AppHandle, position: u64, bytes: &[u8]) -> Result<(), String> {
    let dir = lock(&editor(app).store).dir.clone();
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(render_file(&dir))
        .map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(position)).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())
}

pub fn export_progress(app: &AppHandle, progress: f64) {
    set_export(app, |e| e.progress = progress);
}

pub fn export_finish(app: &AppHandle, error: Option<String>) {
    let editor = editor(app);
    if export_status(app).state != "rendering" {
        return;
    }
    let fail = |e: &mut Export, message: String| {
        e.state = "error".into();
        e.message = message;
    };
    if let Some(message) = error {
        set_export(app, |e| fail(e, message));
        return;
    }
    let Some(project) = lock(&editor.exporting).take() else { return };
    let dir = lock(&editor.store).dir.clone();
    set_export(app, |e| e.state = "mixing".into());
    let app = app.clone();
    std::thread::spawn(move || {
        let picture = render_file(&dir);
        let out = PathBuf::from(export_status(&app).path);
        let result = audio::mux(&project, &picture, &out);
        let _ = std::fs::remove_file(picture);
        set_export(&app, |e| match result {
            Ok(()) => {
                e.state = "done".into();
                e.progress = 1.0;
            }
            Err(message) => fail(e, message),
        });
    });
}

/// The tools Claude calls through MCP.
pub fn tool(app: &AppHandle, name: &str, args: Value) -> Result<Vec<Content>, String> {
    let text = |t: String| Ok(vec![Content::Text(t)]);
    let times = || -> Result<Vec<f64>, String> {
        let list: Vec<f64> = serde_json::from_value(args["times"].clone())
            .map_err(|_| "times: Liste von Sekunden".to_string())?;
        if list.is_empty() || list.len() > 8 {
            return Err("times: 1 bis 8 Zeitpunkte".into());
        }
        Ok(list)
    };
    let steps = || args["steps"].as_u64().unwrap_or(1).clamp(1, 200) as u32;
    let editor = editor(app);
    match name {
        "get_project" => {
            let mut state = describe::describe(&lock(&editor.store).project);
            let ui = lock(&editor.ui);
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
            let _ = app.emit("claude-start", ());
            let said = run(app, commands)?;
            let _ = app.emit("claude-did", &said);
            text(said.join("\n"))
        }
        "import_media" => {
            let paths: Vec<String> =
                serde_json::from_value(args["paths"].clone()).map_err(|e| format!("paths: {e}"))?;
            text(import(app, &paths)?.join("\n"))
        }
        "view_media" => {
            let id = args["media"].as_str().unwrap_or_default();
            let item = lock(&editor.store)
                .project
                .media
                .iter()
                .find(|m| m.id == id)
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
                content.push(Content::Jpeg(frame(app, time)?));
            }
            Ok(content)
        }
        "list_graphics" => text(list_graphics(app).join("\n")),
        "save_graphic" => save_graphic(
            app,
            args["name"].as_str().unwrap_or_default(),
            args["code"].as_str().ok_or("code: JavaScript der Grafik")?,
        ),
        "seek" => {
            let time = args["time"].as_f64().ok_or("time: Sekunden")?.max(0.0);
            app.emit("seek", time).map_err(|e| e.to_string())?;
            text(format!("Abspielposition bei {time:.2}s"))
        }
        "list_transitions" => text(
            TRANSITIONS
                .iter()
                .map(|t| format!("{} – {} ({}, {}s)", t.id, t.name, t.group, t.duration))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        "undo" => {
            let _ = app.emit("claude-start", ());
            text(format!("{} Schritt(e) zurückgenommen", history(app, false, steps())?))
        }
        "redo" => {
            let _ = app.emit("claude-start", ());
            text(format!("{} Schritt(e) wiederhergestellt", history(app, true, steps())?))
        }
        "export" => {
            let path = export(app, args["name"].as_str().map(str::to_string))?;
            text(format!("Export gestartet: {path}"))
        }
        "export_status" => {
            let status = export_status(app);
            text(serde_json::to_string(&status).map_err(|e| e.to_string())?)
        }
        other => Err(format!("unbekanntes Werkzeug {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::file_name;

    #[test]
    fn export_names_stay_in_the_folder() {
        assert_eq!(file_name("Mein Film.mp4"), "Mein Film");
        assert_eq!(file_name("..\\..\\x"), "x");
        assert_eq!(file_name("///"), "video");
        assert_eq!(file_name("Übung 1"), "Übung 1");
    }
}
