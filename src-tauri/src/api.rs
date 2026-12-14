//! What the window can call.

use serde_json::{json, Value};
use tauri::{ipc::InvokeBody, ipc::Request, AppHandle};

use crate::editor::{self, editor, lock};
use crate::{project, pty};

#[tauri::command]
pub fn init(app: AppHandle) -> Value {
    // The window was (re)loaded, so an unfinished render will never arrive.
    editor::export_finish(&app, Some("abgebrochen".into()));
    json!({ "state": editor::snapshot(&app), "export": editor::export_status(&app) })
}

#[tauri::command]
pub fn run(app: AppHandle, commands: Vec<Value>) -> Result<Vec<String>, String> {
    editor::run(&app, commands)
}

#[tauri::command]
pub fn undo(app: AppHandle) -> Result<u32, String> {
    editor::history(&app, false, 1)
}

#[tauri::command]
pub fn redo(app: AppHandle) -> Result<u32, String> {
    editor::history(&app, true, 1)
}

#[tauri::command]
pub async fn import(app: AppHandle, paths: Vec<String>) -> Result<Vec<String>, String> {
    editor::import(&app, &paths)
}

#[tauri::command]
pub async fn open_project(app: AppHandle, dir: String) -> Result<(), String> {
    editor::open_project(&app, std::path::Path::new(&dir))
}

#[tauri::command]
pub async fn new_project(app: AppHandle, name: String) -> Result<(), String> {
    let name: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
        .collect();
    if name.trim().is_empty() {
        return Err("bitte einen Namen aus Buchstaben oder Zahlen".into());
    }
    let dir = editor::projects_root(&app)?.join(name.trim());
    if dir.exists() {
        return Err("ein Projekt mit diesem Namen gibt es schon".into());
    }
    editor::open_project(&app, &dir)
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
    let data = bytes(&request)?;
    let result = if header(&request, "x-error").is_some() {
        Err(String::from_utf8_lossy(data).into_owned())
    } else {
        Ok(data.to_vec())
    };
    editor::answer_frame(&app, id, result);
    Ok(())
}

#[tauri::command]
pub fn export(app: AppHandle, name: Option<String>) -> Result<String, String> {
    editor::export(&app, name)
}

#[tauri::command]
pub fn export_chunk(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let position = header(&request, "x-position")
        .and_then(|v| v.parse().ok())
        .ok_or("x-position fehlt")?;
    editor::export_chunk(&app, position, bytes(&request)?)
}

#[tauri::command]
pub fn export_progress(app: AppHandle, progress: f64) {
    editor::export_progress(&app, progress);
}

#[tauri::command]
pub fn export_finish(app: AppHandle, error: Option<String>) {
    editor::export_finish(&app, error);
}

#[tauri::command]
pub async fn pty_start(
    app: AppHandle,
    session: u32,
    cols: u16,
    rows: u16,
    auto_allow: bool,
) -> Result<(), String> {
    let editor = editor(&app);
    let dir = lock(&editor.store).dir.clone();
    project::prepare(&dir, editor.port, &editor.token)?;
    *lock(&editor.terminal) = None;
    let terminal = pty::Pty::claude(app.clone(), &dir, session, cols, rows, auto_allow)?;
    *lock(&editor.terminal) = Some(terminal);
    Ok(())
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
