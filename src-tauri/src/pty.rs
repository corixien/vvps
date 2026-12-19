//! The terminal inside the app: Claude Code running in the project folder.

use std::io::{Read, Write};
use std::path::Path;

use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use tauri::{AppHandle, Emitter};

/// How Claude is started.
pub struct Launch {
    /// The conversation that belongs to the project.
    pub session: String,
    /// Continue it instead of beginning it.
    pub resume: bool,
    pub auto_allow: bool,
    /// A new project with a description: Claude reads it and begins.
    pub brief: bool,
}

pub struct Pty {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { cols: cols.max(20), rows: rows.max(5), pixel_width: 0, pixel_height: 0 }
}

impl Pty {
    /// `session` tags the events so output of a replaced terminal is ignored.
    pub fn claude(
        app: AppHandle,
        dir: &Path,
        session: u32,
        cols: u16,
        rows: u16,
        launch: &Launch,
    ) -> Result<Self, String> {
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(|e| e.to_string())?;
        // Through cmd so that the npm installed claude.cmd is found on PATH.
        let mut command = CommandBuilder::new("cmd.exe");
        command.args(["/d", "/c", "claude"]);
        // A fixed sentence: the description itself stays in a file, out of the command line.
        if launch.brief {
            command.arg("Lies AUFTRAG.md. Kläre mit mir, was ich wirklich will, und plane das Video (Skill planung), bevor du schneidest.");
        }
        command.args([if launch.resume { "--resume" } else { "--session-id" }, &launch.session]);
        command.args(["--append-system-prompt-file", ".vvps\\stil.md"]);
        command.args(["--mcp-config", ".vvps\\mcp.json"]);
        if launch.auto_allow {
            command.args(["--allowedTools", "mcp__vvps"]);
        }
        command.cwd(dir);
        // Started from inside another Claude session, these would confuse the new one.
        for (key, _) in std::env::vars() {
            if key == "CLAUDECODE" || key.starts_with("CLAUDE_CODE_") {
                command.env_remove(key);
            }
        }
        let mut child = pair.slave.spawn_command(command).map_err(|e| e.to_string())?;
        drop(pair.slave);
        let killer = child.clone_killer();
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        let output = app.clone();
        std::thread::spawn(move || {
            let mut buffer = [0u8; 16 * 1024];
            while let Ok(n) = reader.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                let data = base64::engine::general_purpose::STANDARD.encode(&buffer[..n]);
                let _ = output.emit("pty-data", (session, data));
            }
        });
        std::thread::spawn(move || {
            let _ = child.wait();
            let _ = app.emit("pty-exit", session);
        });
        Ok(Pty { master: pair.master, writer, killer })
    }

    pub fn write(&mut self, data: &str) -> Result<(), String> {
        self.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
        self.writer.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        self.master.resize(size(cols, rows)).map_err(|e| e.to_string())
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}
