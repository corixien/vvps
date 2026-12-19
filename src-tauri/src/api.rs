//! What the window can call.

use serde_json::{json, Value};
use tauri::{ipc::InvokeBody, ipc::Request, AppHandle};

use crate::editor::{self, editor, lock};
use crate::export::Options;
use crate::media::ImportMode;
use crate::speech;

#[tauri::command]
pub fn init(app: AppHandle) -> Value {
    init_for(&app, "window", false)
}

/// What a window or page needs when it has loaded. `client` is "window" for the Tauri window,
/// else the page's own id.
pub fn init_for(app: &AppHandle, client: &str, page: bool) -> Value {
    let editor = editor(app);
    if page {
        editor.hub.touch(client, true);
    } else {
        editor.window_ready.store(true, std::sync::atomic::Ordering::SeqCst);
    }
    // The one that drew the export was (re)loaded, so what is unfinished will never arrive.
    if lock(&editor.export_renderer).as_deref() == Some(client) {
        editor::export_finish(app, Some("abgebrochen".into()));
    }
    let first = editor.first_run.swap(false, std::sync::atomic::Ordering::SeqCst);
    json!({
        "state": editor::snapshot(app),
        "export": editor::export_status(app),
        "job": editor::job(app),
        "start": first,
        "seq": editor.hub.seq(),
        "epoch": crate::web::epoch(),
    })
}

#[tauri::command]
pub fn run(app: AppHandle, commands: Vec<Value>) -> Result<Vec<String>, String> {
    editor::run(&app, commands)
}

#[tauri::command]
pub fn undo(app: AppHandle, steps: Option<u32>) -> Result<u32, String> {
    editor::history(&app, false, steps.unwrap_or(1).clamp(1, 500))
}

#[tauri::command]
pub fn redo(app: AppHandle, steps: Option<u32>) -> Result<u32, String> {
    editor::history(&app, true, steps.unwrap_or(1).clamp(1, 500))
}

#[tauri::command]
pub async fn import(app: AppHandle, paths: Vec<String>, mode: ImportMode) -> Result<Vec<String>, String> {
    editor::import(&app, &paths, mode)
}

#[tauri::command]
pub async fn open_project(app: AppHandle, dir: String) -> Result<(), String> {
    editor::open_project(&app, std::path::Path::new(&dir))
}

#[tauri::command]
pub async fn new_project(app: AppHandle, name: String, brief: String, files: Vec<String>, mode: ImportMode) -> Result<(), String> {
    editor::new_project(&app, &name, &brief, &files, mode)
}

#[tauri::command]
pub async fn rename_project(app: AppHandle, name: String) -> Result<(), String> {
    editor::rename(&app, &name)
}

/// Deletes a graphic of the project that is not one of the built-in ones and is not in use.
#[tauri::command]
pub fn delete_graphic(app: AppHandle, name: String) -> Result<(), String> {
    use crate::graphics;
    if graphics::is_template(&name) {
        return Err("Die mitgelieferten Grafiken bleiben.".into());
    }
    {
        let editor = editor(&app);
        let mut store = lock(&editor.store);
        let id = graphics::id(&name);
        let used = store.project.timeline.tracks.iter().flat_map(|t| &t.clips).filter(|c| c.media == id).count();
        if used > 0 {
            return Err(format!("Die Grafik wird von {used} Clip(s) benutzt. Lösche erst die Clips."));
        }
        let path = graphics::file(&store.dir, &name)?;
        if path.exists() {
            std::fs::remove_file(path).map_err(|e| e.to_string())?;
        }
        store.project.media.retain(|m| m.id != id);
        store.save()?;
    }
    editor::reload_graphic(&app)
}

#[tauri::command]
pub fn recent_projects(app: AppHandle) -> Value {
    editor::recent_list(&app)
}

#[tauri::command]
pub fn forget_project(app: AppHandle, dir: String) {
    editor::forget_recent(&app, &dir);
}

