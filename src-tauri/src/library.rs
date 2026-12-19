//! The sound and music library: a folder with sorted, clearly named files and an index that says what
//! each one is. It lives in `~/.vvps/library`, never in the repository.
//!
//! ```text
//! library/
//!   index.json                 what is in the folders (made by the app, can be rebuilt)
//!   sfx/<kategorie>/…          short sounds: whoosh, impact, riser, klick, kamera, glitch, …
//!   musik/<stimmung>/…         music by mood: ruhig, froehlich, energisch, episch, …
//!   eigene/…                   anything put in by hand; the app sorts it into the index
//! ```
//!
//! Files are named `<kategorie>_<titel>_<dauer>s_<lizenz>_<quelle>.<endung>`, so a name alone tells what
//! it is. Every entry keeps its license and, where one is required, the credit line.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::media::{run, tool};

/// Read and write the index one at a time.
static INDEX: Mutex<()> = Mutex::new(());

const AUDIO: [&str; 7] = ["mp3", "wav", "flac", "ogg", "m4a", "aac", "opus"];
const MANIFEST: &str = include_str!("../library/manifest.json");

/// Where short sounds are sorted to.
pub const SFX: [&str; 12] = ["whoosh", "impact", "riser", "uebergang", "klick", "pop", "ding", "kamera", "glitch", "fehler", "atmo", "sonstige"];
/// Music folders are named after the mood.
pub const MOODS: [&str; 9] = ["ruhig", "froehlich", "energisch", "episch", "duester", "spannend", "groovig", "humorvoll", "melancholisch"];

fn one() -> f64 {
    1.0
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    /// The file name without ending: unique, and what Claude uses to refer to the item.
    pub id: String,
    /// Path inside the library, with `/`.
    pub file: String,
    /// `sfx` or `musik`.
    pub kind: String,
    pub category: String,
    pub title: String,
    #[serde(default)]
    pub creator: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub mood: Vec<String>,
    #[serde(default)]
    pub bpm: Option<f64>,
    pub duration: f64,
    #[serde(default)]
    pub channels: u32,
    /// Integrated loudness in LUFS, `None` where the sound is too short to measure.
    #[serde(default)]
    pub lufs: Option<f64>,
    /// True peak in dBFS.
    #[serde(default)]
    pub peak: Option<f64>,
    /// Volume that brings the item to a sensible level next to speech.
    #[serde(default = "one")]
    pub gain: f64,
    /// `cc0`, `cc-by-4.0`, `cc-by-3.0` or `eigene`.
    pub license: String,
    /// The line that has to be shown with it, if the license asks for one.
    #[serde(default)]
    pub credit: Option<String>,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub url: String,
    /// 0 to 100, from the measurements; see `quality`.
    #[serde(default)]
    pub quality: u32,
    #[serde(default)]
    pub issues: Vec<String>,
    /// -1, 0 or 1, set by the person.
    #[serde(default)]
    pub rating: i32,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    items: Vec<Item>,
}

pub fn root() -> PathBuf {
    let base = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default();
    PathBuf::from(base).join(".vvps").join("library")
}

fn index_file() -> PathBuf {
    root().join("index.json")
}

