//! The open project: saving, undo and redo. A project is a folder with a
//! `<name>.vvps` file; paths inside the folder are stored relative to it.

use std::path::{Path, PathBuf};

use crate::commands::{apply, Command};
use crate::model::{Project, Timeline};

pub const EXTENSION: &str = "vvps";
/// What the project file was called before it got its own extension.
const OLD_FILE: &str = "project.vvps.json";
const UNDO_LIMIT: usize = 200;

pub struct Store {
    pub dir: PathBuf,
    pub file: PathBuf,
    pub project: Project,
    undo: Vec<Timeline>,
    redo: Vec<Timeline>,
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
        let store = Store { dir, file, project, undo: Vec::new(), redo: Vec::new() };
        store.save()?;
        if source.as_deref() == Some(old.as_path()) {
            let _ = std::fs::remove_file(old);
        }
        Ok(store)
    }

    pub fn save(&self) -> Result<(), String> {
        let mut project = self.project.clone();
        each_path(&mut project, |p| relative(&self.dir, p));
        let text = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
        let tmp = self.file.with_extension("vvps.tmp");
        std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.file).map_err(|e| e.to_string())
    }

    /// Changes the timeline as one undo step, or not at all.
    pub fn change<T>(&mut self, edit: impl FnOnce(&mut Project) -> Result<T, String>) -> Result<T, String> {
        let mut draft = self.project.clone();
        let result = edit(&mut draft)?;
        if draft.timeline != self.project.timeline {
            self.undo.push(self.project.timeline.clone());
            if self.undo.len() > UNDO_LIMIT {
                self.undo.remove(0);
            }
            self.redo.clear();
        }
        self.project = draft;
        self.save()?;
        Ok(result)
    }

    /// Runs all commands or none. Together they are one undo step.
    pub fn run(&mut self, commands: Vec<Command>) -> Result<Vec<String>, String> {
        let many = commands.len() > 1;
        self.change(|draft| {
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
        self.redo.push(std::mem::replace(&mut self.project.timeline, previous));
        self.save()?;
        Ok(true)
    }

    pub fn redo(&mut self) -> Result<bool, String> {
        let Some(next) = self.redo.pop() else { return Ok(false) };
        self.undo.push(std::mem::replace(&mut self.project.timeline, next));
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
        for timeline in self.undo.iter_mut().chain(&mut self.redo) {
            timeline.name = name.into();
        }
        self.save()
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
