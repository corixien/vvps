//! Speech recognition with the official whisper.cpp program, kept in `~/.vvps`.

use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde_json::{json, Value};

use crate::media::{run, tool};
use crate::model::Word;

const ENGINE_URL: &str = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
const ENGINE_SHA256: &str = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
const ENGINE_SIZE: u64 = 9_168_428;
const MODEL_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";

pub struct Model {
    pub id: &'static str,
    pub file: &'static str,
    pub size: u64,
    pub about: &'static str,
}

pub const MODELS: [Model; 2] = [
    Model { id: "small", file: "ggml-small.bin", size: 487_601_967, about: "Gutes Deutsch, auf schwachen Rechnern etwa so lang wie das Video" },
    Model { id: "turbo", file: "ggml-large-v3-turbo-q5_0.bin", size: 574_041_195, about: "Genauer bei Fachbegriffen, etwa fünfmal langsamer" },
];

fn home() -> PathBuf {
    let base = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).unwrap_or_default();
    PathBuf::from(base).join(".vvps")
}

fn engine() -> PathBuf {
    home().join("whisper").join("Release").join("whisper-cli.exe")
}

pub fn model(id: &str) -> Result<&'static Model, String> {
    MODELS.iter().find(|m| m.id == id).ok_or_else(|| format!("Modell {id} gibt es nicht (small oder turbo)"))
}

fn model_path(model: &Model) -> PathBuf {
    home().join("models").join(model.file)
}

fn present(path: &Path, size: u64) -> bool {
    std::fs::metadata(path).is_ok_and(|m| m.len() == size)
}

pub fn status() -> Value {
    json!({
        "engine": engine().is_file(),
        "engineSize": ENGINE_SIZE,
        "engineSource": "github.com/ggml-org/whisper.cpp",
        "models": MODELS.iter().map(|m| json!({
            "id": m.id, "file": m.file, "size": m.size, "about": m.about,
            "installed": present(&model_path(m), m.size),
        })).collect::<Vec<_>>(),
    })
}

/// The model to use: the wanted one if installed, otherwise any installed one.
pub fn installed(wanted: &str) -> Result<&'static Model, String> {
    if !engine().is_file() {
        return Err("Die Spracherkennung ist noch nicht geladen (Fenster: Untertitel → Laden)".into());
    }
    std::iter::once(model(wanted).ok())
        .flatten()
        .chain(MODELS.iter())
        .find(|m| present(&model_path(m), m.size))
        .ok_or_else(|| "Es ist noch kein Sprachmodell geladen (Fenster: Untertitel → Laden)".into())
}

/// Downloads with the `curl` that ships with Windows and reports how far it is.
fn download(url: &str, out: &Path, size: u64, progress: &dyn Fn(f64)) -> Result<(), String> {
    let partial = out.with_extension("part");
    std::fs::create_dir_all(out.parent().ok_or("kein Ordner")?).map_err(|e| e.to_string())?;
    let mut command = tool("curl");
    command.args(["-sSL", "--fail", "--retry", "2", "-o"]).arg(&partial).arg(url);
    let mut child = command.spawn().map_err(|e| format!("curl: {e}"))?;
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                let _ = std::fs::remove_file(&partial);
                return Err("Herunterladen fehlgeschlagen, ist das Internet erreichbar?".into());
            }
            break;
        }
        let done = std::fs::metadata(&partial).map_or(0, |m| m.len());
        progress((done as f64 / size as f64).min(1.0));
        std::thread::sleep(std::time::Duration::from_millis(400));
    }
    if !present(&partial, size) {
        let _ = std::fs::remove_file(&partial);
        return Err("die geladene Datei hat die falsche Größe".into());
    }
    std::fs::rename(partial, out).map_err(|e| e.to_string())
}