fn load() -> Index {
    std::fs::read_to_string(index_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(index: &Index) -> Result<(), String> {
    std::fs::create_dir_all(root()).map_err(|e| e.to_string())?;
    let tmp = root().join("index.json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(index).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, index_file()).map_err(|e| e.to_string())
}

/// The folders that always exist, so there is somewhere to put things.
pub fn ensure_folders() {
    for category in SFX {
        let _ = std::fs::create_dir_all(root().join("sfx").join(category));
    }
    for mood in MOODS {
        let _ = std::fs::create_dir_all(root().join("musik").join(mood));
    }
    let _ = std::fs::create_dir_all(root().join("eigene"));
}

// ---------------------------------------------------------------- names

/// Lower case, ASCII, words joined by hyphens.
pub fn slug(text: &str, max: usize) -> String {
    let mut out = String::new();
    for c in text.chars() {
        let mapped: &str = match c {
            'ä' | 'Ä' => "ae",
            'ö' | 'Ö' => "oe",
            'ü' | 'Ü' => "ue",
            'ß' => "ss",
            _ => "",
        };
        if !mapped.is_empty() {
            out.push_str(mapped);
        } else if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-');
    trimmed.chars().take(max).collect::<String>().trim_matches('-').to_string()
}

fn license_short(license: &str) -> &str {
    match license {
        "cc0" => "cc0",
        "cc-by-4.0" => "ccby4",
        "cc-by-3.0" => "ccby3",
        _ => "eigene",
    }
}

/// The name a file gets in the library, without ending.
pub fn file_stem(category: &str, title: &str, duration: f64, license: &str, source: &str, reference: &str) -> String {
    let title = slug(title, 40);
    let reference = slug(reference, 16);
    let mut parts = vec![category.to_string(), if title.is_empty() { "ohne-titel".into() } else { title }, format!("{:.1}s", duration), license_short(license).into()];
    let origin = format!("{source}{reference}");
    if !origin.is_empty() {
        parts.push(origin);
    }
    parts.join("_")
}

pub fn license_name(license: &str) -> &'static str {
    match license {
        "cc0" => "CC0 (gemeinfrei)",
        "cc-by-4.0" => "CC BY 4.0 (Namensnennung)",
        "cc-by-3.0" => "CC BY 3.0 (Namensnennung)",
        _ => "eigene Datei",
    }
}

// ---------------------------------------------------------------- words

fn fold(text: &str) -> String {
    text.to_lowercase().replace('ä', "ae").replace('ö', "oe").replace('ü', "ue").replace('ß', "ss")
}

/// Words that mean the same for a search; the first is what the library calls it.
const SYNONYMS: &[&[&str]] = &[
    &["whoosh", "wusch", "swoosh", "swish", "schwenk", "swipe"],
    &["impact", "einschlag", "treffer", "hit", "boom", "wumms", "bang", "thump"],
    &["riser", "aufbau", "buildup", "spannungsaufbau", "tension"],
    &["uebergang", "transition", "ubergang"],
    &["klick", "click", "ui", "taste", "button"],
    &["pop", "plopp", "blase"],
    &["ding", "glocke", "bell", "chime", "benachrichtigung", "notification", "erfolg", "success"],
    &["kamera", "camera", "shutter", "blitz", "flash", "foto"],
    &["glitch", "stoerung", "digital", "fehlerbild"],
    &["fehler", "error", "falsch", "wrong"],
    &["atmo", "atmosphaere", "ambience", "ambient", "hintergrund"],
    &["ruhig", "calm", "calming", "relaxed", "chill", "lofi", "entspannt", "sanft"],
    &["froehlich", "bright", "bouncy", "uplifting", "happy", "heiter", "fröhlich", "positiv"],
    &["energisch", "driving", "action", "upbeat", "energy", "treibend", "aggressive", "intense", "schnell"],
    &["episch", "epic", "cinematic", "trailer", "filmisch", "kino"],
    &["duester", "dark", "eerie", "horror", "unheimlich", "dunkel", "düster", "unnerving"],
    &["spannend", "suspenseful", "mysterious", "spannung", "geheimnisvoll", "thriller"],
    &["groovig", "grooving", "groove", "funk"],
    &["humorvoll", "humorous", "lustig", "funny", "komisch"],
    &["melancholisch", "somber", "traurig", "sad", "wehmuetig"],
    &["mystisch", "mystical", "magisch", "magic"],
];

fn expand(token: &str) -> Vec<String> {
    let t = fold(token);
    for group in SYNONYMS {
        if group.iter().any(|w| fold(w) == t) {
            return group.iter().map(|w| fold(w)).collect();
        }
    }
    vec![t]
}

/// How well one word of the query fits a field, 0 if not at all.
fn word_fit(words: &[String], field: &str, weight: f64) -> f64 {
    let folded = fold(field);
    let hit = words.iter().any(|w| {
        folded.split(|c: char| !c.is_alphanumeric()).any(|f| f == w || (w.len() >= 3 && f.starts_with(w.as_str())))
    });
    if hit { weight } else { 0.0 }
}

#[derive(Default, Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Query {
    pub query: String,
    pub kind: Option<String>,
    pub category: Option<String>,
    pub mood: Option<String>,
    pub min_seconds: Option<f64>,
    pub max_seconds: Option<f64>,
    pub bpm_min: Option<f64>,
    pub bpm_max: Option<f64>,
    /// Only items that need no credit.
    pub only_cc0: bool,
    pub limit: Option<usize>,
}

fn score(item: &Item, query: &Query) -> Option<f64> {
    if query.kind.as_deref().is_some_and(|k| !k.is_empty() && k != item.kind) {
        return None;
    }
    if query.category.as_deref().is_some_and(|c| !c.is_empty() && fold(c) != item.category) {
        return None;
    }
    if let Some(mood) = query.mood.as_deref().filter(|m| !m.is_empty()) {
        let wanted = expand(mood);
        if !item.mood.iter().any(|m| wanted.contains(&fold(m))) && !wanted.contains(&item.category) {
            return None;
        }
    }
    if query.min_seconds.is_some_and(|m| item.duration < m) || query.max_seconds.is_some_and(|m| item.duration > m) {
        return None;
    }
    if query.bpm_min.is_some_and(|m| item.bpm.is_none_or(|b| b < m)) || query.bpm_max.is_some_and(|m| item.bpm.is_none_or(|b| b > m)) {
        return None;
    }
    if query.only_cc0 && item.license != "cc0" && item.license != "eigene" {
        return None;
    }
    let mut total = 0.0;
    for token in query.query.split_whitespace() {
        let words = expand(token);
        let fit = word_fit(&words, &item.category, 3.0)
            .max(word_fit(&words, &item.mood.join(" "), 3.0))
            .max(word_fit(&words, &item.tags.join(" "), 2.5))
            .max(word_fit(&words, &item.title, 2.0))
            .max(word_fit(&words, &item.creator, 1.0))
            .max(word_fit(&words, &item.id, 0.5));
        total += fit;
    }
    // Every word helps but none is a must: a query with one odd word still finds what fits the others.
    if total == 0.0 && !query.query.trim().is_empty() {
        return None;
    }
    // Better sounds first, and what the person liked.
    Some(total + f64::from(item.quality) / 25.0 + f64::from(item.rating) * 3.0)
}

pub fn search(query: &Query) -> Vec<Item> {
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    let mut found: Vec<(f64, Item)> = load().items.into_iter().filter_map(|i| score(&i, query).map(|s| (s, i))).collect();
    found.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    found.into_iter().take(query.limit.unwrap_or(20).clamp(1, 100)).map(|(_, i)| i).collect()
}

pub fn find(id: &str) -> Option<Item> {
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    load().items.into_iter().find(|i| i.id == id)
}

pub fn path_of(item: &Item) -> PathBuf {
    root().join(&item.file)
}

pub fn rate(id: &str, rating: i32) -> Result<(), String> {
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    let mut index = load();
    index.items.iter_mut().find(|i| i.id == id).ok_or_else(|| format!("{id} gibt es in der Bibliothek nicht"))?.rating = rating.clamp(-1, 1);
    save(&index)
}

// ---------------------------------------------------------------- measuring

#[derive(Debug, Clone, PartialEq)]
pub struct Analysis {
    pub duration: f64,
    pub channels: u32,
    pub lufs: Option<f64>,
    pub peak: Option<f64>,
    pub lead_silence: f64,
    pub tail_silence: f64,
    /// Longest quiet stretch inside, in seconds.
    pub longest_gap: f64,
}

fn number_after(line: &str, label: &str) -> Option<f64> {
    line.split(label).nth(1)?.split_whitespace().next()?.parse().ok()
}

/// Reads what ffmpeg printed about loudness and silence.
pub fn parse_analysis(log: &str, duration: f64, channels: u32) -> Analysis {
    let after_summary: &str = log.rfind("Summary:").map_or(log, |i| &log[i..]);
    let lufs = after_summary.lines().find_map(|l| l.trim().strip_prefix("I:").and_then(|r| r.split_whitespace().next()?.parse::<f64>().ok())).filter(|v| *v > -69.0);
    let peak = after_summary
        .split("True peak:")
        .nth(1)
        .and_then(|part| part.lines().find_map(|l| l.trim().strip_prefix("Peak:").and_then(|r| r.split_whitespace().next()?.parse::<f64>().ok())))
        .filter(|v| v.is_finite());
    let mut gaps: Vec<(f64, f64)> = Vec::new();
    let mut open: Option<f64> = None;
    for line in log.lines() {
        if let Some(start) = number_after(line, "silence_start:") {
            open = Some(start);
        } else if let Some(end) = number_after(line, "silence_end:") {
            if let Some(start) = open.take() {
                gaps.push((start.max(0.0), end));
            }
        }
    }
    if let Some(start) = open {
        gaps.push((start.max(0.0), duration));
    }
    let lead = gaps.first().filter(|g| g.0 < 0.05).map_or(0.0, |g| g.1);
    let tail = gaps.last().filter(|g| duration - g.1 < 0.05).map_or(0.0, |g| duration - g.0);
    let longest = gaps.iter().filter(|g| g.0 >= 0.05 && duration - g.1 >= 0.05).map(|g| g.1 - g.0).fold(0.0, f64::max);
    Analysis { duration, channels, lufs, peak, lead_silence: lead, tail_silence: tail, longest_gap: longest }
}

pub fn analyse(path: &Path) -> Result<Analysis, String> {
    let mut probe = tool("ffprobe");
    probe.args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels:format=duration", "-of", "json"]).arg(path);
    let json: Value = serde_json::from_slice(&run(probe)?).map_err(|e| e.to_string())?;
    let duration = json["format"]["duration"].as_str().and_then(|d| d.parse().ok()).ok_or("keine Tonspur")?;
    let channels = json["streams"][0]["channels"].as_u64().unwrap_or(1) as u32;
    let mut command = tool("ffmpeg");
    command.args(["-hide_banner", "-nostats", "-i"]).arg(path);
    command.args(["-vn", "-af", "ebur128=peak=true,silencedetect=n=-50dB:d=0.08", "-f", "null", "-"]);
    let output = command.output().map_err(|e| format!("ffmpeg: {e}"))?;
    if !output.status.success() {
        return Err("die Datei lässt sich nicht lesen".into());
    }
    Ok(parse_analysis(&String::from_utf8_lossy(&output.stderr), duration, channels))
}

/// A score from 0 to 100 and what is wrong. Nobody listens here: this catches what can be measured
/// (clipping, silence, length, loudness); the ratings of the person do the rest.
pub fn quality(kind: &str, a: &Analysis) -> (u32, Vec<String>) {
    let mut score: i32 = 100;
    let mut issues = Vec::new();
    let mut mark = |cost: i32, text: &str| {
        score -= cost;
        issues.push(text.to_string());
    };
    if a.peak.is_some_and(|p| p > -0.1) && a.lufs.is_some_and(|l| l > -9.0) {
        mark(30, "übersteuert");
    }
    if kind == "sfx" {
        if a.duration < 0.08 {
            mark(40, "zu kurz");
        }
        if a.duration > 20.0 {
            mark(25, "für einen Effekt sehr lang");
        }
        if a.lead_silence > 0.25 {
            mark(15, "Stille am Anfang");
        }
        if a.tail_silence > 1.5 {
            mark(10, "lange Stille am Ende");
        }
        if a.lufs.is_some_and(|l| l < -40.0) {
            mark(15, "sehr leise");
        }
    } else {
        if a.duration < 20.0 {
            mark(35, "als Musik zu kurz");
        }
        if a.channels < 2 {
            mark(8, "nur mono");
        }
        if a.lead_silence > 1.0 {
            mark(10, "Stille am Anfang");
        }
        if a.longest_gap > 2.0 {
            mark(20, "Pause mitten im Stück");
        }
        if a.lufs.is_some_and(|l| l < -32.0) {
            mark(15, "sehr leise");
        }
        if a.lufs.is_some_and(|l| l > -9.0) {
            mark(10, "extrem laut gemastert");
        }
    }
    (score.clamp(0, 100) as u32, issues)
}

/// The volume to give a clip so music sits under speech and effects are present but not shouting.
pub fn gain_for(kind: &str, lufs: Option<f64>) -> f64 {
    let Some(l) = lufs else { return 1.0 };
    let target = if kind == "musik" { -24.0 } else { -18.0 };
    (10f64.powf((target - l) / 20.0)).clamp(0.1, 2.0).mul_add(100.0, 0.0).round() / 100.0
}

// ---------------------------------------------------------------- indexing

fn mood_of(feel: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in feel.split([',', ' ']).filter(|w| !w.is_empty()) {
        let key = match fold(word).as_str() {
            "calming" | "relaxed" => "ruhig",
            "bright" | "bouncy" | "uplifting" => "froehlich",
            "driving" | "action" | "aggressive" | "intense" => "energisch",
            "epic" => "episch",
            "dark" | "eerie" | "unnerving" => "duester",
            "suspenseful" | "mysterious" => "spannend",
            "grooving" => "groovig",
            "humorous" => "humorvoll",
            "somber" => "melancholisch",
            "mystical" => "mystisch",
            _ => continue,
        };
        if !out.iter().any(|m| m == key) {
            out.push(key.into());
        }
    }
    out
}

/// The sort of effect from words in its title and tags.
pub fn sfx_category(text: &str) -> &'static str {
    let t = fold(text);
    let has = |words: &[&str]| words.iter().any(|w| t.contains(w));
    if has(&["riser", "buildup", "build-up", "build up", "tension", "crescendo"]) {
        "riser"
    } else if has(&["whoosh", "swoosh", "swish", "swipe", "woosh", "whip"]) {
        if has(&["transition"]) { "uebergang" } else { "whoosh" }
    } else if has(&["transition"]) {
        "uebergang"
    } else if has(&["impact", "boom", "hit", "slam", "thud", "punch", "stinger", "bang"]) {
        "impact"
    } else if has(&["glitch", "digital error", "static"]) {
        "glitch"
    } else if has(&["shutter", "camera", "flash"]) {
        "kamera"
    } else if has(&["error", "wrong", "fail", "buzzer"]) {
        "fehler"
    } else if has(&["click", "tap", "button", "ui ", "interface", "typing", "key"]) {
        "klick"
    } else if has(&["pop", "bubble", "plop"]) {
        "pop"
    } else if has(&["ding", "bell", "chime", "notification", "success", "win", "coin"]) {
        "ding"
    } else if has(&["ambience", "ambient", "atmosphere", "room tone", "drone", "wind", "rain"]) {
        "atmo"
    } else {
        "sonstige"
    }
}

fn audio_file(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| AUDIO.contains(&e.to_ascii_lowercase().as_str()))
}

