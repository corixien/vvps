//! Prepares a project folder so that Claude Code feels at home in it.

use std::path::Path;

use serde_json::json;

const FILES: [(&str, &str); 12] = [
    (".claude/skills/planung/SKILL.md", include_str!("../templates/planung.md")),
    (".claude/skills/video-design/SKILL.md", include_str!("../templates/video-design.md")),
    (".claude/skills/grafiken/SKILL.md", include_str!("../templates/grafiken.md")),
    ("CLAUDE.md", include_str!("../templates/CLAUDE.md")),
    (".claude/skills/schnitt/SKILL.md", include_str!("../templates/schnitt.md")),
    (".claude/skills/shorts/SKILL.md", include_str!("../templates/shorts.md")),
    (".claude/skills/edit-montage/SKILL.md", include_str!("../templates/edit-montage.md")),
    (".claude/skills/erklaervideo/SKILL.md", include_str!("../templates/erklaervideo.md")),
    (".claude/skills/sound-musik/SKILL.md", include_str!("../templates/sound-musik.md")),
    (".claude/skills/trailer/SKILL.md", include_str!("../templates/trailer.md")),
    (".claude/skills/doku/SKILL.md", include_str!("../templates/doku.md")),
    (".claude/skills/vlog/SKILL.md", include_str!("../templates/vlog.md")),
];

/// Earlier versions of files that may be replaced by a newer one as long as nobody edited them.
const OLDER: [(&str, &str); 2] = [
    (".claude/skills/shorts/SKILL.md", include_str!("../templates/shorts.v1.md")),
    (".claude/skills/sound-musik/SKILL.md", include_str!("../templates/sound-musik.v1.md")),
];

fn write(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, content).map_err(|e| format!("{}: {e}", path.display()))
}

/// How Claude talks inside the editor. Rewritten on every start.
const STYLE: &str = "Du arbeitest als Cutter im Videoeditor VVPS. Der Mensch sieht jede Änderung live. \
Antworte auf Deutsch und sehr knapp: nach einer Aktion ein bis zwei kurze Sätze (was geändert wurde, \
wo man es sieht). Keine Zwischenberichte, keine Aufzählung deiner Schritte, keine Zusammenfassung am \
Ende, keine ungefragten Vorschläge. Rückfragen nur, wenn du ohne Antwort nicht weiterkommst, und dann kurz.\n\
\n\
Video-Design: Der Mensch wählt im Menü Video Design ein Design für das ganze Video. Rufe zu Beginn jedes \
Gesprächs get_project auf und benutze für alles, was du zeichnest (Titel, Bauchbinden, Formen, eigene \
Motion Graphics, Untertitel-Akzent), ausdrücklich dieses Design: Farben, Schriften, Rundung und Bewegung \
aus dem Feld design, Hinweise dazu in design.notes. Lies dafür den Skill video-design. Steht in get_project \
das Feld design_geaendert, frage den Menschen zuerst kurz, ob du eigene Motion Graphics an das neue Design \
anpassen sollst.\n\
\n\
Sounds und Musik: Es gibt eine Bibliothek mit sortierten, gemessenen Sounds und Musik (search_library, \
use_library, get_credits; Skill sound-musik). Suche dort zuerst, bevor du den Menschen nach Dateien fragst. \
Nutze sie, wenn ein Video Musik oder Effekte braucht, und sage am Ende kurz, wenn Quellenangaben nötig sind.\n";

/// The instructions of the first version. A file that still reads like this was
/// never touched and can safely be replaced.
const FIRST_INSTRUCTIONS: &str = include_str!("../templates/CLAUDE.v1.md");
/// The second version, replaced in the same way.
const SECOND_INSTRUCTIONS: &str = include_str!("../templates/CLAUDE.v2.md");
/// The third version, replaced in the same way.
const THIRD_INSTRUCTIONS: &str = include_str!("../templates/CLAUDE.v3.md");
/// The fourth version (with motion tracking), replaced in the same way.
const FOURTH_INSTRUCTIONS: &str = include_str!("../templates/CLAUDE.v4.md");

fn untouched(path: &Path, old: &str) -> bool {
    let clean = |t: &str| t.replace("\r\n", "\n");
    std::fs::read_to_string(path).is_ok_and(|now| clean(&now) == clean(old))
}

/// Instructions and skills are only created, so the user's own edits survive.
/// The MCP address changes with every start and is always rewritten.
pub fn prepare(dir: &Path, port: u16, token: &str) -> Result<(), String> {
    // The folders of a project are there from the start, so that one can work in it right away.
    for folder in ["medien", "exports"] {
        std::fs::create_dir_all(dir.join(folder)).map_err(|e| format!("{}: {e}", dir.join(folder).display()))?;
    }
    for (name, content) in FILES {
        let path = dir.join(name);
        let outdated = (name == "CLAUDE.md" && [FIRST_INSTRUCTIONS, SECOND_INSTRUCTIONS, THIRD_INSTRUCTIONS, FOURTH_INSTRUCTIONS].iter().any(|old| untouched(&path, old)))
            || OLDER.iter().any(|(file, old)| *file == name && untouched(&path, old));
        if !path.exists() || outdated {
            write(&path, content)?;
        }
    }
    write(&dir.join(".vvps/stil.md"), STYLE)?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_only_untouched_instructions() {
        let dir = std::env::temp_dir().join(format!("vvps-instructions-{}", std::process::id()));
        std::fs::create_dir_all(dir.join(".vvps")).unwrap();
        let file = dir.join("CLAUDE.md");
        std::fs::write(&file, FIRST_INSTRUCTIONS).unwrap();
        prepare(&dir, 1, "t").unwrap();
        assert!(dir.join("exports").is_dir() && dir.join("medien").is_dir());
        assert!(std::fs::read_to_string(&file).unwrap().contains("set_keys"));
        std::fs::write(&file, FOURTH_INSTRUCTIONS).unwrap();
        prepare(&dir, 1, "t").unwrap();
        assert!(std::fs::read_to_string(&file).unwrap().contains("Skill `planung`"));
        assert!(dir.join(".claude/skills/planung/SKILL.md").is_file());
        std::fs::write(&file, "mein eigener Text").unwrap();
        prepare(&dir, 1, "t").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "mein eigener Text");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
