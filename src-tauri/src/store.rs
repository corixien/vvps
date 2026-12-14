//! The open project: saving, undo and redo.

use std::path::{Path, PathBuf};

use crate::commands::{apply, Command};
use crate::model::{Project, Timeline};

const FILE: &str = "project.vvps.json";
const UNDO_LIMIT: usize = 200;

pub struct Store {
    pub dir: PathBuf,
    pub project: Project,
    undo: Vec<Timeline>,
    redo: Vec<Timeline>,
}

impl Store {
    /// Opens the project in `dir`, creating a new one if there is none yet.
    pub fn open(dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        let file = dir.join(FILE);
        let project = if file.exists() {
            let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
            serde_json::from_str(&text).map_err(|e| format!("Projektdatei ist beschädigt: {e}"))?
        } else {
            let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("Projekt");
            Project::new(name)
        };
        let store = Store { dir: dir.to_path_buf(), project, undo: Vec::new(), redo: Vec::new() };
        store.save()?;
        Ok(store)
    }

    pub fn save(&self) -> Result<(), String> {
        let text = serde_json::to_string_pretty(&self.project).map_err(|e| e.to_string())?;
        let tmp = self.dir.join(format!("{FILE}.tmp"));
        std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, self.dir.join(FILE)).map_err(|e| e.to_string())
    }

    /// Runs all commands or none. Together they are one undo step.
    pub fn run(&mut self, commands: Vec<Command>) -> Result<Vec<String>, String> {
        let mut draft = self.project.clone();
        let many = commands.len() > 1;
        let mut said = Vec::new();
        for (i, command) in commands.into_iter().enumerate() {
            said.push(apply(&mut draft, command).map_err(|e| {
                if many {
                    format!("Befehl {} von der Liste: {e}. Nichts wurde geändert.", i + 1)
                } else {
                    e
                }
            })?);
        }
        if draft.timeline != self.project.timeline {
            self.undo.push(self.project.timeline.clone());
            if self.undo.len() > UNDO_LIMIT {
                self.undo.remove(0);
            }
            self.redo.clear();
        }
        self.project = draft;
        self.save()?;
        Ok(said)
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
}