fn walk(folder: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk(&path, out);
        } else if audio_file(&path) {
            out.push(path);
        }
    }
}

fn relative(path: &Path) -> String {
    path.strip_prefix(root()).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

/// An item for a file that nothing is known about: kind and sort from its folder and name.
fn item_for(path: &Path) -> Result<Item, String> {
    let a = analyse(path)?;
    let rel = relative(path);
    let parts: Vec<&str> = rel.split('/').collect();
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("datei").to_string();
    let kind = match parts.first() {
        Some(&"musik") => "musik",
        Some(&"sfx") => "sfx",
        _ if a.duration >= 25.0 => "musik",
        _ => "sfx",
    };
    let category = match (kind, parts.get(1).filter(|_| parts.len() > 2)) {
        ("sfx", Some(c)) if SFX.contains(c) => c.to_string(),
        ("musik", Some(c)) if MOODS.contains(c) => c.to_string(),
        ("sfx", _) => sfx_category(&stem).to_string(),
        _ => "eigene".to_string(),
    };
    let (quality, issues) = quality(kind, &a);
    let mood = if kind == "musik" && MOODS.contains(&category.as_str()) { vec![category.clone()] } else { Vec::new() };
    Ok(Item {
        id: stem.clone(),
        file: rel,
        kind: kind.into(),
        category,
        title: stem.replace(['_', '-'], " "),
        creator: String::new(),
        tags: stem.split(['_', '-', ' ']).filter(|w| w.len() > 2).map(str::to_lowercase).collect(),
        mood,
        bpm: None,
        duration: (a.duration * 100.0).round() / 100.0,
        channels: a.channels,
        lufs: a.lufs,
        peak: a.peak,
        gain: gain_for(kind, a.lufs),
        license: "eigene".into(),
        credit: None,
        source: "eigene".into(),
        url: String::new(),
        quality,
        issues,
        rating: 0,
    })
}

/// Takes in new files and forgets the ones that are gone. Returns how many were added and removed.
pub fn scan() -> Result<(usize, usize), String> {
    ensure_folders();
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    let mut index = load();
    let mut files = Vec::new();
    walk(&root(), &mut files);
    let before = index.items.len();
    index.items.retain(|i| root().join(&i.file).is_file());
    let removed = before - index.items.len();
    let mut added = 0;
    for path in files {
        let rel = relative(&path);
        if index.items.iter().any(|i| i.file == rel) {
            continue;
        }
        let mut item = item_for(&path)?;
        // Two files with the same name in different folders stay apart.
        while index.items.iter().any(|i| i.id == item.id) {
            item.id.push_str("-2");
        }
        index.items.push(item);
        added += 1;
    }
    if added + removed > 0 {
        save(&index)?;
    }
    Ok((added, removed))
}

/// Everything that is needed to put a downloaded file into the library.
#[derive(Clone, Debug, Default)]
pub struct Incoming {
    pub kind: String,
    pub category: String,
    pub title: String,
    pub creator: String,
    pub tags: Vec<String>,
    pub mood: Vec<String>,
    pub bpm: Option<f64>,
    pub license: String,
    pub credit: Option<String>,
    pub source: String,
    pub reference: String,
    pub url: String,
}

/// Measures a downloaded file, gives it its name and folder, and enters it. Files that fail the quality
/// bar are refused unless `force` is set.
pub fn take_in(file: &Path, incoming: &Incoming, force: bool) -> Result<Item, String> {
    let a = analyse(file)?;
    let (quality, issues) = quality(&incoming.kind, &a);
    if quality < 55 && !force {
        let _ = std::fs::remove_file(file);
        return Err(format!("zu schlechte Qualität ({quality}/100): {}", issues.join(", ")));
    }
    let category = if incoming.category.is_empty() { "sonstige".to_string() } else { incoming.category.clone() };
    let stem = file_stem(&category, &incoming.title, a.duration, &incoming.license, &incoming.source, &incoming.reference);
    let ending = file.extension().and_then(|e| e.to_str()).unwrap_or("mp3").to_ascii_lowercase();
    let folder = root().join(&incoming.kind).join(&category);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let target = folder.join(format!("{stem}.{ending}"));
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    let mut index = load();
    if let Some(known) = index.items.iter().find(|i| i.id == stem) {
        let _ = std::fs::remove_file(file);
        return Ok(known.clone());
    }
    std::fs::rename(file, &target).or_else(|_| std::fs::copy(file, &target).map(|_| ()).and_then(|()| std::fs::remove_file(file))).map_err(|e| e.to_string())?;
    let item = Item {
        id: stem,
        file: relative(&target),
        kind: incoming.kind.clone(),
        category,
        title: incoming.title.clone(),
        creator: incoming.creator.clone(),
        tags: incoming.tags.clone(),
        mood: incoming.mood.clone(),
        bpm: incoming.bpm,
        duration: (a.duration * 100.0).round() / 100.0,
        channels: a.channels,
        lufs: a.lufs,
        peak: a.peak,
        gain: gain_for(&incoming.kind, a.lufs),
        license: incoming.license.clone(),
        credit: incoming.credit.clone(),
        source: incoming.source.clone(),
        url: incoming.url.clone(),
        quality,
        issues,
        rating: 0,
    };
    index.items.push(item.clone());
    save(&index)?;
    Ok(item)
}

// ---------------------------------------------------------------- online

fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn get_json(url: &str) -> Result<Value, String> {
    let mut command = tool("curl");
    // A plain client name: nothing about the person goes along.
    command.args(["-sSL", "--fail", "--max-time", "25", "-A", "VVPS"]).arg(url);
    let bytes = run(command).map_err(|_| "Der Dienst antwortet nicht, ist das Internet erreichbar?".to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| format!("unerwartete Antwort: {e}"))
}

fn download_to(url: &str, out: &Path) -> Result<(), String> {
    std::fs::create_dir_all(out.parent().ok_or("kein Ordner")?).map_err(|e| e.to_string())?;
    let partial = out.with_extension("part");
    let mut command = tool("curl");
    // Files come from the authors' own servers, some of which turn away unknown client names.
    command.args(["-sSL", "--fail", "--retry", "2", "--max-time", "300", "--max-filesize", "150000000", "-o"]).arg(&partial).arg(url);
    if let Err(e) = run(command) {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("Herunterladen fehlgeschlagen: {e}"));
    }
    std::fs::rename(partial, out).map_err(|e| e.to_string())
}

