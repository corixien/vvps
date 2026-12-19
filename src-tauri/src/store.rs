//! The open project: saving, undo and redo. A project is a folder with a
//! `<name>.vvps` file; paths inside the folder are stored relative to it.

use std::path::{Path, PathBuf};

use crate::commands::{apply, describe, Command};
use crate::model::{Project, Timeline};

pub const EXTENSION: &str = "vvps";
/// What the project file was called before it got its own extension.
const OLD_FILE: &str = "project.vvps.json";
const UNDO_LIMIT: usize = 200;
/// Safety copies of the project file: one at opening, then at most one every few minutes.
const BACKUP_EVERY: std::time::Duration = std::time::Duration::from_secs(300);
const BACKUPS_KEPT: usize = 24;

/// A state to go back to, and what the change after it was.
struct Step {
    label: String,
    timeline: Timeline,
}

pub struct Store {
    pub dir: PathBuf,
    pub file: PathBuf,
    pub project: Project,
    undo: Vec<Step>,
    redo: Vec<Step>,
    last_backup: Option<std::time::Instant>,
    /// Held while the project is open: a second editor cannot take it.
    claim: Option<std::fs::File>,
    /// The project file as we wrote it last. Another time stamp means someone else changed it.
    written: std::cell::Cell<Option<std::time::SystemTime>>,
}

/// The file whose exclusive hold marks a project folder as open in some editor.
fn claim_file(dir: &Path) -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    // FNV-1a: stays the same between versions of the program.
    let hash = dir.display().to_string().to_lowercase().bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    Some(PathBuf::from(home).join(".vvps").join("locks").join(format!("{hash:016x}.lock")))
}

/// The project file of a folder, if it has one.
pub fn project_file(dir: &Path) -> Option<PathBuf> {
    let folder = dir.file_name()?.to_str()?;
    let preferred = dir.join(format!("{folder}.{EXTENSION}"));
    if preferred.is_file() {
        return Some(preferred);
    }
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXTENSION)))
        .collect();
    found.sort();
    found.into_iter().next()
}

fn resolve(dir: &Path, path: &mut String) {
    if !path.is_empty() && Path::new(path).is_relative() {
        *path = dir.join(&*path).display().to_string();
    }
}

fn relative(dir: &Path, path: &mut String) {
    if let Ok(inside) = Path::new(path).strip_prefix(dir) {
        *path = inside.to_string_lossy().replace('\\', "/");
    }
}

fn each_path(project: &mut Project, change: impl Fn(&mut String)) {
    for media in &mut project.media {
        change(&mut media.path);
        for path in [&mut media.preview, &mut media.full, &mut media.peaks, &mut media.strip].into_iter().flatten() {
            change(path);
        }
    }
}

