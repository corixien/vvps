//! Commands for the milestone 1 probe: store results, run unattended.

use std::path::PathBuf;

use tauri::{ipc::InvokeBody, AppHandle, Manager};

/// Only plain file names are accepted, so the webview cannot write elsewhere.
fn is_safe_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn output_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = if cfg!(debug_assertions) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../probe-output")
    } else {
        app.path()
            .video_dir()
            .map_err(|e| e.to_string())?
            .join("vvps-probe")
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
pub fn probe_autotest() -> bool {
    std::env::var("VVPS_AUTOTEST").is_ok_and(|v| v == "1")
}

/// Body is the raw file content, the file name comes in the `x-name` header.
#[tauri::command]
pub fn probe_save(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .filter(|n| is_safe_name(n))
        .ok_or("ungültiger Dateiname")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Binärdaten erwartet".into());
    };
    let path = output_dir(&app)?.join(name);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub fn probe_done(app: AppHandle) {
    if probe_autotest() {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::is_safe_name;

    #[test]
    fn accepts_plain_names() {
        assert!(is_safe_name("report.json"));
        assert!(is_safe_name("reel_v2-final.mp4"));
    }

    #[test]
    fn rejects_paths_and_hidden_files() {
        for name in ["", "../x", "a/b", "a\\b", "C:x", ".env"] {
            assert!(!is_safe_name(name), "{name:?} must be rejected");
        }
    }
}