/// The license as the library writes it, from Openverse's wording.
fn license_of(code: &str, version: &str) -> Option<String> {
    match (code, version) {
        ("cc0", _) | ("pdm", _) => Some("cc0".into()),
        ("by", v) if v.starts_with('4') => Some("cc-by-4.0".into()),
        ("by", v) if v.starts_with('3') => Some("cc-by-3.0".into()),
        _ => None,
    }
}

fn online_item(x: &Value) -> Option<Value> {
    let license = license_of(x["license"].as_str()?, x["license_version"].as_str().unwrap_or(""))?;
    Some(json!({
        "id": x["id"],
        "title": x["title"],
        "creator": x["creator"],
        "license": license,
        "seconds": (x["duration"].as_f64().unwrap_or(0.0) / 100.0).round() / 10.0,
        "megabytes": (x["filesize"].as_f64().unwrap_or(0.0) / 1e5).round() / 10.0,
        "source": x["source"],
        "tags": x["tags"].as_array().map(|t| t.iter().filter_map(|t| t["name"].as_str()).take(8).collect::<Vec<_>>()).unwrap_or_default(),
        "page": x["foreign_landing_url"],
    }))
}

/// Searches Openverse for audio that may be used freely. `only_cc0` leaves out the ones that need a credit.
pub fn search_online(query: &str, kind: &str, only_cc0: bool, limit: usize) -> Result<Vec<Value>, String> {
    let license = if only_cc0 { "cc0" } else { "cc0,by" };
    let length = if kind == "musik" { "&length=medium,long" } else { "&length=shortest,short" };
    let url = format!("https://api.openverse.org/v1/audio/?q={}&license={license}{length}&page_size={}&format=json", encode(query), limit.clamp(1, 30));
    let found = get_json(&url)?;
    Ok(found["results"].as_array().map(|r| r.iter().filter_map(online_item).collect()).unwrap_or_default())
}