impl Store {
    /// Opens a project folder or a `.vvps` file, creating a new project if there is none.
    pub fn open(path: &Path) -> Result<Self, String> {
        let is_file = path.is_file() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXTENSION));
        let dir = if is_file {
            path.parent().ok_or("ungültiger Pfad")?.to_path_buf()
        } else {
            std::fs::create_dir_all(path).map_err(|e| format!("{}: {e}", path.display()))?;
            path.to_path_buf()
        };
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("Projekt").to_string();
        let found = if is_file { Some(path.to_path_buf()) } else { project_file(&dir) };
        let old = dir.join(OLD_FILE);
        let file = found.clone().unwrap_or_else(|| dir.join(format!("{name}.{EXTENSION}")));
        let source = found.or_else(|| old.is_file().then(|| old.clone()));
        let project = match &source {
            Some(source) => {
                let text = std::fs::read_to_string(source).map_err(|e| e.to_string())?;
                let mut project: Project =
                    serde_json::from_str(&text).map_err(|e| format!("Projektdatei ist beschädigt: {e}"))?;
                each_path(&mut project, |p| resolve(&dir, p));
                project
            }
            None => Project::new(&name),
        };
        let mut store = Store { dir, file, project, undo: Vec::new(), redo: Vec::new(), last_backup: None, claim: None, written: std::cell::Cell::new(None) };
        if source.is_some() {
            store.backup();
        }
        store.save()?;
        if source.as_deref() == Some(old.as_path()) {
            let _ = std::fs::remove_file(old);
        }
        Ok(store)
    }

    /// Takes a project folder for this editor. Two editors writing one project file overwrite
    /// each other's work, so the second one is refused. The system lets go of the hold if the
    /// program dies.
    fn take(dir: &Path) -> Result<Option<std::fs::File>, String> {
        let Some(path) = claim_file(dir) else { return Ok(None) };
        if let Some(folder) = path.parent() {
            let _ = std::fs::create_dir_all(folder);
        }
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(false);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            options.share_mode(0);
        }
        options.open(&path).map(Some).map_err(|_| {
            "Dieses Projekt ist schon in einem anderen VVPS (Fenster oder Browser-Sitzung) geöffnet. Dort weiterarbeiten oder es zuerst schließen.".to_string()
        })
    }

    /// Whether another editor holds the project in this folder right now.
    pub fn is_claimed(dir: &Path) -> bool {
        Self::take(dir).is_err()
    }

    /// Like `open`, but refuses a project another editor has open.
    pub fn open_claimed(path: &Path) -> Result<Self, String> {
        let is_file = path.is_file() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXTENSION));
        let dir = if is_file { path.parent().ok_or("ungültiger Pfad")?.to_path_buf() } else { path.to_path_buf() };
        std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        let claim = Self::take(&dir)?;
        let mut store = Self::open(path)?;
        store.claim = claim;
        Ok(store)
    }

    /// Takes the folder again, after it was renamed.
    pub fn reclaim(&mut self) -> Result<(), String> {
        self.claim = Self::take(&self.dir)?;
        Ok(())
    }

    /// Lets go of the project, for example before its folder is renamed.
    pub fn release(&mut self) {
        self.claim = None;
    }

    pub fn save(&self) -> Result<(), String> {
        // Somebody else wrote the file since we did: keep their version before replacing it.
        if let (Some(known), Ok(now)) = (self.written.get(), std::fs::metadata(&self.file).and_then(|m| m.modified())) {
            if known != now {
                let folder = self.dir.join(".vvps").join("backups");
                if std::fs::create_dir_all(&folder).is_ok() {
                    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
                    let _ = std::fs::copy(&self.file, folder.join(format!("von-aussen-{secs}.{EXTENSION}")));
                }
            }
        }
        let mut project = self.project.clone();
        each_path(&mut project, |p| relative(&self.dir, p));
        let text = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
        let tmp = self.file.with_extension("vvps.tmp");
        std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.file).map_err(|e| e.to_string())?;
        self.written.set(std::fs::metadata(&self.file).and_then(|m| m.modified()).ok());
        Ok(())
    }

    /// Copies the project file to `.vvps/backups` and drops the oldest copies.
    fn backup(&mut self) {
        self.last_backup = Some(std::time::Instant::now());
        let folder = self.dir.join(".vvps").join("backups");
        if !self.file.is_file() || std::fs::create_dir_all(&folder).is_err() {
            return;
        }
        let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let stem = self.file.file_stem().and_then(|s| s.to_str()).unwrap_or("projekt");
        let _ = std::fs::copy(&self.file, folder.join(format!("{stem}-{secs}.{EXTENSION}")));
        let mut copies: Vec<PathBuf> = std::fs::read_dir(&folder).into_iter().flatten().flatten().map(|e| e.path()).collect();
        copies.sort();
        for old in copies.iter().take(copies.len().saturating_sub(BACKUPS_KEPT)) {
            let _ = std::fs::remove_file(old);
        }
    }

    /// Changes the timeline as one undo step, or not at all.
    pub fn change<T>(&mut self, edit: impl FnOnce(&mut Project) -> Result<T, String>) -> Result<T, String> {
        self.change_as("Änderung", edit)
    }

    pub fn change_as<T>(&mut self, name: &str, edit: impl FnOnce(&mut Project) -> Result<T, String>) -> Result<T, String> {
        let mut draft = self.project.clone();
        let result = edit(&mut draft)?;
        if draft.timeline != self.project.timeline {
            self.undo.push(Step { label: name.into(), timeline: self.project.timeline.clone() });
            if self.undo.len() > UNDO_LIMIT {
                self.undo.remove(0);
            }
            self.redo.clear();
        }
        self.project = draft;
        self.save()?;
        if self.last_backup.is_none_or(|t| t.elapsed() > BACKUP_EVERY) {
            self.backup();
        }
        Ok(result)
    }

    /// Runs all commands or none. Together they are one undo step.
    pub fn run(&mut self, commands: Vec<Command>) -> Result<Vec<String>, String> {
        let many = commands.len() > 1;
        let name = match commands.first() {
            Some(first) if many => format!("{} (+{})", describe(&self.project, first), commands.len() - 1),
            Some(first) => describe(&self.project, first),
            None => "Änderung".into(),
        };
        self.change_as(&name, |draft| {
            let mut said = Vec::new();
            for (i, command) in commands.into_iter().enumerate() {
                said.push(apply(draft, command).map_err(|e| {
                    if many {
                        format!("Befehl {} von der Liste: {e}. Nichts wurde geändert.", i + 1)
                    } else {
                        e
                    }
                })?);
            }
            Ok(said)
        })
    }

    pub fn undo(&mut self) -> Result<bool, String> {
        let Some(previous) = self.undo.pop() else { return Ok(false) };
        let was = std::mem::replace(&mut self.project.timeline, previous.timeline);
        self.redo.push(Step { label: previous.label, timeline: was });
        self.save()?;
        Ok(true)
    }

    pub fn redo(&mut self) -> Result<bool, String> {
        let Some(next) = self.redo.pop() else { return Ok(false) };
        let was = std::mem::replace(&mut self.project.timeline, next.timeline);
        self.undo.push(Step { label: next.label, timeline: was });
        self.save()?;
        Ok(true)
    }

    /// The project now lives elsewhere and has a new name. Renaming is not undone.
    pub fn moved_to(&mut self, dir: PathBuf, file: PathBuf, name: &str) -> Result<(), String> {
        let old = std::mem::replace(&mut self.dir, dir);
        let new = self.dir.clone();
        each_path(&mut self.project, |p| {
            if let Ok(inside) = Path::new(p).strip_prefix(&old) {
                *p = new.join(inside).display().to_string();
            }
        });
        self.file = file;
        self.project.timeline.name = name.into();
        for step in self.undo.iter_mut().chain(&mut self.redo) {
            step.timeline.name = name.into();
        }
        self.save()
    }

    /// What the undo steps were: oldest first, and the redo steps with the next one first.
    pub fn history(&self) -> (Vec<&str>, Vec<&str>) {
        (
            self.undo.iter().map(|s| s.label.as_str()).collect(),
            self.redo.iter().rev().map(|s| s.label.as_str()).collect(),
        )
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vvps-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    fn marker(at: f64) -> Command {
        Command::AddMarker { at, text: "x".into() }
    }

    #[test]
    fn saves_undoes_and_redoes() {
        let dir = temp("undo");
        let mut store = Store::open(&dir).unwrap();
        store.run(vec![marker(1.0), marker(2.0)]).unwrap();
        assert_eq!(Store::open(&dir).unwrap().project.timeline.markers.len(), 2);
        assert!(store.undo().unwrap());
        assert!(store.project.timeline.markers.is_empty());
        assert!(store.redo().unwrap());
        assert_eq!(store.project.timeline.markers.len(), 2);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_second_editor_cannot_take_an_open_project() {
        let dir = temp("claim");
        let first = Store::open_claimed(&dir).unwrap();
        let refused = Store::open_claimed(&dir).err().expect("second claim");
        assert!(refused.contains("schon in einem anderen"), "{refused}");
        drop(first);
        assert!(Store::open_claimed(&dir).is_ok());
        let _ = std::fs::remove_file(claim_file(&dir).unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_file_changed_from_outside_is_kept_before_it_is_replaced() {
        let dir = temp("outside");
        let mut store = Store::open(&dir).unwrap();
        store.run(vec![marker(1.0)]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(50));
        std::fs::write(&store.file, "{\"von\":\"aussen\"}").unwrap();
        store.run(vec![marker(2.0)]).unwrap();
        let kept: Vec<_> = std::fs::read_dir(dir.join(".vvps").join("backups")).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("von-aussen")).collect();
        assert_eq!(kept.len(), 1);
        assert!(std::fs::read_to_string(kept[0].path()).unwrap().contains("aussen"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failing_batch_changes_nothing() {
        let dir = temp("batch");
        let mut store = Store::open(&dir).unwrap();
        let bad = Command::RemoveMarker { id: "nope".into() };
        assert!(store.run(vec![marker(1.0), bad]).is_err());
        assert!(store.project.timeline.markers.is_empty());
        assert!(!store.can_undo());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn takes_over_the_old_file_and_keeps_paths_relative() {
        let dir = temp("old");
        std::fs::create_dir_all(&dir).unwrap();
        let mut old = Project::new("alt");
        old.media.push(serde_json::from_value(serde_json::json!({
            "id":"v1","name":"a.mp4","path": dir.join("medien").join("a.mp4"),"kind":"video",
            "duration":1.0,"width":2,"height":2,"hasAudio":false,"preview":null,"full":null,"error":null
        })).unwrap());
        std::fs::write(dir.join(OLD_FILE), serde_json::to_string(&old).unwrap()).unwrap();
        let store = Store::open(&dir).unwrap();
        assert!(!dir.join(OLD_FILE).exists());
        let text = std::fs::read_to_string(&store.file).unwrap();
        assert!(text.contains("\"medien/a.mp4\""), "{text}");
        let again = Store::open(&store.file).unwrap();
        assert_eq!(Path::new(&again.project.media[0].path), dir.join("medien").join("a.mp4"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