/// Loads the program (`engine`) or a model.
pub fn install(item: &str, progress: &dyn Fn(f64)) -> Result<(), String> {
    if item != "engine" {
        let model = model(item)?;
        return download(&format!("{MODEL_URL}{}", model.file), &model_path(model), model.size, progress);
    }
    let folder = home().join("whisper");
    let zip = folder.join("whisper.zip");
    download(ENGINE_URL, &zip, ENGINE_SIZE, progress)?;
    let mut check = tool("certutil");
    check.args(["-hashfile"]).arg(&zip).arg("SHA256");
    let sum = String::from_utf8_lossy(&run(check)?).to_lowercase().replace(' ', "");
    if !sum.contains(ENGINE_SHA256) {
        let _ = std::fs::remove_file(&zip);
        return Err("die Prüfsumme stimmt nicht, nichts wurde entpackt".into());
    }
    // Windows' own tar reads zip files; the one from Git does not.
    let tar = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or("C:\\Windows".into())).join("System32\\tar.exe");
    let mut unpack = tool(&tar.display().to_string());
    unpack.arg("-xf").arg(&zip).arg("-C").arg(&folder);
    run(unpack)?;
    let _ = std::fs::remove_file(zip);
    Ok(())
}

static RUNNING: Mutex<Option<Child>> = Mutex::new(None);
static CANCELLED: AtomicBool = AtomicBool::new(false);
pub const STOPPED: &str = "Spracherkennung abgebrochen";

/// Stops the recognition that is running, if any.
pub fn cancel() {
    CANCELLED.store(true, Ordering::SeqCst);
    if let Some(child) = RUNNING.lock().unwrap_or_else(|p| p.into_inner()).as_mut() {
        let _ = child.kill();
    }
}

/// A new recognition may run again.
pub fn begin() {
    CANCELLED.store(false, Ordering::SeqCst);
}

fn percent(line: &str) -> Option<f64> {
    line.split("progress =").nth(1)?.trim().trim_end_matches('%').trim().parse().ok()
}

/// Sound annotations like `[Musik]` or `(lacht)` are not words.
fn spoken(text: &str) -> bool {
    !text.is_empty() && !text.starts_with(['[', '(', '♪', '*'])
}

fn parse(json: &str) -> Result<Vec<Word>, String> {
    let data: Value = serde_json::from_str(json).map_err(|e| format!("Ergebnis unlesbar: {e}"))?;
    let entries = data["transcription"].as_array().ok_or("Ergebnis unvollständig")?;
    Ok(entries
        .iter()
        .filter_map(|e| {
            let text = e["text"].as_str()?.trim();
            spoken(text).then(|| Word {
                s: e["offsets"]["from"].as_f64().unwrap_or(0.0) / 1000.0,
                e: e["offsets"]["to"].as_f64().unwrap_or(0.0) / 1000.0,
                w: text.to_string(),
            })
        })
        .collect())
}

/// Words with their times for one media file.
/// Samples per second of the sound Whisper reads.
const RATE: f64 = 16_000.0;

/// A piece of the recording that Whisper gets to hear.
#[derive(Debug, PartialEq)]
struct Part {
    /// Where it lies in the shortened sound and in the recording, in seconds.
    short: f64,
    source: f64,
    length: f64,
}

/// Long silences make Whisper's times drift, so only the rest is put together,
/// with a short rest between the pieces.
fn condense(samples: &[u8], silences: &[(f64, f64)]) -> (Vec<u8>, Vec<Part>) {
    let total = (samples.len() / 2) as f64 / RATE;
    let mut ranges = Vec::new();
    let mut from = 0.0;
    for &(a, b) in silences.iter().filter(|(a, b)| b - a >= 0.7) {
        if a + 0.15 > from + 0.05 {
            ranges.push((from, (a + 0.15).min(total)));
        }
        from = (b - 0.15).max(from);
    }
    if total > from + 0.2 {
        ranges.push((from, total));
    }
    let at = |seconds: f64| ((seconds * RATE) as usize * 2).min(samples.len());
    let mut sound = Vec::new();
    let mut parts = Vec::new();
    for (a, b) in ranges {
        parts.push(Part { short: (sound.len() / 2) as f64 / RATE, source: a, length: b - a });
        sound.extend_from_slice(&samples[at(a)..at(b)]);
        sound.resize(sound.len() + (0.2 * RATE) as usize * 2, 0);
    }
    (sound, parts)
}

