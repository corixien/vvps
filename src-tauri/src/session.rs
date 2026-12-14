//! Keeps the Claude conversation together with its project. Claude Code stores
//! transcripts per folder under `~/.claude`; a copy travels in `<project>/chat`.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

fn claude_home() -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("CLAUDE_CONFIG_DIR") {
        return Some(dir.into());
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(PathBuf::from(home).join(".claude"))
}

/// The folder name Claude Code derives from a working directory.
pub fn slug(dir: &Path) -> String {
    dir.to_string_lossy()
        .encode_utf16()
        .map(|unit| match char::from_u32(unit as u32) {
            Some(c) if c.is_ascii_alphanumeric() => c,
            _ => '-',
        })
        .collect()
}

fn transcripts(dir: &Path) -> Option<PathBuf> {
    Some(claude_home()?.join("projects").join(slug(dir)))
}

fn valid(id: &str) -> bool {
    id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// A random version 4 UUID, as `claude --session-id` wants it.
pub fn new_id() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    b[6] = b[6] & 0x0f | 0x40;
    b[8] = b[8] & 0x3f | 0x80;
    let hex: String = b.iter().map(|b| format!("{b:02x}")).collect();
    Ok(format!("{}-{}-{}-{}-{}", &hex[0..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]))
}

/// Is there a conversation to continue? Brings the project's copy back if needed.
pub fn restore(dir: &Path, id: &str) -> bool {
    let Some(folder) = transcripts(dir).filter(|_| valid(id)) else { return false };
    let file = folder.join(format!("{id}.jsonl"));
    if file.is_file() {
        return true;
    }
    let copy = dir.join("chat").join(format!("{id}.jsonl"));
    copy.is_file() && std::fs::create_dir_all(&folder).is_ok() && std::fs::copy(copy, file).is_ok()
}

fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

/// Copies the conversation into the project when it changed.
pub fn back_up(dir: &Path, id: &str) {
    let Some(source) = transcripts(dir).map(|t| t.join(format!("{id}.jsonl"))) else { return };
    let target = dir.join("chat").join(format!("{id}.jsonl"));
    if modified(&source) > modified(&target) && std::fs::create_dir_all(dir.join("chat")).is_ok() {
        let _ = std::fs::copy(source, target);
    }
}

/// The conversation written to most recently since `since`. After `/clear` or
/// `/resume` inside Claude the project follows the new one.
pub fn newest_since(dir: &Path, since: SystemTime) -> Option<String> {
    std::fs::read_dir(transcripts(dir)?)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
        .filter_map(|p| Some((modified(&p)?, p.file_stem()?.to_str()?.to_string())))
        .filter(|(when, id)| *when >= since && valid(id))
        .max()
        .map(|(_, id)| id)
}

/// After a project folder was renamed its conversations are looked up elsewhere.
pub fn moved(from: &Path, to: &Path) {
    let (Some(old), Some(new)) = (transcripts(from), transcripts(to)) else { return };
    let Ok(entries) = std::fs::read_dir(&old) else { return };
    if std::fs::create_dir_all(&new).is_err() {
        return;
    }
    for entry in entries.flatten() {
        let target = new.join(entry.file_name());
        if entry.path().is_file() && !target.exists() {
            let _ = std::fs::copy(entry.path(), target);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_folders_like_claude_code() {
        assert_eq!(slug(Path::new(r"C:\Users\a\code\my_app 2.0")), "C--Users-a-code-my-app-2-0");
    }

    #[test]
    fn makes_valid_ids() {
        let id = new_id().unwrap();
        assert!(valid(&id), "{id}");
        assert_eq!(&id[14..15], "4");
        assert!(!valid("../../x"));
    }
}
