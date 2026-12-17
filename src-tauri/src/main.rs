#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod anim;
mod api;
mod audio;
mod beats;
mod captions;
mod commands;
mod describe;
mod editor;
mod effects;
mod export;
mod graphics;
mod library;
mod mcp;
mod media;
mod model;
mod project;
mod pty;
mod session;
mod speech;
mod store;
mod tools;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, RunEvent};

/// `VVPS_PROJECT` wins, then a file given on the command line, then the project
/// used last, then a first empty one. The flag says that there was none yet.
fn start_project(app: &AppHandle) -> Result<(store::Store, bool), String> {
    let asked = std::env::var_os("VVPS_PROJECT").map(PathBuf::from).or_else(|| {
        std::env::args_os().nth(1).map(PathBuf::from).filter(|p| p.extension().is_some_and(|e| e == store::EXTENSION))
    });
    let last = editor::recent(app).first().map(|r| PathBuf::from(&r.dir)).or_else(|| {
        // Before the list of recent projects there was only the last one.
        let file = app.path().app_config_dir().ok()?.join("last.txt");
        Some(PathBuf::from(std::fs::read_to_string(file).ok()?)).filter(|p| p.is_dir())
    });
    let first = asked.is_none() && last.is_none();
    if let Some(path) = asked.or(last) {
        match store::Store::open(&path) {
            Ok(store) => return Ok((store, false)),
            Err(error) => eprintln!("{}: {error}", path.display()),
        }
    }
    Ok((store::Store::open(&editor::projects_root(app)?.join("Mein erstes Projekt"))?, first))
}

fn token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let (store, first) = start_project(&handle)?;
            let token = token()?;
            let caller = handle.clone();
            let port = mcp::serve(
                token.clone(),
                Arc::new(move |name, args| tools::call(&caller, name, args)),
            )?;
            app.manage(editor::Editor::new(store, port, token));
            editor::editor(&handle).first_run.store(first, std::sync::atomic::Ordering::SeqCst);
            editor::activate(&handle)?;
            // Keeps the Claude conversation tied to the project while it runs.
            let watcher = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(5));
                if editor::lock(&editor::editor(&watcher).terminal).is_some() {
                    editor::follow_session(&watcher);
                }
            });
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
            api::rename_project,
            api::recent_projects,
            api::forget_project,
            api::delete_graphic,
            api::reveal,
            api::set_ui,
            api::answer_frame,
            api::graphic_source,
            api::save_thumbnail,
            api::export,
            api::export_chunk,
            api::export_progress,
            api::export_finish,
            api::export_cancel,
            api::speech_status,
            api::speech_install,
            api::transcribe,
            api::find_pauses,
            api::duck,
            api::cancel_transcribe,
            api::detect_beats,
            api::library_status,
            api::library_search,
            api::library_rate,
            api::library_online,
            api::library_fetch,
            api::library_install,
            api::library_use,
            api::library_open,
            api::credits,
            api::freeze_frame,
            api::reverse_clip,
            api::relink_media,
            api::remove_media,
            api::import_lut,
            api::read_lut,
            api::pty_start,
            api::save_picture,
            api::pty_write,
            api::pty_resize,
        ])
        .build(tauri::generate_context!())
        .expect("VVPS konnte nicht gestartet werden")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                // Ends the Claude process together with the window.
                *editor::lock(&editor::editor(app).terminal) = None;
                editor::follow_session(app);
            }
        });
}