/// Loads one Openverse result into the library.
pub fn fetch_online(id: &str, kind: &str, category: &str, force: bool) -> Result<Item, String> {
    if !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("ungültige Kennung".into());
    }
    let x = get_json(&format!("https://api.openverse.org/v1/audio/{id}/?format=json"))?;
    let license = license_of(x["license"].as_str().unwrap_or(""), x["license_version"].as_str().unwrap_or(""))
        .ok_or("diese Lizenz erlaubt die freie Verwendung nicht")?;
    let url = x["url"].as_str().ok_or("keine Datei")?;
    let title = x["title"].as_str().unwrap_or("ohne Titel").to_string();
    let tags: Vec<String> = x["tags"].as_array().map(|t| t.iter().filter_map(|t| t["name"].as_str().map(fold)).collect()).unwrap_or_default();
    let kind = if kind == "musik" { "musik" } else { "sfx" };
    let category = if !category.is_empty() {
        category.to_string()
    } else if kind == "musik" {
        let guess = mood_of(&tags.join(" "));
        guess.first().cloned().unwrap_or_else(|| "ruhig".into())
    } else {
        sfx_category(&format!("{title} {}", tags.join(" "))).to_string()
    };
    let ending = url.rsplit('.').next().filter(|e| e.len() <= 4).unwrap_or("mp3");
    let temp = root().join("_laden").join(format!("{}.{ending}", slug(id, 40)));
    download_to(url, &temp)?;
    let credit = (license != "cc0").then(|| x["attribution"].as_str().map(String::from)).flatten();
    take_in(
        &temp,
        &Incoming {
            kind: kind.into(),
            category: category.clone(),
            title,
            creator: x["creator"].as_str().unwrap_or("").into(),
            mood: if kind == "musik" { vec![category] } else { Vec::new() },
            tags,
            license,
            credit,
            source: "ov".into(),
            reference: id.chars().take(8).collect(),
            url: x["foreign_landing_url"].as_str().unwrap_or("").into(),
            ..Incoming::default()
        },
        force,
    )
}

