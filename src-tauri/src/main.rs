#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod anim;
mod api;
mod audio;
mod beats;
mod bridge;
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
mod sync;
mod track;
mod tools;
mod web;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, RunEvent};

/// The project that was asked for, by the environment or on the command line: a `.vvps` file or a folder.
fn asked_project() -> Option<PathBuf> {
    std::env::var_os("VVPS_PROJECT").map(PathBuf::from).or_else(|| {
        std::env::args_os()
            .skip(1)
            .map(PathBuf::from)
            .find(|p| p.extension().is_some_and(|e| e == store::EXTENSION) || p.is_dir())
    })
}

/// `VVPS_PROJECT` wins, then a file given on the command line, then the project
/// used last, then a first empty one. The flag says that there was none yet.
fn start_project(app: &AppHandle) -> Result<(store::Store, bool), String> {
    let asked = asked_project();
    // In the chat (see the skill vvps) the page starts empty; the project comes with new_project or open_project.
    if asked.is_none() && headless() {
        return Ok((editor::fresh_blank()?, false));
    }
    let last = editor::recent(app).first().map(|r| PathBuf::from(&r.dir)).or_else(|| {
        // Before the list of recent projects there was only the last one.
        let file = app.path().app_config_dir().ok()?.join("last.txt");
        Some(PathBuf::from(std::fs::read_to_string(file).ok()?)).filter(|p| p.is_dir())
    });
    let first = asked.is_none() && last.is_none();
    if let Some(path) = asked.or(last) {
        match store::Store::open_claimed(&path) {
            Ok(store) => return Ok((store, false)),
            // Another editor has it: a second one on the same project would overwrite its work.
            Err(error) if error.contains("schon in einem anderen") => return Err(error),
            Err(error) => {
                eprintln!("{}: {error}", path.display());
                // Without a window nobody is there to see a surprise project: start empty, the chat opens what it needs.
                if headless() {
                    return Ok((editor::fresh_blank()?, false));
                }
            }
        }
    }
    Ok((store::Store::open_claimed(&editor::projects_root(app)?.join("Mein erstes Projekt"))?, first))
}

fn headless() -> bool {
    std::env::var_os("VVPS_HEADLESS").is_some() || std::env::args_os().any(|a| a == "--headless")
}

fn home_folder() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?).join(".vvps"))
}

/// The address for pages in browsers keeps its token and port from start to start, so that
/// Claude (MCP) and a page can find it again. Returns token and wanted port.
fn web_settings() -> Result<(String, u16), String> {
    let wanted = std::env::var("VVPS_WEB_PORT").ok().and_then(|p| p.parse::<u16>().ok());
    let file = home_folder().map(|h| h.join("web.json"));
    let saved: Option<serde_json::Value> = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok());
    let token = match saved.as_ref().and_then(|v| v["token"].as_str()).filter(|t| t.len() >= 32) {
        Some(token) => token.to_string(),
        None => {
            let token = token()?;
            if let Some(file) = &file {
                if let Some(folder) = file.parent() {
                    let _ = std::fs::create_dir_all(folder);
                }
                let _ = std::fs::write(file, serde_json::json!({ "token": token, "port": 47800 }).to_string());
            }
            token
        }
    };
    let port = wanted.or_else(|| saved.as_ref().and_then(|v| v["port"].as_u64()).map(|p| p as u16)).unwrap_or(47800);
    Ok((token, port))
}

/// Tells Claude and the skill where the running editor can be reached. Only the editor that got
/// the usual port writes it, so that test instances do not take its place.
fn announce(port: u16, token: &str, headless: bool) {
    let Some(file) = home_folder().map(|h| h.join("server.json")) else { return };
    let exe = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
    let info = serde_json::json!({
        "pid": std::process::id(),
        "port": port,
        "token": token,
        "url": format!("http://127.0.0.1:{port}/#t={token}"),
        "mcp": format!("http://127.0.0.1:{port}/mcp"),
        "exe": exe,
        "headless": headless,
    });
    let _ = std::fs::write(file, info.to_string());
}

fn forget_announcement() {
    let Some(file) = home_folder().map(|h| h.join("server.json")) else { return };
    let mine = std::fs::read_to_string(&file)
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .is_some_and(|v| v["pid"].as_u64() == Some(std::process::id() as u64));
    if mine {
        let _ = std::fs::remove_file(file);
    }
}

fn say_and_quit(app: &AppHandle, message: &str, headless: bool) -> ! {
    eprintln!("{message}");
    if !headless {
        use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
        app.dialog().message(message).kind(MessageDialogKind::Error).title("VVPS").blocking_show();
    }
    std::process::exit(1)
}

fn token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn main() {
    // As the MCP server that Claude starts itself: no window, no editor of its own (see bridge.rs).
    if std::env::args_os().any(|a| a == "--mcp") {
        bridge::run();
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let without_window = headless();
            let (store, first) = match start_project(&handle) {
                Ok(started) => started,
                Err(error) => say_and_quit(&handle, &error, without_window),
            };
            let token = token()?;
            let caller = handle.clone();
            let handler: mcp::Handler = Arc::new(move |name, args| tools::call(&caller, name, args));
            // For the Claude that runs in the window: its own address, new at every start.
            let port = mcp::serve(token.clone(), handler.clone())?;
            app.manage(editor::Editor::new(store, port, token, without_window));
            // For pages in browsers and for a Claude outside: the same address every time.
            let (web_token, web_port) = web_settings()?;
            let served = web::serve(handle.clone(), web_token.clone(), web_port, handler)?;
            let _ = editor::editor(&handle).web.set((served, web_token.clone()));
            // A port forced with VVPS_WEB_PORT is a test instance: it must not take the place of the real one.
            if served == web_port && web_port != 0 && std::env::var_os("VVPS_WEB_PORT").is_none() {
                announce(served, &web_token, without_window);
            }
            editor::watch_export(handle.clone());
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
            // Without a window the editor is a page in a browser (see the skill vvps).
            if !without_window {
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                    .title("Visual Video Production Suite")
                    .inner_size(1280.0, 820.0)
                    .min_inner_size(900.0, 600.0)
                    .build()?;
            }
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
            api::measure_loudness,
            api::sync_audio,
            api::track_motion,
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
            // Without a window of its own the editor goes on when the drawing window is closed.
            if let RunEvent::ExitRequested { api, code, .. } = &event {
                if code.is_none() && editor::editor(app).headless {
                    api.prevent_exit();
                }
            }
            if let RunEvent::Exit = event {
                // Ends the Claude process together with the window.
                *editor::lock(&editor::editor(app).terminal) = None;
                editor::follow_session(app);
                forget_announcement();
            }
        });
}
