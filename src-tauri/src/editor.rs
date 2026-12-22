//! The running editor: one open project, shared by the window and Claude.

use std::collections::{HashMap, HashSet};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::commands::{apply, Command};
use crate::export::{self, Options, Plan};
use crate::model::{Caption, Media, MediaKind, Project, TrackKind};
use crate::store::{Store, EXTENSION};
use crate::web::{self, Hub};
use crate::{audio, captions, graphics, media, project, pty, session, speech};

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

/// What speech recognition or a download is doing.
#[derive(Clone, Default, Serialize)]
pub struct Job {
    /// "", "running", "done" or "error"
    pub state: String,
    /// "install" or "transcribe"
    pub what: String,
    pub progress: f64,
    pub message: String,
    #[serde(skip)]
    pub started: Option<std::time::Instant>,
}

type FrameReply = mpsc::Sender<Result<Vec<u8>, String>>;

pub struct Editor {
    pub store: Mutex<Store>,
    pub ui: Mutex<Ui>,
    frames: Mutex<HashMap<u64, FrameReply>>,
    next_request: AtomicU64,
    export: Mutex<Export>,
    /// The project and settings as they were when the export started.
    exporting: Mutex<Option<(Project, Plan)>>,
    job: Mutex<Job>,
    pub terminal: Mutex<Option<pty::Pty>>,
    terminal_since: Mutex<Option<SystemTime>>,
    /// Set for a project made from a description: Claude starts on it.
    pub brief: AtomicBool,
    /// Videos are converted one after another, the laptop has four cores.
    converting: Mutex<()>,
    /// Processed sound files that are being written.
    processing: Mutex<HashSet<PathBuf>>,
    /// No project had ever been opened, so the window shows the start page.
    pub first_run: AtomicBool,
    pub port: u16,
    pub token: String,
    /// Pages in browsers get their news from here.
    pub hub: Hub,
    /// The Tauri window has loaded the page.
    pub window_ready: AtomicBool,
    /// Started without a window: the editor is a page in a browser.
    pub headless: bool,
    /// Who draws the picture of the running export: "window" or a page's id.
    pub export_renderer: Mutex<Option<String>>,
    /// The last sign of life of whoever draws it.
    export_activity: Mutex<std::time::Instant>,
    /// Port and token of the address for pages in browsers.
    pub web: std::sync::OnceLock<(u16, String)>,
    /// The last time the hidden drawing window was needed.
    pub render_used: Mutex<std::time::Instant>,
    /// Only one drawing window is made at a time.
    pub render_start: Mutex<()>,
}

/// A panic in one request must not take the whole editor down.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn editor(app: &AppHandle) -> tauri::State<'_, Editor> {
    app.state::<Editor>()
}

impl Editor {
    pub fn new(store: Store, port: u16, token: String, headless: bool) -> Self {
        Editor {
            store: Mutex::new(store),
            ui: Mutex::default(),
            frames: Mutex::default(),
            next_request: AtomicU64::new(1),
            export: Mutex::default(),
            exporting: Mutex::default(),
            job: Mutex::default(),
            terminal: Mutex::default(),
            terminal_since: Mutex::default(),
            brief: AtomicBool::new(false),
            converting: Mutex::default(),
            processing: Mutex::default(),
            first_run: AtomicBool::new(false),
            port,
            token,
            hub: Hub::default(),
            window_ready: AtomicBool::new(false),
            headless,
            export_renderer: Mutex::default(),
            export_activity: Mutex::new(std::time::Instant::now()),
            web: std::sync::OnceLock::new(),
            render_used: Mutex::new(std::time::Instant::now()),
            render_start: Mutex::default(),
        }
    }
}

/// Clips with audio effects and the file holding their processed sound.
fn processed_clips(store: &Store) -> Vec<(String, String, String, PathBuf)> {
    let project = &store.project;
    project
        .timeline
        .tracks
        .iter()
        .flat_map(|t| &t.clips)
        .filter_map(|clip| {
            let chain = audio::effect_chain(clip)?;
            let media = project.media(&clip.media).filter(|m| m.has_audio)?;
            let path = audio::processed_path(&store.dir, &media.path, &chain);
            Some((clip.id.clone(), media.path.clone(), chain, path))
        })
        .collect()
}

pub fn snapshot(app: &AppHandle) -> Value {
    let editor = editor(app);
    let store = lock(&editor.store);
    let processed: HashMap<String, Option<String>> = processed_clips(&store)
        .into_iter()
        .map(|(id, _, _, path)| (id, path.is_file().then(|| path.display().to_string())))
        .collect();
    let missing: Vec<&str> = store
        .project
        .media
        .iter()
        .filter(|m| !matches!(m.kind, MediaKind::Graphic | MediaKind::Adjustment) && !Path::new(&m.path).is_file())
        .map(|m| m.id.as_str())
        .collect();
    let (undo, redo) = store.history();
    json!({
        "history": { "undo": undo, "redo": redo },
        "dir": store.dir.display().to_string(),
        "file": store.file.display().to_string(),
        "project": store.project,
        "canUndo": store.can_undo(),
        "canRedo": store.can_redo(),
        "processed": processed,
        "missing": missing,
    })
}

/// Tells the window that the project changed.
pub fn publish(app: &AppHandle) {
    process_audio(app);
    web::emit(app, "state", snapshot(app));
}

/// Writes the processed sound that is still missing, in the background.
fn process_audio(app: &AppHandle) {
    let editor = editor(app);
    let wanted = processed_clips(&lock(&editor.store));
    for (_, source, chain, path) in wanted {
        if path.is_file() {
            let _ = app.asset_protocol_scope().allow_file(&path);
            continue;
        }
        if !lock(&editor.processing).insert(path.clone()) {
            continue;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            let editor = self::editor(&app);
            if let Some(folder) = path.parent() {
                let _ = std::fs::create_dir_all(folder);
            }
            let result = media::filtered_audio(&source, &chain, &path);
            match result {
                Ok(()) => {
                    lock(&editor.processing).remove(&path);
                    publish(&app);
                }
                // Kept in the set, so a broken filter is not retried forever.
                Err(error) => {
                    web::emit(&app, "problem", format!("Ton-Effekt: {error}"));
                }
            }
        });
    }
}

fn allow_files(app: &AppHandle, media: &Media) {
    let scope = app.asset_protocol_scope();
    let files = [Some(&media.path), media.preview.as_ref(), media.full.as_ref(), media.peaks.as_ref(), media.strip.as_ref()];
    for file in files.into_iter().flatten() {
        let _ = scope.allow_file(file);
    }
}

#[derive(Serialize, serde::Deserialize, Clone)]
pub struct Recent {
    pub dir: String,
    pub name: String,
    /// Seconds since 1970.
    pub opened: u64,
}

fn recent_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("recent.json"))
}

pub fn recent(app: &AppHandle) -> Vec<Recent> {
    let list: Vec<Recent> = recent_file(app)
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    list.into_iter().filter(|r| Path::new(&r.dir).is_dir()).collect()
}

fn write_recent(app: &AppHandle, list: &[Recent]) {
    let Some(file) = recent_file(app) else { return };
    if let Some(folder) = file.parent() {
        let _ = std::fs::create_dir_all(folder);
    }
    let _ = std::fs::write(file, serde_json::to_string(list).unwrap_or_default());
}

/// Where the nameless start projects live. They never show up among the recent projects.
pub fn blank_root() -> PathBuf {
    PathBuf::from(std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default()).join(".vvps").join("leer")
}

pub fn is_blank(dir: &Path) -> bool {
    dir.starts_with(blank_root())
}

/// A fresh empty project "Neues Video" in a place of its own, so the page shows nothing old while
/// the human describes the video. Old start projects that nobody holds any more are cleared away.
pub fn fresh_blank() -> Result<Store, String> {
    let root = blank_root();
    for entry in std::fs::read_dir(&root).into_iter().flatten().flatten() {
        let inner = entry.path().join("Neues Video");
        if !Store::is_claimed(&inner) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
    let stamp = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    Store::open_claimed(&root.join(stamp.to_string()).join("Neues Video"))
}

/// Shows a fresh empty project (see `fresh_blank`); one that is already empty stays.
pub fn blank_project(app: &AppHandle) -> Result<(), String> {
    let editor = editor(app);
    {
        let store = lock(&editor.store);
        let empty = store.project.media.iter().all(|m| matches!(m.kind, MediaKind::Graphic | MediaKind::Adjustment))
            && store.project.timeline.tracks.iter().all(|t| t.clips.is_empty());
        if is_blank(&store.dir) && empty {
            return Ok(());
        }
    }
    busy(&editor)?;
    let next = fresh_blank()?;
    stop_terminal(app);
    *lock(&editor.store) = next;
    *lock(&editor.ui) = Ui::default();
    activate(app)?;
    publish(app);
    Ok(())
}

fn remember(app: &AppHandle, dir: &Path, name: &str) {
    if is_blank(dir) {
        return;
    }
    let dir = dir.display().to_string();
    let opened = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let mut list = recent(app);
    list.retain(|r| r.dir != dir);
    list.insert(0, Recent { dir, name: name.into(), opened });
    list.truncate(30);
    write_recent(app, &list);
}

pub fn forget_recent(app: &AppHandle, dir: &str) {
    let mut list = recent(app);
    list.retain(|r| r.dir != dir);
    write_recent(app, &list);
}

/// The recent projects with a picture, for the start page.
pub fn recent_list(app: &AppHandle) -> Value {
    let list: Vec<Value> = recent(app)
        .into_iter()
        .map(|r| {
            let thumb = Path::new(&r.dir).join(".vvps").join("thumb.jpg");
            let thumb = thumb.is_file().then(|| {
                let _ = app.asset_protocol_scope().allow_file(&thumb);
                thumb.display().to_string()
            });
            json!({ "dir": r.dir, "name": r.name, "opened": r.opened, "thumb": thumb })
        })
        .collect();
    json!(list)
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
        let name = store.project.timeline.name.clone();
        remember(app, &dir, &name);
    }
    for item in media.into_iter().filter(|m| !matches!(m.kind, MediaKind::Graphic | MediaKind::Adjustment)) {
        allow_files(app, &item);
        if item.error.is_none() && Path::new(&item.path).is_file() && incomplete(&item) {
            process(app.clone(), dir.clone(), item);
        }
    }
    process_audio(app);
    Ok(())
}