/// A web address that points at the open internet, not at this computer or the home network.
fn public_https(url: &str) -> Result<(), String> {
    let rest = url.strip_prefix("https://").ok_or("nur https-Adressen")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default().split('@').next_back().unwrap_or_default();
    let name = host.split(':').next().unwrap_or_default().to_lowercase();
    let private = name.is_empty()
        || name == "localhost"
        || name.ends_with(".local")
        || name.ends_with(".internal")
        || name.starts_with("127.")
        || name.starts_with("10.")
        || name.starts_with("192.168.")
        || name.starts_with("169.254.")
        || name.starts_with("0.")
        || name.starts_with('[');
    if private { Err("keine öffentliche Adresse".into()) } else { Ok(()) }
}

/// Takes a sound from any page that offers it freely (found by searching the web) into the library.
/// Only CC0 and CC BY, and the page where the license can be read has to be named.
#[allow(clippy::too_many_arguments)]
pub fn fetch_url(url: &str, kind: &str, category: &str, title: &str, creator: &str, license: &str, page: &str, credit: &str) -> Result<Item, String> {
    public_https(url)?;
    public_https(page)?;
    let license = match license.to_lowercase().replace([' ', '_'], "-").as_str() {
        "cc0" | "cc0-1.0" | "pdm" | "public-domain" => "cc0",
        "cc-by-4.0" | "by-4.0" | "cc-by4.0" | "by" => "cc-by-4.0",
        "cc-by-3.0" | "by-3.0" | "cc-by3.0" => "cc-by-3.0",
        _ => return Err("Lizenz: nur cc0, cc-by-4.0 oder cc-by-3.0 (nichts mit NC, ND, SA oder eigenen Bedingungen)".into()),
    }
    .to_string();
    let title = title.trim();
    if title.is_empty() {
        return Err("title fehlt".into());
    }
    if license != "cc0" && creator.trim().is_empty() {
        return Err("creator fehlt (bei CC BY muss der Urheber genannt werden)".into());
    }
    let path_part = url.split(['?', '#']).next().unwrap_or(url);
    let ending = path_part.rsplit('.').next().map(str::to_lowercase).filter(|e| AUDIO.contains(&e.as_str()));
    let Some(ending) = ending else { return Err("die Adresse führt nicht zu einer Audiodatei (mp3, wav, flac, ogg, m4a, aac, opus); Zip-Pakete lässt man den Menschen in den Ordner eigene legen".into()) };
    let kind = if kind == "musik" { "musik" } else { "sfx" };
    let tags: Vec<String> = fold(title).split_whitespace().map(String::from).collect();
    let category = if !category.is_empty() {
        category.to_string()
    } else if kind == "musik" {
        mood_of(&tags.join(" ")).first().cloned().unwrap_or_else(|| "ruhig".into())
    } else {
        sfx_category(title).to_string()
    };
    let reference = format!("{:08x}", url.bytes().fold(0x811c9dc5u32, |h, b| (h ^ b as u32).wrapping_mul(0x01000193)));
    let temp = root().join("_laden").join(format!("web-{reference}.{ending}"));
    download_to(url, &temp)?;
    let credit = if license == "cc0" {
        None
    } else if credit.trim().is_empty() {
        Some(format!("\"{title}\" von {} ({}) {page}", creator.trim(), license_name(&license)))
    } else {
        Some(credit.trim().to_string())
    };
    take_in(
        &temp,
        &Incoming {
            kind: kind.into(),
            category: category.clone(),
            title: title.into(),
            creator: creator.trim().into(),
            mood: if kind == "musik" { vec![category] } else { Vec::new() },
            tags,
            license,
            credit,
            source: "web".into(),
            reference,
            url: page.into(),
            ..Incoming::default()
        },
        false,
    )
}

// ---------------------------------------------------------------- the basic set