/// A time in the shortened sound as a time in the recording.
fn source_time(parts: &[Part], time: f64) -> f64 {
    match parts.iter().rev().find(|p| p.short <= time + 1e-6) {
        Some(p) => p.source + (time - p.short).clamp(0.0, p.length),
        None => time,
    }
}

/// The samples of a 16 bit mono WAV file.
fn wav_samples(file: &[u8]) -> Option<&[u8]> {
    let mut at = 12;
    while at + 8 <= file.len() {
        let size = u32::from_le_bytes(file[at + 4..at + 8].try_into().ok()?) as usize;
        if &file[at..at + 4] == b"data" {
            return Some(&file[at + 8..(at + 8).saturating_add(size).min(file.len())]);
        }
        at += 8 + size + size % 2;
    }
    None
}

fn wav(samples: &[u8]) -> Vec<u8> {
    let rate = RATE as u32;
    let mut out = Vec::with_capacity(samples.len() + 44);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + samples.len() as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    // PCM, one channel.
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(samples.len() as u32).to_le_bytes());
    out.extend_from_slice(samples);
    out
}

/// Whisper stretches words into the silence around them. Each word keeps the
/// longest part of its time in which something can be heard.
pub fn align(mut words: Vec<Word>, silences: &[(f64, f64)]) -> Vec<Word> {
    let mut floor = 0.0_f64;
    for word in &mut words {
        let mut best: Option<(f64, f64)> = None;
        let mut at = word.s;
        let mut keep = |from: f64, to: f64| {
            if to - from > best.map_or(0.02, |(a, b)| b - a) {
                best = Some((from, to));
            }
        };
        for &(from, to) in silences.iter().filter(|(a, b)| *b > word.s && *a < word.e) {
            keep(at, from.min(word.e));
            at = at.max(to);
        }
        keep(at, word.e);
        // Heard nowhere: it was said right after the silence.
        let (s, e) = best.unwrap_or_else(|| (at, at + 0.2));
        word.s = s.max(floor);
        word.e = e.max(word.s + 0.05);
        floor = word.e;
    }
    // The last word of a sentence is sometimes heard after the pause that follows
    // it. Nobody waits long before just that word, so it goes back.
    let ends = |w: &Word| w.w.ends_with(['.', '!', '?', '\u{2026}']);
    for i in 1..words.len() {
        let (end, open) = (words[i - 1].e, !ends(&words[i - 1]));
        if open && ends(&words[i]) && words[i].s - end >= 0.7 {
            let length = (words[i].e - words[i].s).min(0.4);
            words[i].s = end;
            words[i].e = end + length;
        }
    }
    words
}