fn missing(path: &Option<String>) -> bool {
    path.as_ref().is_none_or(|p| !Path::new(p).is_file())
}

/// Waveforms and strips of older versions are made again.
const PEAKS_SUFFIX: &str = ".peaks4";
const STRIP_SUFFIX: &str = "-strip3.jpg";

fn outdated(path: &Option<String>, suffix: &str) -> bool {
    missing(path) || !path.as_ref().is_some_and(|p| p.ends_with(suffix))
}

fn incomplete(item: &Media) -> bool {
    missing(&item.preview)
        || missing(&item.full)
        || (item.has_audio && outdated(&item.peaks, PEAKS_SUFFIX))
        || (item.kind == MediaKind::Video && outdated(&item.strip, STRIP_SUFFIX))
}

fn busy(editor: &Editor) -> Result<(), String> {
    if lock(&editor.export).busy() {
        return Err("Erst den laufenden Export abwarten".into());
    }
    if lock(&editor.job).state == "running" {
        return Err("Erst die Spracherkennung oder den Download abwarten".into());
    }
    Ok(())
}

pub fn open_project(app: &AppHandle, path: &Path) -> Result<(), String> {
    let editor = editor(app);
    {
        let store = lock(&editor.store);
        if path == store.dir || path == store.file {
            return Ok(());
        }
    }
    busy(&editor)?;
    let next = Store::open_claimed(path)?;
    stop_terminal(app);
    *lock(&editor.store) = next;
    *lock(&editor.ui) = Ui::default();
    activate(app)?;
    publish(app);
    Ok(())
}

/// Updates one media entry, unless another project was opened meanwhile.
fn update_media(app: &AppHandle, dir: &Path, id: &str, change: impl FnOnce(&mut Media)) -> bool {
    let editor = editor(app);
    {
        let mut store = lock(&editor.store);
        if store.dir != dir {
            return false;
        }
        let Some(entry) = store.project.media.iter_mut().find(|m| m.id == id) else { return false };
        change(entry);
        allow_files(app, entry);
        let _ = store.save();
    }
    publish(app);
    true
}

/// Proxies first, so the clip can be used; waveform and thumbnails follow.
fn process(app: AppHandle, dir: PathBuf, item: Media) {
    std::thread::spawn(move || {
        let editor = editor(&app);
        let _turn = lock(&editor.converting);
        let preview = if missing(&item.preview) || missing(&item.full) {
            match media::prepare(&item, &dir) {
                Ok((preview, full)) => {
                    let done = preview.clone();
                    if !update_media(&app, &dir, &item.id, |m| {
                        m.preview = Some(preview);
                        m.full = Some(full);
                    }) {
                        return;
                    }
                    done
                }
                Err(error) => {
                    update_media(&app, &dir, &item.id, |m| m.error = Some(error));
                    return;
                }
            }
        } else {
            item.preview.clone().unwrap_or_default()
        };
        let cache = dir.join("proxies");
        if item.has_audio && outdated(&item.peaks, PEAKS_SUFFIX) {
            let file = cache.join(format!("{}{PEAKS_SUFFIX}", item.id));
            if media::peaks(Path::new(&item.path), &file).is_ok() {
                update_media(&app, &dir, &item.id, |m| m.peaks = Some(file.display().to_string()));
            }
        }
        if item.kind == MediaKind::Video && outdated(&item.strip, STRIP_SUFFIX) {
            let file = cache.join(format!("{}{STRIP_SUFFIX}", item.id));
            if media::strip(Path::new(&preview), item.duration, &file).is_ok() {
                update_media(&app, &dir, &item.id, |m| m.strip = Some(file.display().to_string()));
            }
        }
    });
}

/// Adds a file that already lies where it should stay.
fn register(app: &AppHandle, path: &Path) -> Result<Media, String> {
    let editor = editor(app);
    let mut item = media::inspect(path, String::new())?;
    let dir = {
        let mut store = lock(&editor.store);
        item.id = store.project.fresh_id("v");
        store.project.media.push(item.clone());
        store.save()?;
        store.dir.clone()
    };
    allow_files(app, &item);
    process(app.clone(), dir, item.clone());
    Ok(item)
}