/// One entry of the list of files that come with the "Grundstock". The list is in the repository,
/// the files are not: they are fetched from their authors' own sites.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub download: String,
    pub kind: String,
    pub category: String,
    pub title: String,
    #[serde(default)]
    pub creator: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub mood: Vec<String>,
    #[serde(default)]
    pub bpm: Option<f64>,
    pub license: String,
    #[serde(default)]
    pub credit: Option<String>,
    pub source: String,
    pub reference: String,
    pub url: String,
    pub bytes: u64,
}

#[derive(Deserialize)]
struct Manifest {
    items: Vec<Entry>,
}

pub fn manifest() -> Vec<Entry> {
    serde_json::from_str::<Manifest>(MANIFEST).map(|m| m.items).unwrap_or_default()
}

fn entry_id(e: &Entry) -> String {
    // The duration is not known before loading, so what is looked for is the reference in the name.
    format!("{}{}", e.source, slug(&e.reference, 16))
}

fn have(index: &Index, e: &Entry) -> bool {
    let key = entry_id(e);
    index.items.iter().any(|i| i.id.ends_with(&key))
}

/// Entries of the basic set that are not in the library yet.
pub fn missing() -> Vec<Entry> {
    let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
    let index = load();
    manifest().into_iter().filter(|e| !have(&index, e)).collect()
}

/// Loads everything of the basic set that is missing, four files at a time (the sites hand out
/// single files slowly). One broken file does not stop the rest.
pub fn install(progress: &(dyn Fn(f64) + Sync)) -> Result<String, String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    ensure_folders();
    let todo = missing();
    let total = todo.len().max(1) as f64;
    let next = AtomicUsize::new(0);
    let finished = AtomicUsize::new(0);
    let failed: Mutex<Vec<String>> = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| loop {
                let n = next.fetch_add(1, Ordering::SeqCst);
                let Some(entry) = todo.get(n) else { break };
                let ending = entry.download.rsplit('.').next().filter(|e| e.len() <= 4).unwrap_or("mp3");
                let temp = root().join("_laden").join(format!("{}.{ending}", slug(&entry.reference, 40)));
                let result = download_to(&entry.download, &temp).and_then(|()| {
                    take_in(
                        &temp,
                        &Incoming {
                            kind: entry.kind.clone(),
                            category: entry.category.clone(),
                            title: entry.title.clone(),
                            creator: entry.creator.clone(),
                            tags: entry.tags.clone(),
                            mood: entry.mood.clone(),
                            bpm: entry.bpm,
                            license: entry.license.clone(),
                            credit: entry.credit.clone(),
                            source: entry.source.clone(),
                            reference: entry.reference.clone(),
                            url: entry.url.clone(),
                        },
                        true,
                    )
                });
                if let Err(e) = result {
                    failed.lock().unwrap_or_else(|p| p.into_inner()).push(format!("{}: {e}", entry.title));
                }
                progress((finished.fetch_add(1, Ordering::SeqCst) + 1) as f64 / total);
            });
        }
    });
    let _ = std::fs::remove_dir_all(root().join("_laden"));
    let failed = failed.into_inner().unwrap_or_else(|p| p.into_inner());
    let done = todo.len() - failed.len();
    Ok(if failed.is_empty() { format!("{done} Dateien geladen") } else { format!("{done} geladen, {} fehlgeschlagen: {}", failed.len(), failed.join("; ")) })
}

pub fn status() -> Value {
    let index = {
        let _guard = INDEX.lock().unwrap_or_else(|p| p.into_inner());
        load()
    };
    let count = |kind: &str| index.items.iter().filter(|i| i.kind == kind).count();
    let missing = missing();
    let mut categories: Vec<Value> = Vec::new();
    for (kind, names) in [("sfx", SFX.as_slice()), ("musik", MOODS.as_slice())] {
        for name in names {
            let n = index.items.iter().filter(|i| i.kind == kind && i.category == *name).count();
            if n > 0 {
                categories.push(json!({"kind": kind, "name": name, "count": n}));
            }
        }
    }
    json!({
        "root": root().display().to_string(),
        "sfx": count("sfx"),
        "musik": count("musik"),
        "categories": categories,
        "missing": missing.len(),
        "missingBytes": missing.iter().map(|e| e.bytes).sum::<u64>(),
        "baseSize": manifest().len(),
    })
}