pub fn transcribe(
    source: &str,
    work: &Path,
    model: &Model,
    language: &str,
    vocabulary: &str,
    silences: &[(f64, f64)],
    progress: &dyn Fn(f64),
) -> Result<Vec<Word>, String> {
    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    let mut extract = tool("ffmpeg");
    extract.current_dir(work);
    extract.args(["-v", "error", "-y", "-i", source, "-vn", "-ac", "1", "-ar", "16000", "speech.wav"]);
    run(extract)?;
    let wave = work.join("speech.wav");
    let file = std::fs::read(&wave).map_err(|e| e.to_string())?;
    let (sound, parts) = condense(wav_samples(&file).ok_or("Tonspur unlesbar")?, silences);
    if parts.is_empty() {
        return Ok(Vec::new());
    }
    std::fs::write(&wave, wav(&sound)).map_err(|e| e.to_string())?;
    let language = if language.len() == 2 && language.chars().all(|c| c.is_ascii_lowercase()) { language } else { "auto" };
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().div_ceil(2).max(2));
    let mut command = tool(&engine().display().to_string());
    // Run in the work folder with plain names, so no path can confuse the program.
    command.current_dir(work);
    command.arg("-m").arg(model_path(model));
    command.args(["-f", "speech.wav", "-l", language, "-t", &threads.to_string()]);
    command.args(["-ml", "1", "-sow", "-oj", "-of", "speech", "-pp"]);
    if !vocabulary.trim().is_empty() {
        command.args(["--prompt", &vocabulary.chars().take(800).collect::<String>()]);
    }
    command.stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| format!("Whisper lässt sich nicht starten: {e}"))?;
    let errors = child.stderr.take();
    // Kept where `cancel` can reach it while this thread reads what Whisper says.
    *RUNNING.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);
    let mut tail = String::new();
    if let Some(errors) = errors {
        for line in BufReader::new(errors).lines().map_while(Result::ok) {
            match percent(&line) {
                Some(p) => progress(p / 100.0),
                None => tail = line,
            }
        }
    }
    let finished = RUNNING.lock().unwrap_or_else(|p| p.into_inner()).take();
    let ok = match finished {
        Some(mut child) => child.wait().map_err(|e| e.to_string())?.success(),
        None => false,
    };
    if CANCELLED.load(Ordering::SeqCst) {
        return Err(STOPPED.into());
    }
    if !ok {
        return Err(format!("Spracherkennung fehlgeschlagen: {tail}"));
    }
    let bytes = std::fs::read(work.join("speech.json")).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(work.join("speech.wav"));
    let _ = std::fs::remove_file(work.join("speech.json"));
    let mut words = parse(&String::from_utf8_lossy(&bytes))?;
    for word in &mut words {
        word.s = source_time(&parts, word.s);
        word.e = source_time(&parts, word.e).max(word.s);
    }
    Ok(align(words, silences))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silences_are_left_out_and_times_mapped_back() {
        let file = wav(&vec![1u8; 10 * 16_000 * 2]);
        let (sound, parts) = condense(wav_samples(&file).unwrap(), &[(2.0, 6.0), (7.0, 7.4)]);
        assert_eq!(parts.len(), 2);
        // 0 to 2.15 and 5.85 to 10, each followed by a fifth of a second.
        assert!(((sound.len() / 2) as f64 / RATE - 6.7).abs() < 0.01);
        assert!((source_time(&parts, 1.0) - 1.0).abs() < 1e-3);
        assert!((source_time(&parts, 2.35) - 5.85).abs() < 1e-3);
        assert!((source_time(&parts, 3.35) - 6.85).abs() < 1e-3);
        // Inside the inserted rest: the end of the piece before it.
        assert!((source_time(&parts, 2.25) - 2.15).abs() < 1e-3);
    }

    #[test]
    fn a_sentence_keeps_its_last_word() {
        let word = |s, e, w: &str| Word { s, e, w: w.into() };
        let got = align(vec![word(1.0, 1.4, "eigenen"), word(4.0, 4.2, "Shader."), word(4.3, 4.6, "Dann")], &[]);
        assert!((got[1].s - 1.4).abs() < 1e-9 && (got[1].e - 1.6).abs() < 1e-9);
        assert_eq!(got[2].s, 4.3);
    }

    #[test]
    fn words_leave_the_silence() {
        let word = |s, e| Word { s, e, w: "x".into() };
        let got = align(vec![word(1.0, 4.0), word(4.0, 5.2), word(5.3, 5.5)], &[(2.2, 4.7)]);
        let times: Vec<(f64, f64)> = got.iter().map(|w| (w.s, w.e)).collect();
        assert_eq!(times, [(1.0, 2.2), (4.7, 5.2), (5.3, 5.5)]);
    }

    #[test]
    fn reads_words_and_skips_noises() {
        let words = parse(r#"{"transcription":[
            {"offsets":{"from":0,"to":500},"text":" Hallo"},
            {"offsets":{"from":500,"to":900},"text":" [Musik]"},
            {"offsets":{"from":900,"to":1200},"text":""}]}"#)
        .unwrap();
        assert_eq!(words, [Word { s: 0.0, e: 0.5, w: "Hallo".into() }]);
        assert_eq!(percent("whisper_print_progress_callback: progress =  40%"), Some(40.0));
    }
}
