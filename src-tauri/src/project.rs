//! Prepares a project folder so that Claude Code feels at home in it.

use std::path::Path;

use serde_json::json;

const FILES: [(&str, &str); 6] = [
    (".claude/skills/grafiken/SKILL.md", include_str!("../templates/grafiken.md")),
    ("CLAUDE.md", include_str!("../templates/CLAUDE.md")),
    (".claude/skills/schnitt/SKILL.md", include_str!("../templates/schnitt.md")),
    (".claude/skills/shorts/SKILL.md", include_str!("../templates/shorts.md")),
    (".claude/skills/edit-montage/SKILL.md", include_str!("../templates/edit-montage.md")),
    (".claude/skills/erklaervideo/SKILL.md", include_str!("../templates/erklaervideo.md")),
];

fn write(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, content).map_err(|e| format!("{}: {e}", path.display()))
}

/// Instructions and skills are only created, so the user's own edits survive.
/// The MCP address changes with every start and is always rewritten.
pub fn prepare(dir: &Path, port: u16, token: &str) -> Result<(), String> {
    for (name, content) in FILES {
        let path = dir.join(name);
        if !path.exists() {
            write(&path, content)?;
        }
    }
    let config = json!({
        "mcpServers": {
            "vvps": {
                "type": "http",
                "url": format!("http://127.0.0.1:{port}/mcp"),
                "headers": { "Authorization": format!("Bearer {token}") }
            }
        }
    });
    write(&dir.join(".vvps/mcp.json"), &config.to_string())
}
