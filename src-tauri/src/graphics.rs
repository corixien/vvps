//! Titles and graphics: small JavaScript files in the project's `grafiken` folder.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use crate::model::{Media, MediaKind, Project};

const TEMPLATES: [(&str, &str); 22] = [
    ("titel", include_str!("../graphics/titel.js")),
    ("bauchbinde", include_str!("../graphics/bauchbinde.js")),
    ("wort-fuer-wort", include_str!("../graphics/wort-fuer-wort.js")),
    ("stichpunkte", include_str!("../graphics/stichpunkte.js")),
    ("diagramm", include_str!("../graphics/diagramm.js")),
    ("zahl", include_str!("../graphics/zahl.js")),
    ("markierung", include_str!("../graphics/markierung.js")),
    ("kapitel", include_str!("../graphics/kapitel.js")),
    ("form", include_str!("../graphics/form.js")),
    ("hook", include_str!("../graphics/hook.js")),
    ("fortschritt", include_str!("../graphics/fortschritt.js")),
    ("folgen", include_str!("../graphics/folgen.js")),
    ("sticker", include_str!("../graphics/sticker.js")),
    ("sprechblase", include_str!("../graphics/sprechblase.js")),
    ("zitat", include_str!("../graphics/zitat.js")),
    ("vergleich", include_str!("../graphics/vergleich.js")),
    ("ortsmarke", include_str!("../graphics/ortsmarke.js")),
    ("kinobalken", include_str!("../graphics/kinobalken.js")),
    ("abspann", include_str!("../graphics/abspann.js")),
    ("kino-abspann", include_str!("../graphics/kino-abspann.js")),
    ("glitch-titel", include_str!("../graphics/glitch-titel.js")),
    ("vorspann", include_str!("../graphics/vorspann.js")),
];

/// The first versions of the templates, with their own colours and shapes. A file that
/// still reads like this was never edited and now follows the project's design.
const FIRST: [(&str, &str); 9] = [
    ("titel", include_str!("../graphics/v1/titel.js")),
    ("bauchbinde", include_str!("../graphics/v1/bauchbinde.js")),
    ("wort-fuer-wort", include_str!("../graphics/v1/wort-fuer-wort.js")),
    ("stichpunkte", include_str!("../graphics/v1/stichpunkte.js")),
    ("diagramm", include_str!("../graphics/v1/diagramm.js")),
    ("zahl", include_str!("../graphics/v1/zahl.js")),
    ("markierung", include_str!("../graphics/v1/markierung.js")),
    ("kapitel", include_str!("../graphics/v1/kapitel.js")),
    // The first shapes had corners that did nothing: the file may be replaced by the better one.
    ("form", include_str!("../graphics/v1/form.js")),
];

fn untouched(path: &Path, name: &str) -> bool {
    let clean = |t: &str| t.replace("\r\n", "\n");
    let first = FIRST.iter().find(|(n, _)| *n == name).map(|(_, code)| clean(code));
    first.is_some_and(|first| std::fs::read_to_string(path).is_ok_and(|now| clean(&now) == first))
}

fn folder(dir: &Path) -> PathBuf {
    dir.join("grafiken")
}

/// Whether the app brings the graphic itself.
pub fn is_template(name: &str) -> bool {
    TEMPLATES.iter().any(|(t, _)| *t == name)
}

pub fn id(name: &str) -> String {
    format!("g:{name}")
}

/// Lowercase letters, digits and `-`, so a name is always a plain file name.
pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 40
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

pub fn file(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err("Name einer Grafik: Kleinbuchstaben, Ziffern und -".into());
    }
    Ok(folder(dir).join(format!("{name}.js")))
}

/// Puts the built-in templates into the project; changed ones are left alone.
pub fn install(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(folder(dir)).map_err(|e| e.to_string())?;
    for (name, code) in TEMPLATES {
        let path = file(dir, name)?;
        if !path.exists() || untouched(&path, name) {
            std::fs::write(path, code).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Changes with the content, so the window reloads edited files.
fn revision(path: &Path) -> u32 {
    let mut hasher = DefaultHasher::new();
    std::fs::read(path).unwrap_or_default().hash(&mut hasher);
    hasher.finish() as u32
}

/// Lists every graphic file as media of the project. Returns whether that changed anything.
pub fn scan(project: &mut Project, dir: &Path) -> bool {
    let mut changed = false;
    let mut names: Vec<String> = std::fs::read_dir(folder(dir))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.strip_suffix(".js").map(str::to_string))
        .filter(|n| valid_name(n))
        .collect();
    // Built-in templates first, in the order of the list above.
    names.sort_by_key(|n| (TEMPLATES.iter().position(|(t, _)| t == n).unwrap_or(TEMPLATES.len()), n.clone()));
    for name in names {
        let file = folder(dir).join(format!("{name}.js"));
        let revision = revision(&file);
        let path = file.display().to_string();
        match project.media.iter_mut().find(|m| m.id == id(&name)) {
            // The file may have been edited, or the project folder moved.
            Some(media) if media.path != path || media.revision != revision => {
                media.revision = revision;
                media.path = path.clone();
                media.preview = Some(path.clone());
                media.full = Some(path);
                changed = true;
            }
            Some(_) => {}
            None => {
                project.media.push(Media {
                    id: id(&name),
                    name,
                    path: path.clone(),
                    kind: MediaKind::Graphic,
                    duration: 0.0,
                    width: 0,
                    height: 0,
                    has_audio: false,
                    preview: Some(path.clone()),
                    full: Some(path),
                    error: None,
                    revision,
                    peaks: None,
                    strip: None,
                    credit: None,
                });
                changed = true;
            }
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_templates_once_and_lists_them() {
        let dir = std::env::temp_dir().join(format!("vvps-test-graphics-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        install(&dir).unwrap();
        std::fs::write(file(&dir, "titel").unwrap(), "// mine").unwrap();
        install(&dir).unwrap();
        assert_eq!(std::fs::read_to_string(file(&dir, "titel").unwrap()).unwrap(), "// mine");
        // A file of the first version is replaced, since nobody changed it.
        std::fs::write(file(&dir, "zahl").unwrap(), FIRST.iter().find(|(n, _)| *n == "zahl").unwrap().1).unwrap();
        install(&dir).unwrap();
        assert!(std::fs::read_to_string(file(&dir, "zahl").unwrap()).unwrap().contains("designed("));
        let mut project = Project::new("x");
        assert!(scan(&mut project, &dir));
        assert!(!scan(&mut project, &dir));
        assert_eq!(project.media.len(), TEMPLATES.len());
        assert_eq!(project.media[0].name, TEMPLATES[0].0);
        let before = project.media[0].revision;
        std::fs::write(file(&dir, "titel").unwrap(), "// edited").unwrap();
        assert!(scan(&mut project, &dir));
        assert_ne!(project.media[0].revision, before);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        assert!(valid_name("mein-titel-2"));
        for bad in ["", "../x", "a/b", "A", "x.js"] {
            assert!(!valid_name(bad), "{bad}");
        }
    }
}
