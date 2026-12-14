#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod audio;
mod commands;
mod describe;
mod editor;
mod graphics;
mod mcp;
mod media;
mod model;
mod project;
mod pty;
mod store;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, RunEvent};

/// `VVPS_PROJECT` wins, then the project used last, then a first empty one.
fn start_project(app: &AppHandle) -> Result<store::Store, String> {
    let wanted = std::env::var("VVPS_PROJECT").ok().map(PathBuf::from).or_else(|| {
        let config = app.path().app_config_dir().ok()?;
        let last = PathBuf::from(std::fs::read_to_string(config.join("last.txt")).ok()?);
        last.is_dir().then_some(last)
    });
    if let Some(dir) = wanted {
        match store::Store::open(&dir) {
            Ok(store) => return Ok(store),
            Err(error) => eprintln!("{}: {error}", dir.display()),
        }
    }
    store::Store::open(&editor::projects_root(app)?.join("Mein erstes Projekt"))
}

fn token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let store = start_project(&handle)?;
            let token = token()?;
            let tools = handle.clone();
            let port = mcp::serve(
                token.clone(),
                Arc::new(move |name, args| editor::tool(&tools, name, args)),
            )?;
            app.manage(editor::Editor::new(store, port, token));
            editor::activate(&handle)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api::init,
            api::run,
            api::undo,
            api::redo,
            api::import,
            api::open_project,
            api::new_project,
            api::set_ui,
            api::answer_frame,
            api::graphic_source,
            api::export,
            api::export_chunk,
            api::export_progress,
            api::export_finish,
            api::pty_start,
            api::pty_write,
            api::pty_resize,
        ])
        .build(tauri::generate_context!())
        .expect("VVPS konnte nicht gestartet werden")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                // Ends the Claude process together with the window.
                *editor::lock(&editor::editor(app).terminal) = None;
            }
        });
}