/// Adds files to the project and returns one line per file.
pub fn import(app: &AppHandle, paths: &[String], mode: media::ImportMode) -> Result<Vec<String>, String> {
    let editor = editor(app);
    let dir = lock(&editor.store).dir.clone();
    let mut said = Vec::new();
    let mut added = 0;
    for path in paths {
        let known = lock(&editor.store).project.media.iter().find(|m| &m.path == path).cloned();
        // The same file as a copy that is already in the project folder (asking twice must not copy twice).
        let copied = (known.is_none() && mode != media::ImportMode::Keep)
            .then(|| {
                let name = Path::new(path).file_name()?;
                let size = std::fs::metadata(path).ok()?.len();
                lock(&editor.store)
                    .project
                    .media
                    .iter()
                    .find(|m| {
                        let at = dir.join(&m.path);
                        at.starts_with(&dir) && at.file_name() == Some(name) && std::fs::metadata(&at).is_ok_and(|x| x.len() == size)
                    })
                    .cloned()
            })
            .flatten();
        if let Some(copy) = copied {
            said.push(format!("{}: schon im Projekt als {}", copy.name, copy.id));
            added += 1;
            continue;
        }
        if let Some(known) = known {
            added += 1;
            // Looked at first as a reference, copied or moved once the person has decided: the project then points at the copy.
            if mode != media::ImportMode::Keep {
                match media::bring_in(Path::new(path), &dir, mode) {
                    Ok(target) if target != Path::new(path) => {
                        match relink(app, &known.id, &target.display().to_string()) {
                            Ok(()) => said.push(format!("{}: {} liegt jetzt im Projektordner", known.name, known.id)),
                            Err(error) => said.push(format!("{}: {error}", known.name)),
                        }
                        continue;
                    }
                    Err(error) => {
                        said.push(format!("{}: {error}", known.name));
                        continue;
                    }
                    _ => {}
                }
            }
            said.push(format!("{}: schon im Projekt als {}", known.name, known.id));
            continue;
        }
        // Looked at first, so an unreadable file is never copied or moved.
        let result = media::inspect(Path::new(path), String::new())
            .and_then(|_| media::bring_in(Path::new(path), &dir, mode))
            .and_then(|target| register(app, &target));
        match result {
            Ok(item) => {
                said.push(format!("{}: {} ({:.1}s)", item.name, item.id, item.duration));
                added += 1;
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

pub fn relink(app: &AppHandle, id: &str, path: &str) -> Result<(), String> {
    let editor = editor(app);
    let found = media::inspect(Path::new(path), id.into())?;
    let (dir, item) = {
        let mut store = lock(&editor.store);
        let entry = store.project.media.iter_mut().find(|m| m.id == id).ok_or("Medium gibt es nicht")?;
        if entry.kind != found.kind {
            return Err("die neue Datei ist eine andere Art".into());
        }
        *entry = found;
        let item = entry.clone();
        store.save()?;
        (store.dir.clone(), item)
    };
    // Old proxies belong to the old file.
    for suffix in ["-proxy.mp4", "-full.mp4", ".peaks", ".peaks2", ".peaks3", ".peaks4", "-strip.jpg", "-strip2.jpg", "-strip3.jpg", ".m4a.mp4"] {
        let _ = std::fs::remove_file(dir.join("proxies").join(format!("{id}{suffix}")));
    }
    allow_files(app, &item);
    process(app.clone(), dir, item);
    publish(app);
    Ok(())
}

pub fn remove_media(app: &AppHandle, id: &str) -> Result<(), String> {
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        if store.project.timeline.tracks.iter().flat_map(|t| &t.clips).any(|c| c.media == id) {
            return Err("Das Medium liegt noch auf der Timeline".into());
        }
        store.project.media.retain(|m| m.id != id);
        store.save()?;
    }
    publish(app);
    Ok(())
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

fn clean_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.' | '(' | ')'))
        .take(60)
        .collect();
    cleaned.trim_matches([' ', '.']).to_string()
}

/// Ends Claude and keeps what it wrote.
fn stop_terminal(app: &AppHandle) {
    let editor = editor(app);
    let running = lock(&editor.terminal).take();
    if running.is_some() {
        drop(running);
        follow_session(app);
    }
}

/// Renames the project, its file and, if it is named after it, its folder.
pub fn rename(app: &AppHandle, wanted: &str) -> Result<(), String> {
    let editor = editor(app);
    if is_blank(&lock(&editor.store).dir) {
        return Err("Das ist das leere Startprojekt: erst mit new_project ein richtiges Projekt anlegen".into());
    }
    let name = clean_name(wanted);
    if name.is_empty() {
        return Err("bitte einen Namen aus Buchstaben oder Zahlen".into());
    }
    busy(&editor)?;
    // Right after an import the media are still being prepared in this folder: wait for them (up to two minutes).
    let mut waited = 0;
    let _still = loop {
        match editor.converting.try_lock() {
            Ok(guard) => break guard,
            Err(_) if waited < 480 => {
                waited += 1;
                std::thread::sleep(Duration::from_millis(250));
            }
            Err(_) => return Err("Medien werden noch vorbereitet, gleich noch einmal".into()),
        }
    };
    let (dir, file, old) = {
        let store = lock(&editor.store);
        store.save()?;
        (store.dir.clone(), store.file.clone(), store.project.timeline.name.clone())
    };
    if name == old {
        return Ok(());
    }
    let stem = |p: &Path| p.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_string();
    let folder = dir.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
    let rename_folder = folder == old || folder == stem(&file);
    let new_dir = if rename_folder { dir.with_file_name(&name) } else { dir.clone() };
    // Only a change of capitals keeps the same folder on Windows.
    if rename_folder && new_dir.exists() && !folder.eq_ignore_ascii_case(&name) {
        return Err("einen Ordner mit diesem Namen gibt es schon".into());
    }
    let restart = lock(&editor.terminal).is_some();
    stop_terminal(app);
    // The hold on the project would keep Windows from renaming the folder.
    lock(&editor.store).release();
    if rename_folder {
        // Claude and ffmpeg need a moment to let go of the folder.
        let mut tries = 0;
        while let Err(error) = std::fs::rename(&dir, &new_dir) {
            tries += 1;
            if tries > 20 {
                if restart {
                    let _ = tauri::Emitter::emit(app, "restart-terminal", ());
                }
                let _ = lock(&editor.store).reclaim();
                return Err(format!("Der Ordner ist gerade in Benutzung: {error}"));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        session::moved(&dir, &new_dir);
    }
    let old_file = new_dir.join(file.file_name().ok_or("keine Projektdatei")?);
    let new_file = new_dir.join(format!("{name}.{EXTENSION}"));
    std::fs::rename(&old_file, &new_file).map_err(|e| e.to_string())?;
    {
        let mut store = lock(&editor.store);
        store.moved_to(new_dir, new_file, &name)?;
        store.reclaim()?;
    }
    forget_recent(app, &dir.display().to_string());
    activate(app)?;
    // The window starts a new terminal by itself, the project file is another one now.
    publish(app);
    Ok(())
}

/// Creates a project; with a description Claude sets it up.
pub fn new_project(app: &AppHandle, name: &str, brief: &str, files: &[String], mode: media::ImportMode) -> Result<(), String> {
    busy(&editor(app))?;
    let root = projects_root(app)?;
    let mut name = clean_name(name);
    if name.is_empty() {
        // The first words of the description make a usable name.
        name = clean_name(&brief.split_whitespace().take(4).collect::<Vec<_>>().join(" ")).replace('.', "");
    }
    if name.is_empty() {
        name = "Neues Video".into();
    }
    let mut dir = root.join(&name);
    let mut n = 2;
    while dir.exists() {
        dir = root.join(format!("{name} {n}"));
        n += 1;
    }
    // Written before the window hears of the project: it starts Claude right away.
    let brief = brief.trim();
    if !brief.is_empty() {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let text = format!(
            "# Auftrag\n\n{brief}\n\nDie mitgegebenen Dateien stehen als Medien im Projekt ({} Stück, siehe get_project).\n",
            files.len()
        );
        std::fs::write(dir.join("AUFTRAG.md"), text).map_err(|e| e.to_string())?;
        editor(app).brief.store(true, Ordering::SeqCst);
    }
    if let Err(error) = open_project(app, &dir) {
        editor(app).brief.store(false, Ordering::SeqCst);
        return Err(error);
    }
    if !files.is_empty() {
        import(app, files, mode)?;
    }
    Ok(())
}

/// Starts Claude in the project folder, continuing the project's conversation.
pub fn start_terminal(app: &AppHandle, session_tag: u32, cols: u16, rows: u16, auto_allow: bool) -> Result<(), String> {
    let editor = editor(app);
    stop_terminal(app);
    let (dir, known) = {
        let store = lock(&editor.store);
        (store.dir.clone(), store.project.claude_session.clone())
    };
    project::prepare(&dir, editor.port, &editor.token)?;
    let resume = known.as_deref().is_some_and(|id| session::restore(&dir, id));
    let id = match known {
        Some(id) => id,
        None => {
            let id = session::new_id()?;
            let mut store = lock(&editor.store);
            store.project.claude_session = Some(id.clone());
            store.save()?;
            id
        }
    };
    let brief = editor.brief.swap(false, Ordering::SeqCst);
    *lock(&editor.terminal_since) = Some(SystemTime::now());
    let launch = pty::Launch { session: id, resume, auto_allow, brief };
    let terminal = pty::Pty::claude(app.clone(), &dir, session_tag, cols, rows, &launch)?;
    *lock(&editor.terminal) = Some(terminal);
    Ok(())
}

/// Notes which conversation belongs to the project and copies it into the folder.
pub fn follow_session(app: &AppHandle) {
    let editor = editor(app);
    let Some(since) = *lock(&editor.terminal_since) else { return };
    let mut store = lock(&editor.store);
    let dir = store.dir.clone();
    if let Some(newest) = session::newest_since(&dir, since) {
        if store.project.claude_session.as_deref() != Some(&newest) {
            store.project.claude_session = Some(newest);
            let _ = store.save();
        }
    }
    if let Some(id) = &store.project.claude_session {
        session::back_up(&dir, id);
    }
}

fn set_job(app: &AppHandle, change: impl FnOnce(&mut Job)) {
    let status = {
        let editor = editor(app);
        let mut job = lock(&editor.job);
        change(&mut job);
        job.clone()
    };
    web::emit(app, "job", status);
}

pub fn job(app: &AppHandle) -> Job {
    lock(&editor(app).job).clone()
}

/// Runs speech recognition or a download in the background.
fn start_job(app: &AppHandle, what: &str, work: impl FnOnce(&AppHandle) -> Result<String, String> + Send + 'static) -> Result<(), String> {
    {
        let editor = editor(app);
        let mut job = lock(&editor.job);
        if job.state == "running" {
            return Err("es läuft schon eine Spracherkennung oder ein Download".into());
        }
        *job = Job { state: "running".into(), what: what.into(), started: Some(std::time::Instant::now()), ..Job::default() };
    }
    set_job(app, |_| {});
    let app = app.clone();
    std::thread::spawn(move || {
        let result = work(&app);
        set_job(&app, |job| match result {
            Ok(message) => {
                job.state = "done".into();
                job.progress = 1.0;
                job.message = message;
            }
            Err(message) => {
                job.state = "error".into();
                job.message = message;
            }
        });
    });
    Ok(())
}

pub fn speech_install(app: &AppHandle, items: Vec<String>) -> Result<(), String> {
    start_job(app, "install", move |app| {
        let count = items.len() as f64;
        for (i, item) in items.iter().enumerate() {
            speech::install(item, &|p| set_job(app, |j| j.progress = (i as f64 + p) / count))?;
        }
        Ok("Spracherkennung ist bereit".into())
    })
}

/// Sources with sound on one track, or on every audible track.
fn speech_sources(project: &Project, track: Option<&str>) -> Result<Vec<Media>, String> {
    if let Some(id) = track {
        if !project.timeline.tracks.iter().any(|t| t.id == id) {
            return Err(format!("Spur {id} gibt es nicht"));
        }
    }
    let mut ids: Vec<&str> = Vec::new();
    for t in project.timeline.tracks.iter().filter(|t| track.map_or(!t.muted, |id| t.id == id)) {
        for clip in t.clips.iter().filter(|c| c.volume > 0.0 || c.keys.contains_key("volume")) {
            if !ids.contains(&clip.media.as_str()) {
                ids.push(&clip.media);
            }
        }
    }
    let found: Vec<Media> = ids.into_iter().filter_map(|id| project.media(id)).filter(|m| m.has_audio).cloned().collect();
    if found.is_empty() {
        return Err("auf dieser Spur liegt nichts mit Ton".into());
    }
    Ok(found)
}

pub fn transcribe(app: &AppHandle, track: Option<String>, model: &str, language: String, vocabulary: String) -> Result<(), String> {
    let editor = editor(app);
    let model = speech::installed(model)?;
    let (dir, sources) = {
        let store = lock(&editor.store);
        (store.dir.clone(), speech_sources(&store.project, track.as_deref())?)
    };
    speech::begin();
    start_job(app, "transcribe", move |app| {
        let editor = self::editor(app);
        let count = sources.len() as f64;
        let mut total = 0;
        for (i, source) in sources.iter().enumerate() {
            set_job(app, |j| j.message = source.name.clone());
            let level = (media::mean_volume(&source.path, 0.0, source.duration)? - 14.0).clamp(-55.0, -24.0);
            let quiet = media::silences(&source.path, 0.0, source.duration, level, 0.35)?;
            let words = speech::transcribe(&source.path, &dir.join(".vvps").join("speech"), model, &language, &vocabulary, &quiet, &|p| {
                set_job(app, |j| j.progress = (i as f64 + p) / count)
            })?;
            let lines = captions::lines(&words);
            total += lines.len();
            let mut store = lock(&editor.store);
            if store.dir != dir {
                return Err("das Projekt wurde gewechselt".into());
            }
            store.change(|project| {
                project.timeline.captions.retain(|c| c.media != source.id);
                for (start, end, text, words) in lines {
                    let id = project.fresh_id("s");
                    project.timeline.captions.push(Caption { id, media: source.id.clone(), start, end, text, words });
                }
                project.timeline.caption_style.visible = true;
                Ok(())
            })?;
            drop(store);
            publish(app);
        }
        Ok(format!("{total} Untertitel"))
    })
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct Range {
    pub from: f64,
    pub to: f64,
}

/// Silences on one track, in timeline seconds.
fn silent_ranges(project: &Project, track: &str, min: f64, threshold: Option<f64>) -> Result<Vec<Range>, String> {
    let fps = project.timeline.fps;
    let secs = |f: u32| f as f64 / fps as f64;
    let track = project.timeline.tracks.iter().find(|t| t.id == track).ok_or_else(|| format!("Spur {track} gibt es nicht"))?;
    let mut levels: HashMap<&str, f64> = HashMap::new();
    let mut ranges: Vec<Range> = Vec::new();
    let mut heard = false;
    for clip in &track.clips {
        let Some(source) = project.media(&clip.media).filter(|m| m.has_audio) else { continue };
        heard = true;
        let span = clip.source_span(clip.duration, fps);
        let level = match threshold {
            Some(t) => t,
            None => match levels.get(source.id.as_str()) {
                Some(l) => *l,
                None => {
                    // Quiet is relative to how loud this recording is.
                    let l = (media::mean_volume(&source.path, 0.0, source.duration)? - 14.0).clamp(-55.0, -24.0);
                    levels.insert(&source.id, l);
                    l
                }
            },
        };
        for (a, b) in media::silences(&source.path, clip.offset, span, level, min)? {
            let from = secs(clip.start + clip.frame_of_source(a, fps));
            let to = secs(clip.start + clip.frame_of_source(b, fps).min(clip.duration));
            match ranges.last_mut() {
                // A silence that runs across a cut is one pause.
                Some(last) if from - last.to < 0.02 => last.to = to,
                _ => ranges.push(Range { from, to }),
            }
        }
    }
    if !heard {
        return Err("auf dieser Spur liegt nichts mit Ton".into());
    }
    Ok(ranges)
}

/// A pause at the very start or end takes the little rest beside it along, instead of leaving a stub of a clip.
fn whole_edges(mut r: Range, pad: f64, end: f64) -> Range {
    if r.from <= pad + STUB {
        r.from = 0.0;
    }
    if end - r.to <= pad + STUB {
        r.to = end;
    }
    r
}

/// Leftovers shorter than this are not worth a clip of their own, in seconds.
const STUB: f64 = 0.3;

/// Loudness of the finished sound (all tracks, like the export) from `from` to `to` seconds;
/// without them the whole timeline or the marked range.
pub fn loudness(app: &AppHandle, from: Option<f64>, to: Option<f64>) -> Result<Value, String> {
    let (project, dir) = {
        let editor = editor(app);
        let store = lock(&editor.store);
        (store.project.clone(), store.dir.clone())
    };
    let fps = project.timeline.fps as f64;
    let tl = &project.timeline;
    let length = tl.tracks.iter().flat_map(|t| &t.clips).map(|c| c.end()).max().unwrap_or(0) as f64 / fps;
    let from = from.or(tl.mark_in.map(|f| f as f64 / fps)).unwrap_or(0.0).clamp(0.0, length);
    let to = to.or(tl.mark_out.map(|f| f as f64 / fps)).unwrap_or(length).clamp(from, length);
    if to - from < 0.5 {
        return Err("zum Messen mindestens eine halbe Sekunde Ton".into());
    }
    let m = export::loudness(&project, &dir, from, to)?;
    let verdict = match m.integrated {
        i if i > -9.0 => "sehr laut, eher zu laut",
        i if i >= -15.0 => "laut, passt für Shorts und Reels (um -14)",
        i if i >= -20.0 => "passt für YouTube und Video (-14 bis -18)",
        i if i >= -26.0 => "leise, passt für Fernsehen (-23) oder Film",
        _ => "sehr leise",
    };
    Ok(json!({
        "from": from, "to": to,
        "integrated": (m.integrated * 10.0).round() / 10.0,
        "range": (m.range * 10.0).round() / 10.0,
        "peak": (m.peak * 10.0).round() / 10.0,
        "loudest": (m.loudest * 10.0).round() / 10.0,
        "loudestAt": (m.loudest_at * 100.0).round() / 100.0,
        "verdict": verdict,
        "clipping": m.peak > -1.0,
    }))
}

/// Pauses worth cutting: `pad` seconds of quiet stay on both sides.
pub fn find_pauses(app: &AppHandle, track: &str, min: f64, pad: f64, threshold: Option<f64>) -> Result<Vec<Range>, String> {
    let project = lock(&editor(app).store).project.clone();
    let min = min.clamp(0.1, 10.0);
    let pad = pad.clamp(0.0, 2.0);
    let fps = project.timeline.fps as f64;
    let end = project.timeline.tracks.iter().find(|t| t.id == track).map_or(0.0, |t| t.clips.iter().map(|c| c.end()).max().unwrap_or(0) as f64 / fps);
    Ok(silent_ranges(&project, track, min, threshold)?
        .into_iter()
        .map(|r| whole_edges(Range { from: r.from + pad, to: r.to - pad }, pad, end))
        .filter(|r| r.to - r.from >= 0.1)
        .collect())
}

/// Writes volume keyframes so the music steps back while someone speaks.
/// A picture the person hands to Claude, kept in the project; answers with its path from there.
pub fn save_picture(app: &AppHandle, data: &str, kind: &str) -> Result<String, String> {
    use base64::Engine;
    if !matches!(kind, "png" | "jpg") || data.len() > 30_000_000 {
        return Err("nur PNG oder JPG bis 20 MB".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let dir = lock(&editor(app).store).dir.clone();
    let folder = dir.join(".vvps").join("bilder");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let name = format!("bild-{now}.{kind}");
    std::fs::write(folder.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(format!(".vvps/bilder/{name}"))
}

/// Puts a sound or piece of music from the library on the timeline: the file is copied into the
/// project, its credit goes with it, and it gets the level the library suggests.
#[allow(clippy::too_many_arguments)]
pub fn library_use(
    app: &AppHandle,
    id: &str,
    at: Option<f64>,
    track: Option<String>,
    volume: Option<f64>,
    duration: Option<f64>,
    fade_in: Option<f64>,
    fade_out: Option<f64>,
) -> Result<String, String> {
    let item = crate::library::find(id).ok_or_else(|| format!("{id} gibt es in der Bibliothek nicht (search_library zeigt, was da ist)"))?;
    let path = crate::library::path_of(&item);
    if !path.is_file() {
        return Err(format!("Die Datei von {id} fehlt im Bibliotheksordner"));
    }
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
    let known = lock(&editor(app).store).project.media.iter().find(|m| m.name == name).map(|m| m.id.clone());
    let media_id = match known {
        Some(media_id) => media_id,
        None => {
            import(app, &[path.display().to_string()], media::ImportMode::Copy)?;
            lock(&editor(app).store).project.media.last().map(|m| m.id.clone()).ok_or("Import fehlgeschlagen")?
        }
    };
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        if let Some(entry) = store.project.media.iter_mut().find(|m| m.id == media_id) {
            entry.credit = item.credit.clone();
        }
        store.save()?;
    }
    let mut add = json!({"cmd": "add_clip", "media": media_id, "volume": item.gain * volume.unwrap_or(1.0)});
    for (key, value) in [("at", at), ("duration", duration), ("fade_in", fade_in), ("fade_out", fade_out)] {
        if let Some(v) = value {
            add[key] = json!(v);
        }
    }
    if let Some(t) = track {
        add["track"] = json!(t);
    }
    let said = run(app, vec![add])?;
    Ok(format!("{id}: {}", said.join(" ")))
}

/// What has to be shown with the sounds and music the project uses.
pub fn credits_of(project: &Project) -> Vec<String> {
    let used: HashSet<&str> = project.timeline.tracks.iter().flat_map(|t| &t.clips).map(|c| c.media.as_str()).collect();
    let lines: Vec<String> = project.media.iter().filter(|m| used.contains(m.id.as_str())).filter_map(|m| m.credit.clone()).collect();
    crate::library::credit_lines(&lines)
}

pub fn credits(app: &AppHandle) -> Vec<String> {
    credits_of(&lock(&editor(app).store).project)
}

pub fn library_install(app: &AppHandle) -> Result<(), String> {
    start_job(app, "library", move |app| {
        let shown = app.clone();
        crate::library::install(&move |p| set_job(&shown, |j| j.progress = p))
    })
}

/// Listens for the beat of a file and keeps its grid with the project.
pub fn detect_beats(app: &AppHandle, media: &str) -> Result<crate::model::Beats, String> {
    let found = lock(&editor(app).store).project.media(media).cloned().ok_or_else(|| format!("Medium {media} gibt es nicht"))?;
    if !found.has_audio {
        return Err(format!("{} hat keinen Ton", found.name));
    }
    let beats = crate::beats::detect(Path::new(&found.path))?;
    run(app, vec![json!({"cmd": "set_beats", "media": media, "bpm": beats.bpm, "first": beats.first})])?;
    Ok(beats)
}

pub fn duck(app: &AppHandle, music: &str, voices: &[String], level: f64) -> Result<String, String> {
    let editor = editor(app);
    let project = lock(&editor.store).project.clone();
    let fps = project.timeline.fps;
    let secs = |f: u32| f as f64 / fps as f64;
    // Speech is what remains of the voice clips when the silences are taken out.
    let mut speech: Vec<Range> = Vec::new();
    for voice in voices {
        let track = project.timeline.tracks.iter().find(|t| &t.id == voice).ok_or_else(|| format!("Sprachspur {voice} gibt es nicht"))?;
        let quiet = silent_ranges(&project, voice, 0.5, None)?;
        // A clip whose sound is turned off (say, after putting the sound on its own track) says nothing.
        for clip in track.clips.iter().filter(|c| c.volume > 0.0 || c.keys.contains_key("volume")) {
            let (mut at, end) = (secs(clip.start), secs(clip.end()));
            let begin = at;
            for q in quiet.iter().filter(|q| q.to > begin && q.from < end) {
                if q.from - at > 0.15 {
                    speech.push(Range { from: at, to: q.from });
                }
                at = q.to;
            }
            if end - at > 0.15 {
                speech.push(Range { from: at, to: end });
            }
        }
    }
    speech.sort_by(|a, b| a.from.total_cmp(&b.from));
    let mut merged: Vec<Range> = Vec::new();
    for s in speech {
        match merged.last_mut() {
            Some(last) if s.from - last.to < 1.2 => last.to = last.to.max(s.to),
            _ => merged.push(s),
        }
    }
    let target = project.timeline.tracks.iter().find(|t| t.id == music).ok_or("die Musikspur gibt es nicht")?;
    let level = level.clamp(0.0, 1.0);
    let mut commands = Vec::new();
    for clip in &target.clips {
        let (start, end) = (secs(clip.start), secs(clip.end()));
        let base = if clip.volume > 0.0 { clip.volume } else { 1.0 };
        let mut keys: Vec<(f64, f64)> = Vec::new();
        for s in merged.iter().filter(|s| s.to + 0.5 > start && s.from - 0.3 < end) {
            for (t, v) in [(s.from - 0.3, base), (s.from, base * level), (s.to, base * level), (s.to + 0.5, base)] {
                keys.push(((t - start).clamp(0.0, end - start), v));
            }
        }
        // Two keys at the same moment (speech right at the edge of the clip): the quieter one wins.
        keys.dedup_by(|next, kept| {
            let same = (kept.0 - next.0).abs() < 1e-3;
            if same {
                kept.1 = kept.1.min(next.1);
            }
            same
        });
        if !keys.is_empty() {
            commands.push(json!({
                "cmd": "set_keys", "clip": clip.id, "prop": "volume",
                "keys": keys.iter().map(|(at, value)| json!({"at": at, "value": value, "ease": "linear"})).collect::<Vec<_>>()
            }));
        }
    }
    if commands.is_empty() {
        return Err("auf der Musikspur liegt während der Sprache nichts".into());
    }
    let count = commands.len();
    run(app, commands)?;
    Ok(format!("Musik in {count} Clip(s) wird bei Sprache auf {:.0} % leiser", level * 100.0))
}

fn clip_and_source(app: &AppHandle, clip: &str) -> Result<(PathBuf, String, crate::model::Clip, Media, u32), String> {
    let editor = editor(app);
    let store = lock(&editor.store);
    let p = &store.project;
    let (track, found) = p
        .timeline
        .tracks
        .iter()
        .find_map(|t| t.clips.iter().find(|c| c.id == clip).map(|c| (t, c)))
        .ok_or_else(|| format!("Clip {clip} gibt es nicht"))?;
    if track.locked {
        return Err(format!("Spur {} ist gesperrt", track.id));
    }
    let source = p.media(&found.media).ok_or("Medium fehlt")?.clone();
    Ok((store.dir.clone(), track.id.clone(), found.clone(), source, p.timeline.fps))
}

/// Holds the picture shown at `at` for `seconds`, pushing the rest back.
pub fn freeze_frame(app: &AppHandle, clip: &str, at: f64, seconds: f64) -> Result<String, String> {
    let (dir, track, found, source, fps) = clip_and_source(app, clip)?;
    if source.kind != MediaKind::Video {
        return Err("Standbild geht nur bei Videos".into());
    }
    let frame = (at * fps as f64).round() as u32;
    if frame < found.start || frame >= found.end() {
        return Err("die Abspielposition liegt nicht im Clip".into());
    }
    let folder = dir.join("medien");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = media::free_name(&folder, "Standbild.png");
    let time = found.offset + found.source_span(frame - found.start, fps);
    media::extract_frame(&source.path, time, &file)?;
    let still = register(app, &file)?;
    let at = frame as f64 / fps as f64;
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        store.change(|project| {
            if frame > found.start {
                apply(project, Command::Split { at, clip: Some(found.id.clone()), clips: None })?;
            }
            apply(
                project,
                Command::AddClip {
                    media: still.id.clone(),
                    track: Some(track.clone()),
                    at: Some(at),
                    offset: None,
                    duration: Some(seconds.clamp(0.1, 60.0)),
                    insert: true,
                    params: None,
                    volume: None,
                    fade_in: None,
                    fade_out: None,
                },
            )
        })?;
    }
    publish(app);
    Ok(format!("Standbild bei {at:.2}s eingefügt"))
}

/// Lines up the separately recorded sound `clip` with the camera sound of the video clip `to`:
/// the sound clip then lies under the video and covers it. `mute_camera` turns the camera sound off.
pub fn sync_audio(app: &AppHandle, clip: &str, to: &str, mute_camera: bool) -> Result<String, String> {
    let (_, _, sound, sound_media, fps) = clip_and_source(app, clip)?;
    let (_, _, camera, camera_media, _) = clip_and_source(app, to)?;
    if !camera_media.has_audio {
        return Err(format!("Clip {to} hat keinen Ton zum Vergleichen"));
    }
    if !(sound_media.has_audio || sound_media.kind == MediaKind::Audio) {
        return Err(format!("Clip {clip} hat keinen Ton"));
    }
    if (camera.speed - 1.0).abs() > 1e-6 || (sound.speed - 1.0).abs() > 1e-6 || camera.keys.contains_key("speed") {
        return Err("Sync geht nur bei normalem Tempo (speed 1)".into());
    }
    let fps_f = fps as f64;
    let found = crate::sync::find(&camera_media.path, camera.offset, camera.duration as f64 / fps_f, &sound_media.path, sound_media.duration)?;
    let (mut at, mut offset) = (camera.start as f64 / fps_f, found.other_at);
    if offset < 0.0 {
        at -= offset;
        offset = 0.0;
    }
    let duration = camera.end() as f64 / fps_f - at;
    if duration <= 0.0 {
        return Err("der Ton beginnt erst nach dem Ende des Videoclips".into());
    }
    let mut commands = vec![Command::Align { clip: clip.into(), at, offset, duration: Some(duration) }];
    if mute_camera {
        commands.push(Command::SetClip {
            clip: to.into(),
            volume: Some(0.0),
            opacity: None, scale: None, x: None, y: None, rotation: None, speed: None, brightness: None,
            contrast: None, saturation: None, crop_left: None, crop_top: None, crop_right: None,
            crop_bottom: None, pan: None, blend: None, fit: None, fade_in: None, fade_out: None, params: None,
        });
    }
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        store.change_as("Ton synchronisiert", |project| {
            for command in commands {
                apply(project, command)?;
            }
            Ok(String::new())
        })?;
    }
    publish(app);
    let sure = if found.certainty >= 1.4 {
        "eindeutig"
    } else if found.certainty >= 1.15 {
        "wahrscheinlich, bitte anhören"
    } else {
        "unsicher, bitte anhören und mit slip nachstellen"
    };
    Ok(format!(
        "Ton {clip} liegt jetzt ab {at:.3}s unter {to} (Quelle ab {offset:.3}s). Treffer: {sure} ({:.2}).{}",
        found.certainty,
        if mute_camera { " Kameraton stumm." } else { "" }
    ))
}

/// Replaces a clip's material with a copy that runs backwards.
pub fn reverse_clip(app: &AppHandle, clip: &str) -> Result<String, String> {
    let (dir, _, found, source, fps) = clip_and_source(app, clip)?;
    if !matches!(source.kind, MediaKind::Video | MediaKind::Audio) {
        return Err("rückwärts geht nur bei Video und Ton".into());
    }
    let span = found.source_span(found.duration, fps);
    if span > 90.0 {
        return Err("rückwärts höchstens 90 Sekunden am Stück, bitte vorher teilen".into());
    }
    let folder = dir.join("medien");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let video = source.kind == MediaKind::Video;
    let stem = Path::new(&source.name).file_stem().and_then(|s| s.to_str()).unwrap_or("Clip");
    let file = media::free_name(&folder, &format!("{stem} rückwärts.{}", if video { "mp4" } else { "m4a" }));
    if video {
        media::reverse(&source.path, found.offset, span, source.has_audio, &file)?;
    } else {
        media::filtered_audio(&source.path, &format!("atrim=start={:.6}:duration={span:.6},asetpts=PTS-STARTPTS,areverse", found.offset), &file)?;
    }
    let item = register(app, &file)?;
    {
        let editor = editor(app);
        let mut store = lock(&editor.store);
        store.change(|project| {
            for c in project.timeline.tracks.iter_mut().flat_map(|t| &mut t.clips).filter(|c| c.id == found.id) {
                c.media = item.id.clone();
                c.offset = 0.0;
            }
            Ok(())
        })?;
    }
    publish(app);
    Ok(format!("Clip {clip} läuft jetzt rückwärts"))
}

/// Copies a look into the project and returns the name to store on the effect.
pub fn import_lut(app: &AppHandle, path: &str) -> Result<String, String> {
    let source = Path::new(path);
    if !source.extension().is_some_and(|e| e.eq_ignore_ascii_case("cube")) {
        return Err("Looks sind .cube-Dateien".into());
    }
    let dir = lock(&editor(app).store).dir.clone();
    let target = media::bring_in(source, &dir.join("looks"), media::ImportMode::Keep)?;
    let folder = dir.join("looks");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let name = target.file_name().and_then(|n| n.to_str()).ok_or("Dateiname unbekannt")?.to_string();
    if target.parent() != Some(folder.as_path()) {
        std::fs::copy(source, folder.join(&name)).map_err(|e| e.to_string())?;
    }
    Ok(name)
}

pub fn read_lut(app: &AppHandle, name: &str) -> Result<String, String> {
    if name.is_empty() || name.contains(['/', '\\', ':']) || !name.to_ascii_lowercase().ends_with(".cube") {
        return Err("unbekannter Look".into());
    }
    let dir = lock(&editor(app).store).dir.clone();
    std::fs::read_to_string(dir.join("looks").join(name)).map_err(|e| format!("Look {name}: {e}"))
}

pub fn save_thumbnail(app: &AppHandle, bytes: &[u8]) -> Result<(), String> {
    let dir = lock(&editor(app).store).dir.clone();
    std::fs::write(dir.join(".vvps").join("thumb.jpg"), bytes).map_err(|e| e.to_string())
}

/// Asks the window for something only it can do (rendering) and waits.
pub fn ask_window(app: &AppHandle, event: &str, mut payload: Value) -> Result<Vec<u8>, String> {
    let editor = editor(app);
    let id = editor.next_request.fetch_add(1, Ordering::Relaxed);
    let (send, receive) = mpsc::channel();
    lock(&editor.frames).insert(id, send);
    payload["id"] = json!(id);
    if let Err(error) = web::request(app, event, payload) {
        lock(&editor.frames).remove(&id);
        return Err(error);
    }
    let result = receive.recv_timeout(Duration::from_secs(45));
    lock(&editor.frames).remove(&id);
    result.map_err(|_| "die Oberfläche hat nicht geantwortet (Fenster oder Browser-Seite offen und sichtbar?)".to_string())?
}

pub fn graphic_source(app: &AppHandle, id: &str) -> Result<String, String> {
    let editor = editor(app);
    let dir = lock(&editor.store).dir.clone();
    let name = id.strip_prefix("g:").ok_or("keine Grafik")?;
    std::fs::read_to_string(graphics::file(&dir, name)?).map_err(|e| format!("Grafik {name}: {e}"))
}

/// Makes the window load the graphic again.
pub fn reload_graphic(app: &AppHandle) -> Result<(), String> {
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
    web::emit(app, "export", status);
}

fn render_file(dir: &Path) -> PathBuf {
    dir.join(".vvps").join("render.mp4")
}

/// Starts an export; the window sends the picture, then ffmpeg does the rest.
pub fn export(app: &AppHandle, options: Options) -> Result<String, String> {
    let editor = editor(app);
    let (dir, project) = {
        let store = lock(&editor.store);
        (store.dir.clone(), store.project.clone())
    };
    let plan = export::plan(&project, options)?;
    if project.media.iter().any(|m| !matches!(m.kind, MediaKind::Graphic | MediaKind::Adjustment) && m.full.is_none() && m.error.is_none()) {
        return Err("Medien werden noch vorbereitet, gleich noch einmal versuchen".into());
    }
    if lock(&editor.export).busy() {
        return Err("es läuft schon ein Export".into());
    }
    let out = export::target(&dir, &plan, &project.timeline.name)?;
    let _ = std::fs::remove_file(render_file(&dir));
    let path = out.display().to_string();
    let picture = plan.options.format.has_picture();
    *lock(&editor.exporting) = Some((project, plan.clone()));
    set_export(app, |e| {
        *e = Export { state: "rendering".into(), path: path.clone(), ..Export::default() };
    });
    *lock(&editor.export_activity) = std::time::Instant::now();
    if picture {
        let asked = web::request(app, "export-request", serde_json::to_value(&plan).map_err(|e| e.to_string())?);
        match asked {
            Ok(renderer) => *lock(&editor.export_renderer) = Some(renderer),
            Err(error) => {
                // Nobody can draw: the export does not start, and does not hang as "rendering".
                *lock(&editor.exporting) = None;
                set_export(app, |e| *e = Export::default());
                return Err(error);
            }
        }
    } else {
        *lock(&editor.export_renderer) = None;
        export_finish(app, None);
    }
    Ok(path)
}

/// Ends an export whose picture does not come any more: the window was closed, the page left or
/// froze. Without it the state would stay "rendering" for good.
pub fn watch_export(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(3));
        let status = export_status(&app);
        if status.state != "rendering" {
            continue;
        }
        let editor = editor(&app);
        let idle = lock(&editor.export_activity).elapsed();
        let renderer = lock(&editor.export_renderer).clone();
        // The first picture can take a while: media are opened and graphics start up.
        let limit = Duration::from_secs(if status.progress == 0.0 { 180 } else { 120 });
        if renderer.as_deref().is_some_and(|who| !web::renderer_alive(&app, who)) {
            export_finish(&app, Some("Das Fenster oder die Seite, die das Bild zeichnet, ist weg. Export abgebrochen.".into()));
        } else if idle > limit {
            export_finish(&app, Some("Die Oberfläche liefert kein Bild mehr (Zeitüberschreitung). Bei einer Browser-Seite muss der Tab sichtbar bleiben.".into()));
        }
    });
}

fn alive_sign(app: &AppHandle) {
    *lock(&editor(app).export_activity) = std::time::Instant::now();
}

pub fn export_chunk(app: &AppHandle, position: u64, bytes: &[u8]) -> Result<(), String> {
    // A cancelled export tells the window to stop by refusing its data.
    if export_status(app).state != "rendering" {
        return Err("Export abgebrochen".into());
    }
    alive_sign(app);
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

pub fn export_progress(app: &AppHandle, progress: f64) -> Result<(), String> {
    if export_status(app).state != "rendering" {
        return Err("Export abgebrochen".into());
    }
    alive_sign(app);
    set_export(app, |e| e.progress = progress);
    Ok(())
}

pub fn export_cancel(app: &AppHandle) {
    if export_status(app).state == "rendering" {
        set_export(app, |e| *e = Export::default());
    }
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
    let Some((project, plan)) = lock(&editor.exporting).take() else { return };
    let dir = lock(&editor.store).dir.clone();
    set_export(app, |e| {
        e.state = "mixing".into();
        e.progress = 0.0;
    });
    let app = app.clone();
    std::thread::spawn(move || {
        let picture = render_file(&dir);
        let out = PathBuf::from(export_status(&app).path);
        // Sound effects that are not rendered yet have to be before mixing.
        let processed = project.timeline.tracks.iter().flat_map(|t| &t.clips).try_for_each(|clip| {
            let Some(chain) = audio::effect_chain(clip) else { return Ok(()) };
            let Some(source) = project.media(&clip.media).filter(|m| m.has_audio) else { return Ok(()) };
            let path = audio::processed_path(&dir, &source.path, &chain);
            if path.is_file() {
                return Ok(());
            }
            std::fs::create_dir_all(dir.join("proxies")).map_err(|e| e.to_string())?;
            media::filtered_audio(&source.path, &chain, &path)
        });
        let tell = |progress: f64| set_export(&app, |e| e.progress = progress);
        let result = processed.and_then(|()| export::assemble(&project, &dir, &plan, &picture, &out, &tell));
        let _ = std::fs::remove_file(picture);
        // Sounds that ask for a credit: the lines go next to the video.
        let credits = credits_of(&project);
        if result.is_ok() && !credits.is_empty() {
            let note = out.with_file_name(format!("{}-Quellen.txt", out.file_stem().and_then(|s| s.to_str()).unwrap_or("Video")));
            let _ = std::fs::write(note, format!("Musik und Sounds in diesem Video:\n\n{}\n", credits.join("\n\n")));
        }
        set_export(&app, |e| match result {
            Ok(()) => {
                e.state = "done".into();
                e.progress = 1.0;
            }
            Err(message) => fail(e, message),
        });
    });
}

/// The kind of track, for tools that pick one by default.
pub fn default_voice_track(project: &Project) -> Option<String> {
    let has_sound = |id: &str| project.media(id).is_some_and(|m| m.has_audio);
    let tracks = &project.timeline.tracks;
    // Video tracks from the bottom up, then audio tracks from the top down.
    tracks
        .iter()
        .filter(|t| t.kind == TrackKind::Video)
        .rev()
        .chain(tracks.iter().filter(|t| t.kind == TrackKind::Audio))
        .find(|t| !t.muted && t.clips.iter().any(|c| c.volume > 0.0 && has_sound(&c.media)))
        .map(|t| t.id.clone())
}

#[cfg(test)]
mod pause_tests {
    use super::*;

    #[test]
    fn a_pause_at_the_edge_takes_the_rest_along() {
        let at_end = whole_edges(Range { from: 18.0, to: 19.8 }, 0.12, 20.0);
        assert_eq!((at_end.from, at_end.to), (18.0, 20.0));
        let at_start = whole_edges(Range { from: 0.12, to: 2.0 }, 0.12, 20.0);
        assert_eq!((at_start.from, at_start.to), (0.0, 2.0));
        let inside = whole_edges(Range { from: 5.0, to: 6.0 }, 0.12, 20.0);
        assert_eq!((inside.from, inside.to), (5.0, 6.0));
    }
}

/// What a motion track drives.
pub struct TrackOrder {
    /// The video clip whose picture is followed.
    pub clip: String,
    /// Mask effect that should move along (default: the first mask, if nothing else is asked).
    pub mask: Option<String>,
    /// Area to follow (centre x, y, width, height relative to the source picture) instead of the mask.
    pub area: Option<[f64; 4]>,
    /// Timeline seconds where the area is right (default: start of the clip).
    pub at: Option<f64>,
    /// Also follow the size (closer, further away).
    pub scale: bool,
    /// Other clips (titles, graphics, pictures) that are pinned to the moving point.
    pub follow: Vec<String>,
    /// Steady the clip itself on the point: 0 holds it still, more seconds only smooth the shake.
    pub stabilize: Option<f64>,
}

/// Value of a picture property `local` frames into a clip, with its keyframes.
fn look_at(clip: &crate::model::Clip, prop: &str, local: f64) -> f64 {
    let base = match prop {
        "x" => clip.x,
        "y" => clip.y,
        "scale" => clip.scale,
        "rotation" => clip.rotation,
        _ => 0.0,
    };
    crate::anim::value_at(clip.keys.get(prop).map_or(&[], Vec::as_slice), local, base)
}

/// Mask value at a frame, with its keyframes.
fn mask_at(clip: &crate::model::Clip, effect: &crate::model::Effect, key: &str, local: f64) -> f64 {
    let default = crate::effects::info("mask").ok().and_then(|i| i.param(key).ok()).and_then(|p| p.default.as_f64()).unwrap_or(0.0);
    let base = effect.params.get(key).and_then(Value::as_f64).unwrap_or(default);
    crate::anim::value_at(clip.keys.get(&format!("fx:{}.{key}", effect.id)).map_or(&[], Vec::as_slice), local, base)
}

/// The size the source is drawn at (before the clip's own scale), like `fitSize` in the compositor.
fn fitted(fit: crate::model::Fit, sw: f64, sh: f64, w: f64, h: f64) -> (f64, f64) {
    let factor = match fit {
        crate::model::Fit::Cover => (w / sw).max(h / sh),
        crate::model::Fit::Contain => (w / sw).min(h / sh),
    };
    (sw * factor, sh * factor)
}

/// Where a point of the source picture (0 to 1) lands in the frame (pixels), `local` frames into the clip;
/// `zoom` scales the clip on top of its own scale.
fn on_screen(clip: &crate::model::Clip, source: (f64, f64), frame: (f64, f64), local: f64, u: f64, v: f64) -> (f64, f64, f64, f64) {
    let (w, h) = fitted(clip.fit, source.0, source.1, frame.0, frame.1);
    let s = look_at(clip, "scale", local);
    let a = look_at(clip, "rotation", local).to_radians();
    let (mx, my) = ((u - 0.5) * w * s, (v - 0.5) * h * s);
    let (rx, ry) = (mx * a.cos() - my * a.sin(), mx * a.sin() + my * a.cos());
    let (qx, qy) = (frame.0 / 2.0 + look_at(clip, "x", local) * frame.0, frame.1 / 2.0 + look_at(clip, "y", local) * frame.1);
    (qx + rx, qy + ry, rx, ry)
}

/// Keys for a curve given per frame, thinned to where it bends by more than `tolerance`.
fn track_keys(values: &[(usize, f64)], tolerance: f64, fps: f64) -> Vec<crate::commands::KeyInput> {
    crate::track::simplify(values, tolerance)
        .into_iter()
        .map(|i| crate::commands::KeyInput { at: values[i].0 as f64 / fps, value: values[i].1, ease: crate::anim::Ease::Linear, bezier: None })
        .collect()
}

/// Follows a patch of a video clip and moves a mask, other clips or the clip itself with it.
pub fn track_motion(app: &AppHandle, order: TrackOrder) -> Result<String, String> {
    let (_, _, clip, source, fps) = clip_and_source(app, &order.clip)?;
    if source.kind != MediaKind::Video || source.width == 0 {
        return Err("Verfolgen geht nur bei Videoclips".into());
    }
    if clip.keys.contains_key("speed") {
        return Err("Verfolgen geht nicht bei Tempo-Keyframes".into());
    }
    if clip.duration as usize > crate::track::MAX_FRAMES {
        return Err("höchstens 2 Minuten am Stück verfolgen, bitte den Clip vorher teilen".into());
    }
    let fps_f = fps as f64;
    let at = order.at.map_or(0, |s| ((s * fps_f).round() as i64 - clip.start as i64).clamp(0, clip.duration as i64 - 1) as usize);
    let mask = match &order.mask {
        Some(id) => Some(clip.effects.iter().find(|e| &e.id == id && e.kind == "mask").ok_or_else(|| format!("Maske {id} hat der Clip nicht"))?.clone()),
        None if order.follow.is_empty() && order.stabilize.is_none() => clip.effects.iter().find(|e| e.kind == "mask").cloned(),
        None => None,
    };
    let area = match (order.area, &mask) {
        (Some(area), _) => area,
        (None, Some(m)) => {
            let t = at as f64;
            [mask_at(&clip, m, "x", t), mask_at(&clip, m, "y", t), mask_at(&clip, m, "width", t), mask_at(&clip, m, "height", t)]
        }
        (None, None) => return Err("Welcher Bereich? Eine Maske auf den Clip legen oder area angeben".into()),
    };
    if area.iter().any(|v| !v.is_finite()) || area[2] <= 0.0 || area[3] <= 0.0 {
        return Err("area: Mitte x, y und Breite, Höhe (0 bis 1)".into());
    }
    let aspect = source.width as f64 / source.height.max(1) as f64;
    let frames = crate::track::frames(&source.path, clip.offset, clip.duration as usize, fps_f, clip.speed, aspect)?;
    let tracked = crate::track::track(&frames, at, area, order.scale)?;
    let spots: Vec<(usize, crate::track::Spot)> = tracked.spots.iter().enumerate().filter_map(|(i, s)| s.map(|s| (i, s))).collect();
    let (first, last) = (spots[0].0, spots[spots.len() - 1].0);
    let tolerance = 0.35 / frames[0].w as f64;

    let mut commands = Vec::new();
    let mut did = Vec::new();
    let mut new_mask = false;
    let editor = editor(app);
    let mut store = lock(&editor.store);
    let frame = (store.project.timeline.width as f64, store.project.timeline.height as f64);
    let size = (source.width as f64, source.height as f64);
    if let Some(m) = &mask {
        let curve = |f: &dyn Fn(&crate::track::Spot) -> f64| spots.iter().map(|(i, s)| (*i, f(s))).collect::<Vec<_>>();
        commands.push(Command::SetKeys { clip: clip.id.clone(), prop: format!("fx:{}.x", m.id), keys: track_keys(&curve(&|s| s.x), tolerance, fps_f) });
        commands.push(Command::SetKeys { clip: clip.id.clone(), prop: format!("fx:{}.y", m.id), keys: track_keys(&curve(&|s| s.y), tolerance, fps_f) });
        if order.scale {
            for key in ["width", "height"] {
                let base = mask_at(&clip, m, key, at as f64);
                commands.push(Command::SetKeys { clip: clip.id.clone(), prop: format!("fx:{}.{key}", m.id), keys: track_keys(&curve(&|s| s.scale * base), tolerance, fps_f) });
            }
        }
        did.push(format!("Maske {} folgt", m.id));
    } else if order.area.is_some() && order.follow.is_empty() && order.stabilize.is_none() {
        new_mask = true;
    }
    for id in &order.follow {
        let target = store
            .project
            .timeline
            .tracks
            .iter()
            .flat_map(|t| t.clips.iter())
            .find(|c| &c.id == id)
            .ok_or_else(|| format!("Clip {id} gibt es nicht"))?
            .clone();
        if target.id == clip.id {
            return Err("ein Clip kann sich nicht selbst folgen, dafür stabilize".into());
        }
        // Frames of the timeline both share, in the range that was followed.
        let range: Vec<&(usize, crate::track::Spot)> = spots
            .iter()
            .filter(|(i, _)| {
                let f = clip.start + *i as u32;
                f >= target.start && f < target.end()
            })
            .collect();
        let Some(&&(anchor, anchor_spot)) = range.iter().min_by_key(|(i, _)| (*i as i64 - at as i64).abs()) else {
            return Err(format!("Clip {id} liegt nicht in der verfolgten Zeit"));
        };
        let local = |i: usize| (clip.start + i as u32 - target.start) as usize;
        let (px, py, ..) = on_screen(&clip, size, frame, anchor as f64, anchor_spot.x, anchor_spot.y);
        let (dx, dy) = (look_at(&target, "x", local(anchor) as f64) - (px / frame.0 - 0.5), look_at(&target, "y", local(anchor) as f64) - (py / frame.1 - 0.5));
        let (mut xs, mut ys, mut ss) = (Vec::new(), Vec::new(), Vec::new());
        let base_scale = look_at(&target, "scale", local(anchor) as f64);
        for &&(i, s) in &range {
            let (px, py, ..) = on_screen(&clip, size, frame, i as f64, s.x, s.y);
            xs.push((local(i), px / frame.0 - 0.5 + dx));
            ys.push((local(i), py / frame.1 - 0.5 + dy));
            ss.push((local(i), base_scale * s.scale / anchor_spot.scale));
        }
        let tol = 0.5 / frame.0;
        commands.push(Command::SetKeys { clip: id.clone(), prop: "x".into(), keys: track_keys(&xs, tol, fps_f) });
        commands.push(Command::SetKeys { clip: id.clone(), prop: "y".into(), keys: track_keys(&ys, tol, fps_f) });
        if order.scale {
            commands.push(Command::SetKeys { clip: id.clone(), prop: "scale".into(), keys: track_keys(&ss, 0.002, fps_f) });
        }
        did.push(format!("{} folgt", crate::commands::clip_name(&store.project, id)));
    }
    if let Some(calm) = order.stabilize {
        // Steadying replaces the clip's own movement, so doing it twice does not add up.
        let mut clip = clip.clone();
        for prop in ["x", "y", "scale"] {
            clip.keys.remove(prop);
        }
        let points: Vec<(f64, f64)> = spots.iter().map(|(i, s)| { let p = on_screen(&clip, size, frame, *i as f64, s.x, s.y); (p.0, p.1) }).collect();
        let width = (calm.max(0.0) * fps_f).round() as usize;
        let (goal_x, goal_y) = if width == 0 {
            let anchor = spots.iter().position(|(i, _)| *i == at).unwrap_or(0);
            (vec![points[anchor].0; points.len()], vec![points[anchor].1; points.len()])
        } else {
            (crate::track::smooth(&points.iter().map(|p| p.0).collect::<Vec<_>>(), width), crate::track::smooth(&points.iter().map(|p| p.1).collect::<Vec<_>>(), width))
        };
        // Enlarge just enough that the moved picture still covers the frame.
        let reach = points.iter().zip(goal_x.iter().zip(&goal_y)).fold(0.0f64, |m, (p, (gx, gy))| m.max(((gx - p.0) / frame.0).abs()).max(((gy - p.1) / frame.1).abs()));
        let zoom = (1.0 + 2.0 * reach + 0.01).min(1.6);
        let (mut xs, mut ys, mut ss) = (Vec::new(), Vec::new(), Vec::new());
        for (k, (i, s)) in spots.iter().enumerate() {
            let (_, _, rx, ry) = on_screen(&clip, size, frame, *i as f64, s.x, s.y);
            xs.push((*i, (goal_x[k] - zoom * rx - frame.0 / 2.0) / frame.0));
            ys.push((*i, (goal_y[k] - zoom * ry - frame.1 / 2.0) / frame.1));
            ss.push((*i, look_at(&clip, "scale", *i as f64) * zoom));
        }
        let tol = 0.5 / frame.0;
        commands.push(Command::SetKeys { clip: clip.id.clone(), prop: "x".into(), keys: track_keys(&xs, tol, fps_f) });
        commands.push(Command::SetKeys { clip: clip.id.clone(), prop: "y".into(), keys: track_keys(&ys, tol, fps_f) });
        commands.push(Command::SetKeys { clip: clip.id.clone(), prop: "scale".into(), keys: track_keys(&ss, 0.001, fps_f) });
        did.push(format!("Bild {} ({:.0} % größer)", if width == 0 { "steht fest" } else { "beruhigt" }, (zoom - 1.0) * 100.0));
    }
    let clip_id = clip.id.clone();
    store.change_as("Bewegung verfolgt", |project| {
        if new_mask {
            let mut params = serde_json::Map::new();
            for (key, v) in ["x", "y", "width", "height"].iter().zip(area) {
                params.insert(key.to_string(), json!(v));
            }
            apply(project, Command::AddEffect { clip: clip_id.clone(), kind: "mask".into(), params })?;
            let id = project
                .timeline
                .tracks
                .iter()
                .flat_map(|t| t.clips.iter())
                .find(|c| c.id == clip_id)
                .and_then(|c| c.effects.last())
                .map(|e| e.id.clone())
                .ok_or("Maske fehlt")?;
            for (key, pick) in [("x", 0), ("y", 1)] {
                let values: Vec<(usize, f64)> = spots.iter().map(|(i, s)| (*i, if pick == 0 { s.x } else { s.y })).collect();
                apply(project, Command::SetKeys { clip: clip_id.clone(), prop: format!("fx:{id}.{key}"), keys: track_keys(&values, tolerance, fps_f) })?;
            }
            if order.scale {
                for (key, base) in [("width", area[2]), ("height", area[3])] {
                    let values: Vec<(usize, f64)> = spots.iter().map(|(i, s)| (*i, s.scale * base)).collect();
                    apply(project, Command::SetKeys { clip: clip_id.clone(), prop: format!("fx:{id}.{key}"), keys: track_keys(&values, tolerance, fps_f) })?;
                }
            }
        }
        for command in commands {
            apply(project, command)?;
        }
        Ok(String::new())
    })?;
    drop(store);
    publish(app);
    if new_mask {
        did.push("neue Maske folgt".into());
    }
    let secs = |i: usize| (clip.start as f64 + i as f64) / fps_f;
    let mean = spots.iter().map(|(_, s)| s.score).sum::<f64>() / spots.len() as f64;
    let mut out = format!(
        "Verfolgt von {:.2}s bis {:.2}s ({} Bilder, Übereinstimmung im Schnitt {:.0} %). {}.",
        secs(first),
        secs(last + 1),
        spots.len(),
        mean * 100.0,
        did.join(", ")
    );
    if let Some(i) = tracked.lost_before {
        out.push_str(&format!(" Vor {:.2}s verloren (verdeckt oder zu schnell).", secs(i + 1)));
    }
    if let Some(i) = tracked.lost_after {
        out.push_str(&format!(" Ab {:.2}s verloren (verdeckt oder zu schnell): dort neu ansetzen mit at.", secs(i)));
    }
    Ok(out)
}