/// Shows a project folder or an exported file in the Explorer.
#[tauri::command]
pub fn reveal(path: String) -> Result<(), String> {
    let path = std::path::PathBuf::from(path);
    let mut command = std::process::Command::new("explorer.exe");
    if path.is_dir() {
        command.arg(&path);
    } else if path.is_file() {
        command.arg("/select,").arg(&path);
    } else {
        return Err("gibt es nicht mehr".into());
    }
    command.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_ui(app: AppHandle, playhead: f64, selected: Option<String>) {
    let editor = editor(&app);
    let mut ui = lock(&editor.ui);
    ui.playhead = playhead;
    ui.selected = selected;
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Option<&'a str> {
    request.headers().get(name).and_then(|v| v.to_str().ok())
}

fn bytes<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("Binärdaten erwartet".into()),
    }
}

/// The code of a graphic, for the window to run in a worker.
#[tauri::command]
pub fn graphic_source(app: AppHandle, id: String) -> Result<String, String> {
    editor::graphic_source(&app, &id)
}

/// Body: the answer (JPEG or JSON), or an error text when `x-error` is set.
#[tauri::command]
pub fn answer_frame(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let id = header(&request, "x-id").and_then(|v| v.parse().ok()).ok_or("x-id fehlt")?;
    answer_frame_bytes(&app, id, header(&request, "x-error").is_some(), bytes(&request)?);
    Ok(())
}

pub fn answer_frame_bytes(app: &AppHandle, id: u64, failed: bool, data: &[u8]) {
    let result = if failed { Err(String::from_utf8_lossy(data).into_owned()) } else { Ok(data.to_vec()) };
    editor::answer_frame(app, id, result);
}

#[tauri::command]
pub fn save_thumbnail(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    editor::save_thumbnail(&app, bytes(&request)?)
}

#[tauri::command]
pub async fn export(app: AppHandle, options: Options) -> Result<String, String> {
    editor::export(&app, options)
}

#[tauri::command]
pub fn export_chunk(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let position = header(&request, "x-position")
        .and_then(|v| v.parse().ok())
        .ok_or("x-position fehlt")?;
    editor::export_chunk(&app, position, bytes(&request)?)
}

#[tauri::command]
pub fn export_progress(app: AppHandle, progress: f64) -> Result<(), String> {
    editor::export_progress(&app, progress)
}

#[tauri::command]
pub fn export_finish(app: AppHandle, error: Option<String>) {
    editor::export_finish(&app, error);
}

#[tauri::command]
pub fn export_cancel(app: AppHandle) {
    editor::export_cancel(&app);
}

#[tauri::command]
pub fn speech_status() -> Value {
    speech::status()
}

#[tauri::command]
pub fn speech_install(app: AppHandle, items: Vec<String>) -> Result<(), String> {
    editor::speech_install(&app, items)
}

#[tauri::command]
pub async fn transcribe(app: AppHandle, track: Option<String>, model: String, language: String, vocabulary: String) -> Result<(), String> {
    editor::transcribe(&app, track, &model, language, vocabulary)
}

#[tauri::command]
pub async fn find_pauses(app: AppHandle, track: String, min: f64, pad: f64, threshold: Option<f64>) -> Result<Value, String> {
    editor::find_pauses(&app, &track, min, pad, threshold).map(|r| json!(r))
}

#[tauri::command]
pub async fn duck(app: AppHandle, music: String, voice: Vec<String>, level: f64) -> Result<String, String> {
    editor::duck(&app, &music, &voice, level)
}

#[tauri::command]
pub async fn detect_beats(app: AppHandle, media: String) -> Result<Value, String> {
    editor::detect_beats(&app, &media).map(|beats| json!(beats))
}

#[tauri::command]
pub async fn library_status(app: AppHandle) -> Result<Value, String> {
    use tauri::Manager;
    let _ = app.asset_protocol_scope().allow_directory(crate::library::root(), true);
    let _ = crate::library::scan();
    Ok(crate::library::status())
}

#[tauri::command]
pub async fn library_search(query: Value) -> Result<Value, String> {
    let query: crate::library::Query = serde_json::from_value(query).map_err(|e| e.to_string())?;
    Ok(json!(crate::library::search(&query)))
}

#[tauri::command]
pub async fn library_rate(id: String, rating: i32) -> Result<(), String> {
    crate::library::rate(&id, rating)
}