/// The credit lines for everything in `used` (library file names or media names) that needs one.
pub fn credit_lines(credits: &[String]) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for c in credits {
        if !lines.contains(c) {
            lines.push(c.clone());
        }
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, kind: &str, category: &str, title: &str, mood: &[&str], quality: u32) -> Item {
        Item {
            id: id.into(),
            file: format!("{kind}/{category}/{id}.mp3"),
            kind: kind.into(),
            category: category.into(),
            title: title.into(),
            creator: "x".into(),
            tags: vec![],
            mood: mood.iter().map(|m| m.to_string()).collect(),
            bpm: None,
            duration: 1.0,
            channels: 2,
            lufs: Some(-18.0),
            peak: Some(-3.0),
            gain: 1.0,
            license: "cc0".into(),
            credit: None,
            source: "ov".into(),
            url: String::new(),
            quality,
            issues: vec![],
            rating: 0,
        }
    }

    #[test]
    fn names_tell_what_a_file_is() {
        assert_eq!(slug("Schöner Whoosh – Nr. 3!", 40), "schoener-whoosh-nr-3");
        assert_eq!(file_stem("whoosh", "Deep Whoosh #1", 3.04, "cc0", "ov", "ab12cd34-ef"), "whoosh_deep-whoosh-1_3.0s_cc0_ovab12cd34-ef");
        assert_eq!(file_stem("ruhig", "The Britons", 307.0, "cc-by-4.0", "ic", ""), "ruhig_the-britons_307.0s_ccby4_ic");
    }

    #[test]
    fn search_understands_german_and_english_and_ranks_by_quality_and_rating() {
        let mut a = item("a", "sfx", "whoosh", "Fast swoosh", &[], 90);
        let b = item("b", "sfx", "whoosh", "Slow whoosh", &[], 60);
        let c = item("c", "musik", "ruhig", "Morning", &["ruhig"], 80);
        let d = item("d", "sfx", "impact", "Deep boom", &[], 80);
        let q = |text: &str| Query { query: text.into(), ..Query::default() };
        assert!(score(&a, &q("wusch")).is_some());
        assert!(score(&d, &q("wusch")).is_none());
        assert!(score(&d, &q("einschlag")).is_some());
        assert!(score(&c, &Query { mood: Some("calm".into()), ..Query::default() }).is_some());
        assert!(score(&a, &Query { kind: Some("musik".into()), ..Query::default() }).is_none());
        assert!(score(&a, &q("whoosh")).unwrap() > score(&b, &q("whoosh")).unwrap());
        assert!(score(&a, &q("whoosh podcast")).is_some());
        assert!(score(&a, &q("podcast")).is_none());
        a.rating = -1;
        assert!(score(&a, &q("whoosh")).unwrap() < score(&b, &q("whoosh")).unwrap());
    }

    #[test]
    fn readings_come_out_of_the_ffmpeg_log() {
        let log = "[silencedetect @ 0x1] silence_start: 0\n[silencedetect @ 0x1] silence_end: 0.40 | silence_duration: 0.40\n[silencedetect @ 0x1] silence_start: 5.0\n[silencedetect @ 0x1] silence_end: 8.5 | silence_duration: 3.5\n[silencedetect @ 0x1] silence_start: 9.5\n  Summary:\n\n  Integrated loudness:\n    I:         -17.5 LUFS\n    Threshold: -28.0 LUFS\n\n  True peak:\n    Peak:       -1.2 dBFS\n";
        let a = parse_analysis(log, 10.0, 2);
        assert_eq!(a.lufs, Some(-17.5));
        assert_eq!(a.peak, Some(-1.2));
        assert!((a.lead_silence - 0.4).abs() < 1e-9);
        assert!((a.tail_silence - 0.5).abs() < 1e-9);
        assert!((a.longest_gap - 3.5).abs() < 1e-9);
        assert!(quality("musik", &a).1.contains(&"Pause mitten im Stück".to_string()));
    }

    #[test]
    fn quality_catches_clipping_silence_and_length() {
        let ok = Analysis { duration: 1.0, channels: 2, lufs: Some(-18.0), peak: Some(-2.0), lead_silence: 0.0, tail_silence: 0.0, longest_gap: 0.0 };
        assert_eq!(quality("sfx", &ok).0, 100);
        let bad = Analysis { peak: Some(0.0), lufs: Some(-6.0), lead_silence: 0.6, duration: 0.05, ..ok.clone() };
        let (score, issues) = quality("sfx", &bad);
        assert!(score <= 20 && issues.len() == 3, "{score} {issues:?}");
        assert!(quality("musik", &ok).0 < 70);
    }

    #[test]
    fn gain_brings_loudness_to_the_target_within_limits() {
        assert_eq!(gain_for("musik", Some(-24.0)), 1.0);
        assert_eq!(gain_for("musik", Some(-12.0)), 0.25);
        assert_eq!(gain_for("sfx", Some(-60.0)), 2.0);
        assert_eq!(gain_for("sfx", None), 1.0);
    }

    #[test]
    fn effects_are_sorted_by_their_words() {
        assert_eq!(sfx_category("Deep Whoosh Transition"), "uebergang");
        assert_eq!(sfx_category("Cinematic Riser Wildfire"), "riser");
        assert_eq!(sfx_category("Camera shutter 3"), "kamera");
        assert_eq!(sfx_category("something odd"), "sonstige");
        assert_eq!(mood_of("Bright, Bouncy, Humorous"), vec!["froehlich", "humorvoll"]);
    }

    #[test]
    fn openverse_licenses_are_translated_or_refused() {
        assert_eq!(license_of("cc0", "1.0").as_deref(), Some("cc0"));
        assert_eq!(license_of("by", "4.0").as_deref(), Some("cc-by-4.0"));
        assert_eq!(license_of("by-nc", "4.0"), None);
        assert_eq!(license_of("by-sa", "3.0"), None);
        assert_eq!(encode("a b&ü"), "a%20b%26%C3%BC");
    }

    #[test]
    fn only_public_https_addresses_are_loaded() {
        assert!(public_https("https://ccmixter.org/content/x/y.mp3").is_ok());
        for bad in ["http://ccmixter.org/a.mp3", "https://localhost/a.mp3", "https://127.0.0.1:8080/a", "https://192.168.1.5/a", "https://user@10.0.0.2/a", "file:///C:/a.mp3"] {
            assert!(public_https(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_basic_set_list_is_valid() {
        let list = manifest();
        let mut keys: Vec<String> = list.iter().map(entry_id).collect();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), list.len(), "Kennungen sind nicht eindeutig");
        for e in list {
            assert!(license_of_manifest(&e.license), "{}", e.title);
            assert!(e.download.starts_with("https://"));
            assert!(e.license == "cc0" || e.credit.is_some(), "{} braucht eine Namensnennung", e.title);
        }
    }

    fn license_of_manifest(l: &str) -> bool {
        matches!(l, "cc0" | "cc-by-4.0" | "cc-by-3.0")
    }
}