#[tauri::command]
pub async fn library_online(query: String, kind: String, only_cc0: bool) -> Result<Value, String> {
    crate::library::search_online(&query, &kind, only_cc0, 15).map(|r| json!(r))
}

#[tauri::command]
pub async fn library_fetch(id: String, kind: String) -> Result<Value, String> {
    crate::library::fetch_online(&id, &kind, "", false).map(|i| json!(i))
}

#[tauri::command]
pub async fn library_install(app: AppHandle) -> Result<(), String> {
    editor::library_install(&app)
}

#[tauri::command]
pub async fn library_use(app: AppHandle, id: String, at: Option<f64>, track: Option<String>, volume: Option<f64>, duration: Option<f64>, fade_in: Option<f64>, fade_out: Option<f64>) -> Result<String, String> {
    editor::library_use(&app, &id, at, track, volume, duration, fade_in, fade_out)
}

#[tauri::command]
pub fn library_open() -> Result<(), String> {
    crate::library::ensure_folders();
    std::process::Command::new("explorer.exe").arg(crate::library::root()).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn credits(app: AppHandle) -> Vec<String> {
    editor::credits(&app)
}

#[tauri::command]
pub fn cancel_transcribe() {
    crate::speech::cancel();
}

#[tauri::command]
pub async fn measure_loudness(app: AppHandle, from: Option<f64>, to: Option<f64>) -> Result<Value, String> {
    editor::loudness(&app, from, to)
}

#[tauri::command]
pub async fn sync_audio(app: AppHandle, clip: String, to: String, mute_camera: bool) -> Result<String, String> {
    editor::sync_audio(&app, &clip, &to, mute_camera)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn track_motion(
    app: AppHandle,
    clip: String,
    mask: Option<String>,
    area: Option<[f64; 4]>,
    at: Option<f64>,
    scale: Option<bool>,
    follow: Option<Vec<String>>,
    stabilize: Option<f64>,
) -> Result<String, String> {
    editor::track_motion(&app, editor::TrackOrder { clip, mask, area, at, scale: scale.unwrap_or(false), follow: follow.unwrap_or_default(), stabilize })
}

#[tauri::command]
pub async fn freeze_frame(app: AppHandle, clip: String, at: f64, seconds: f64) -> Result<String, String> {
    editor::freeze_frame(&app, &clip, at, seconds)
}

#[tauri::command]
pub async fn reverse_clip(app: AppHandle, clip: String) -> Result<String, String> {
    editor::reverse_clip(&app, &clip)
}

#[tauri::command]
pub async fn relink_media(app: AppHandle, media: String, path: String) -> Result<(), String> {
    editor::relink(&app, &media, &path)
}

#[tauri::command]
pub fn remove_media(app: AppHandle, media: String) -> Result<(), String> {
    editor::remove_media(&app, &media)
}

#[tauri::command]
pub fn import_lut(app: AppHandle, path: String) -> Result<String, String> {
    editor::import_lut(&app, &path)
}

#[tauri::command]
pub fn read_lut(app: AppHandle, name: String) -> Result<String, String> {
    editor::read_lut(&app, &name)
}

#[tauri::command]
pub async fn save_picture(app: AppHandle, data: String, kind: String) -> Result<String, String> {
    editor::save_picture(&app, &data, &kind)
}

#[tauri::command]
pub async fn pty_start(app: AppHandle, session: u32, cols: u16, rows: u16, auto_allow: bool) -> Result<(), String> {
    editor::start_terminal(&app, session, cols, rows, auto_allow)
}

#[tauri::command]
pub fn pty_write(app: AppHandle, data: String) -> Result<(), String> {
    match lock(&editor(&app).terminal).as_mut() {
        Some(terminal) => terminal.write(&data),
        None => Ok(()),
    }
}

#[tauri::command]
pub fn pty_resize(app: AppHandle, cols: u16, rows: u16) -> Result<(), String> {
    match lock(&editor(&app).terminal).as_ref() {
        Some(terminal) => terminal.resize(cols, rows),
        None => Ok(()),
    }
}
