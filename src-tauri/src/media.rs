//! Everything that needs ffmpeg/ffprobe: reading files, proxies, still frames.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

use crate::model::{Media, MediaKind};

/// A child process without a flashing console window.
pub fn tool(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    // ffmpeg reads the keyboard unless told not to; without a console that can make it spin forever.
    if program == "ffmpeg" {
        command.arg("-nostdin");
    }
    command
}

/// How long ffmpeg may go without moving forward before it counts as stuck.
const STALL: std::time::Duration = std::time::Duration::from_secs(90);

/// Runs ffmpeg, which has to be started with `-progress pipe:1`, and reports how far it got
/// (0 to 1 of `total` seconds of output). One that stops moving is killed, not waited for.
pub fn run_watched(command: Command, total: f64, on_progress: &dyn Fn(f64)) -> Result<(), String> {
    watch(command, total, on_progress, STALL)
}

fn watch(mut command: Command, total: f64, on_progress: &dyn Fn(f64), stall: std::time::Duration) -> Result<(), String> {
    use std::io::{BufRead, BufReader, Read};
    use std::process::Stdio;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;
    use std::time::Instant;

    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| format!("{:?} lässt sich nicht starten: {e}", command.get_program()))?;
    let time = Arc::new(AtomicU64::new(0));
    let (stdout, mut stderr) = (child.stdout.take(), child.stderr.take());
    let reader = stdout.map(|out| {
        let time = time.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(us) = line.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<u64>().ok()) {
                    time.store(us.max(1), Ordering::Relaxed);
                }
            }
        })
    });
    let errors = std::thread::spawn(move || {
        // Everything is read so the pipe never fills up; only the end is kept.
        let (mut tail, mut buffer) = (Vec::new(), [0u8; 4096]);
        if let Some(err) = stderr.as_mut() {
            while let Ok(n) = err.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                tail.extend_from_slice(&buffer[..n]);
                if tail.len() > 16_384 {
                    tail.drain(..tail.len() - 8_192);
                }
            }
        }
        String::from_utf8_lossy(&tail).into_owned()
    });
    let (mut last, mut moved) = (0, Instant::now());
    let outcome = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(e) => break Err(e.to_string()),
        }
        let now = time.load(Ordering::Relaxed);
        if now != last {
            last = now;
            moved = Instant::now();
            on_progress((now as f64 / 1e6 / total.max(0.001)).clamp(0.0, 1.0));
        }
        if moved.elapsed() > stall {
            let _ = child.kill();
            let _ = child.wait();
            break Err("ffmpeg kam nicht mehr voran und wurde beendet".to_string());
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
    };
    if let Some(reader) = reader {
        let _ = reader.join();
    }
    let text = errors.join().unwrap_or_default();
    match outcome {
        Ok(status) if status.success() => Ok(()),
        Ok(_) => {
            let tail: Vec<&str> = text.lines().rev().take(4).collect();
            Err(tail.into_iter().rev().collect::<Vec<_>>().join(" | "))
        }
        Err(message) => Err(message),
    }
}

pub fn run(mut command: Command) -> Result<Vec<u8>, String> {
    let output = command
        .output()
        .map_err(|e| format!("{:?} lässt sich nicht starten: {e}", command.get_program()))?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    let errors = String::from_utf8_lossy(&output.stderr);
    let tail: Vec<&str> = errors.lines().rev().take(4).collect();
    Err(tail.into_iter().rev().collect::<Vec<_>>().join(" | "))
}

struct Probe {
    kind: MediaKind,
    duration: f64,
    width: u32,
    height: u32,
    has_audio: bool,
    video_codec: String,
    audio_codec: String,
    pixel_format: String,
    /// The picture has to be turned before showing it.
    rotated: bool,
}

fn parse_probe(path: &Path, json: &Value) -> Result<Probe, String> {
    let streams = json["streams"].as_array().ok_or("keine Spuren gefunden")?;
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1);
    let audio = streams.iter().find(|s| s["codec_type"] == "audio");
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let image = matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp");
    let kind = match (video, audio) {
        (Some(_), _) if image => MediaKind::Image,
        (Some(_), _) => MediaKind::Video,
        (None, Some(_)) => MediaKind::Audio,
        _ => return Err("weder Bild noch Ton in der Datei".into()),
    };
    let mut width = video.and_then(|v| v["width"].as_u64()).unwrap_or(0) as u32;
    let mut height = video.and_then(|v| v["height"].as_u64()).unwrap_or(0) as u32;
    // Phones store upright videos sideways and note the rotation.
    let rotation = video
        .and_then(|v| v["side_data_list"].as_array())
        .and_then(|l| l.iter().find_map(|d| d["rotation"].as_i64()))
        .unwrap_or(0);
    if rotation.abs() % 180 == 90 {
        std::mem::swap(&mut width, &mut height);
    }
    let duration = json["format"]["duration"]
        .as_str()
        .and_then(|d| d.parse::<f64>().ok())
        .unwrap_or(0.0);
    if kind != MediaKind::Image && duration <= 0.0 {
        return Err("Länge unbekannt".into());
    }
    let text = |stream: Option<&Value>, key: &str| {
        stream.and_then(|s| s[key].as_str()).unwrap_or_default().to_string()
    };
    Ok(Probe {
        kind,
        duration: if kind == MediaKind::Image { 0.0 } else { duration },
        width,
        height,
        has_audio: audio.is_some(),
        video_codec: text(video, "codec_name"),
        audio_codec: text(audio, "codec_name"),
        pixel_format: text(video, "pix_fmt"),
        rotated: rotation % 360 != 0,
    })
}

fn probe(path: &Path) -> Result<Probe, String> {
    let mut command = tool("ffprobe");
    command
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(path);
    let json = serde_json::from_slice(&run(command)?).map_err(|e| e.to_string())?;
    parse_probe(path, &json)
}

/// Reads a file without converting anything yet.
pub fn inspect(path: &Path, id: String) -> Result<Media, String> {
    if !path.is_file() {
        return Err(format!("Datei nicht gefunden: {}", path.display()));
    }
    let info = probe(path)?;
    Ok(Media {
        id,
        name: path.file_name().and_then(|n| n.to_str()).unwrap_or("Datei").into(),
        path: path.display().to_string(),
        kind: info.kind,
        duration: info.duration,
        width: info.width,
        height: info.height,
        has_audio: info.has_audio,
        preview: None,
        full: None,
        error: None,
        revision: 0,
        peaks: None,
        strip: None,
        credit: None,
    })
}

/// Can the webview decode the original directly?
fn webview_plays(info: &Probe, extension: &str) -> bool {
    match info.kind {
        MediaKind::Image | MediaKind::Graphic | MediaKind::Adjustment => true,
        MediaKind::Audio => matches!(extension, "mp3" | "wav" | "m4a" | "ogg" | "flac" | "aac"),
        MediaKind::Video => {
            // The export decoder ignores rotation, ffmpeg bakes it into a copy.
            !info.rotated
                && matches!(extension, "mp4" | "mov" | "m4v" | "mkv" | "webm")
                && matches!(info.video_codec.as_str(), "h264" | "vp8" | "vp9" | "av1")
                && matches!(info.pixel_format.as_str(), "yuv420p" | "yuvj420p")
                && matches!(info.audio_codec.as_str(), "" | "aac" | "mp3" | "opus" | "vorbis")
        }
    }
}

fn convert(source: &str, out: &Path, options: &[&str]) -> Result<String, String> {
    let partial = out.with_extension("part.mp4");
    let mut command = tool("ffmpeg");
    command
        .args(["-v", "error", "-y", "-i", source])
        .args(options)
        .arg(&partial);
    run(command)?;
    std::fs::rename(&partial, out).map_err(|e| e.to_string())?;
    Ok(out.display().to_string())
}

/// Returns `(preview, full)`: a small proxy and a full quality file the webview reads.
pub fn prepare(media: &Media, dir: &Path) -> Result<(String, String), String> {
    let source = Path::new(&media.path);
    let extension = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let info = probe(source)?;
    let original_works = webview_plays(&info, &extension);
    let cache: PathBuf = dir.join("proxies");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let audio = ["-c:a", "aac", "-b:a", "192k"];
    match media.kind {
        MediaKind::Image | MediaKind::Graphic | MediaKind::Adjustment => Ok((media.path.clone(), media.path.clone())),
        MediaKind::Audio => {
            let file = if original_works {
                media.path.clone()
            } else {
                let mut options = vec!["-vn"];
                options.extend(audio);
                convert(&media.path, &cache.join(format!("{}.m4a.mp4", media.id)), &options)?
            };
            Ok((file.clone(), file))
        }
        MediaKind::Video => {
            // Short side 540, a key frame every half second for quick seeking.
            let mut options = vec![
                "-vf",
                "scale='if(gt(iw,ih),-2,min(540,iw))':'if(gt(iw,ih),min(540,ih),-2)',format=yuv420p",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-g", "15",
                "-movflags", "+faststart",
            ];
            options.extend(audio);
            let preview = convert(&media.path, &cache.join(format!("{}-proxy.mp4", media.id)), &options)?;
            let full = if original_works {
                media.path.clone()
            } else {
                let mut options = vec![
                    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-g", "30",
                    "-movflags", "+faststart",
                ];
                options.extend(audio);
                convert(&media.path, &cache.join(format!("{}-full.mp4", media.id)), &options)?
            };
            Ok((preview, full))
        }
    }
}

/// Like `run`, but hands back what ffmpeg wrote to its log.
pub fn log(mut command: Command) -> Result<String, String> {
    let output = command.output().map_err(|e| format!("ffmpeg lässt sich nicht starten: {e}"))?;
    let text = String::from_utf8_lossy(&output.stderr).into_owned();
    if output.status.success() {
        Ok(text)
    } else {
        Err(text.lines().last().unwrap_or("ffmpeg").to_string())
    }
}

/// Number of audio channels of the first audio stream.
fn channels(source: &Path) -> u32 {
    let mut command = tool("ffprobe");
    command.args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0"]).arg(source);
    run(command).ok().and_then(|out| String::from_utf8_lossy(&out).trim().parse().ok()).unwrap_or(1)
}

/// How the loudness of a sample is stored: its level in decibels from -60 to 0 as 1 to 127,
/// with the sign of the sample, so quiet passages keep their detail.
fn encode(sample: i32) -> u8 {
    let amplitude = f64::from(sample.abs().min(32767)) / 32768.0;
    if amplitude <= 0.0 {
        return 0;
    }
    let level = ((20.0 * amplitude.log10() + 60.0) / 60.0 * 126.0).round().clamp(0.0, 126.0) as i32 + 1;
    (if sample < 0 { -level } else { level }) as i8 as u8
}

/// Lowest and highest sample of every 2 ms, for drawing the waveform. The first byte of the
/// file is the number of channels drawn (1 or 2), then come, block after block and channel
/// after channel, two bytes: the lowest and the highest sample of the block (see `encode`).
pub fn peaks(source: &Path, out: &Path) -> Result<(), String> {
    let count = channels(source).clamp(1, 2) as usize;
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-i"]).arg(source);
    command.args(["-vn", "-ac", &count.to_string(), "-ar", "16000", "-f", "s16le", "pipe:1"]);
    let raw = run(command)?;
    let mut peaks = vec![count as u8];
    // 32 samples per channel at 16 kHz are 2 ms: fine enough to zoom in to single words and breaths.
    for block in raw.chunks(32 * count * 2) {
        for channel in 0..count {
            let (mut low, mut high) = (i32::MAX, i32::MIN);
            for frame in block.chunks_exact(2 * count) {
                let v = i32::from(i16::from_le_bytes([frame[channel * 2], frame[channel * 2 + 1]]));
                low = low.min(v);
                high = high.max(v);
            }
            if low > high {
                (low, high) = (0, 0);
            }
            peaks.push(encode(low));
            peaks.push(encode(high));
        }
    }
    std::fs::write(out, peaks).map_err(|e| e.to_string())
}

/// Number of pictures in the strip of a video: two a second, at most 150.
pub fn strip_count(duration: f64) -> u32 {
    ((duration * 2.0).ceil() as u32).clamp(1, 150)
}

/// Small pictures spread over the video, side by side in one JPEG.
pub fn strip(source: &Path, duration: f64, out: &Path) -> Result<(), String> {
    let count = strip_count(duration);
    let rate = count as f64 / duration.max(0.1);
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-y", "-i"]).arg(source);
    command.args(["-an", "-vf", &format!("fps={rate:.6},scale=256:144:force_original_aspect_ratio=increase,crop=256:144,tile={count}x1")]);
    command.args(["-frames:v", "1", "-q:v", "5"]).arg(out);
    run(command).map(|_| ())
}

/// Writes the picture shown at `time` in full size.
pub fn extract_frame(source: &str, time: f64, out: &Path) -> Result<(), String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-y", "-ss", &format!("{:.3}", time.max(0.0)), "-i", source]);
    command.args(["-frames:v", "1"]).arg(out);
    run(command).map(|_| ())
}

/// A copy of `duration` seconds starting at `from` that runs backwards.
pub fn reverse(source: &str, from: f64, duration: f64, has_audio: bool, out: &Path) -> Result<(), String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-y", "-ss", &format!("{from:.6}"), "-t", &format!("{duration:.6}"), "-i", source]);
    command.args(["-vf", "reverse,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17"]);
    if has_audio {
        command.args(["-af", "areverse", "-c:a", "aac", "-b:a", "192k"]);
    }
    command.arg(out);
    run(command).map(|_| ())
}

/// The whole sound of `source` run through `filter`, on the same clock.
pub fn filtered_audio(source: &str, filter: &str, out: &Path) -> Result<(), String> {
    let partial = out.with_extension("part.mp4");
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-y", "-i", source, "-vn", "-af", filter]);
    command.args(["-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k"]).arg(&partial);
    run(command)?;
    std::fs::rename(&partial, out).map_err(|e| e.to_string())
}

fn number_after(line: &str, label: &str) -> Option<f64> {
    line.split(label).nth(1)?.split_whitespace().next()?.parse().ok()
}

/// Loudness after EBU R128 of a sound file.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Loudness {
    /// Integrated loudness over the whole file, LUFS.
    pub integrated: f64,
    /// Loudness range, LU.
    pub range: f64,
    /// True peak, dBTP.
    pub peak: f64,
    /// Loudest 3 seconds (short-term), LUFS, and where they start in seconds.
    pub loudest: f64,
    pub loudest_at: f64,
}

/// Measures a whole sound file with ffmpeg's ebur128.
pub fn loudness(source: &Path) -> Result<Loudness, String> {
    let mut command = tool("ffmpeg");
    // The values every 100 ms are only written at log level verbose.
    command.args(["-hide_banner", "-nostats", "-v", "verbose", "-i"]).arg(source);
    command.args(["-vn", "-af", "ebur128=peak=true:framelog=verbose", "-f", "null", "-"]);
    let text = log(command)?;
    let (mut loudest, mut loudest_at) = (f64::NEG_INFINITY, 0.0);
    for line in text.lines().filter(|l| l.contains(" S:") && l.contains(" t:")) {
        if let (Some(t), Some(s)) = (number_after(line, " t:"), number_after(line, " S:")) {
            if s > loudest {
                // A short-term value covers the 3 s before its time stamp.
                (loudest, loudest_at) = (s, (t - 3.0).max(0.0));
            }
        }
    }
    let summary = text.rsplit("Summary:").next().ok_or("ffmpeg hat keine Lautheit gemeldet")?;
    let field = |label: &str| summary.lines().find_map(|l| number_after(l, label));
    let integrated = field("I:").ok_or("ffmpeg hat keine Lautheit gemeldet")?;
    Ok(Loudness {
        integrated,
        range: field("LRA:").unwrap_or(0.0),
        peak: field("Peak:").unwrap_or(f64::NEG_INFINITY),
        loudest: if loudest.is_finite() { loudest } else { integrated },
        loudest_at,
    })
}

/// Average loudness in dB of a stretch of the file.
pub fn mean_volume(source: &str, from: f64, duration: f64) -> Result<f64, String> {
    let mut command = tool("ffmpeg");
    command.args(["-hide_banner", "-ss", &format!("{from:.3}"), "-t", &format!("{duration:.3}"), "-i", source]);
    command.args(["-vn", "-af", "volumedetect", "-f", "null", "-"]);
    let text = log(command)?;
    Ok(text.lines().find_map(|l| number_after(l, "mean_volume:")).unwrap_or(-30.0))
}

/// Quiet stretches, in seconds counted from `from`.
pub fn silences(source: &str, from: f64, duration: f64, threshold: f64, min: f64) -> Result<Vec<(f64, f64)>, String> {
    let mut command = tool("ffmpeg");
    command.args(["-hide_banner", "-ss", &format!("{from:.3}"), "-t", &format!("{duration:.3}"), "-i", source]);
    command.args(["-vn", "-af", &format!("silencedetect=noise={threshold:.1}dB:d={min:.3}"), "-f", "null", "-"]);
    Ok(parse_silences(&log(command)?, duration))
}

fn parse_silences(text: &str, duration: f64) -> Vec<(f64, f64)> {
    let mut list = Vec::new();
    let mut start = None;
    for line in text.lines() {
        if let Some(t) = number_after(line, "silence_start:") {
            start = Some(t.max(0.0));
        } else if let Some(t) = number_after(line, "silence_end:") {
            list.push((start.take().unwrap_or(0.0), t.min(duration)));
        }
    }
    // Silence that lasts until the end has no end line.
    list.extend(start.map(|s| (s, duration)));
    list
}

/// What happens to the original file when it is imported.
#[derive(Clone, Copy, Debug, Default, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportMode {
    #[default]
    Keep,
    Copy,
    Move,
}

/// A name in `folder` that is not taken yet.
pub fn free_name(folder: &Path, name: &str) -> PathBuf {
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Datei");
    let extension = path.extension().and_then(|e| e.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    let mut out = folder.join(name);
    let mut n = 2;
    while out.exists() {
        out = folder.join(format!("{stem}-{n}{extension}"));
        n += 1;
    }
    out
}

/// Puts the file into `<dir>/medien` if wanted and says where it now is.
pub fn bring_in(source: &Path, dir: &Path, mode: ImportMode) -> Result<PathBuf, String> {
    if mode == ImportMode::Keep || source.starts_with(dir) {
        return Ok(source.to_path_buf());
    }
    let folder = dir.join("medien");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let name = source.file_name().and_then(|n| n.to_str()).ok_or("Dateiname unbekannt")?;
    let target = free_name(&folder, name);
    // On the same drive moving is only a rename.
    if mode == ImportMode::Move && std::fs::rename(source, &target).is_ok() {
        return Ok(target);
    }
    let size = std::fs::metadata(source).map_err(|e| format!("{name}: {e}"))?.len();
    let copied = std::fs::copy(source, &target).map_err(|e| format!("{name}: {e}"))?;
    if copied != size {
        let _ = std::fs::remove_file(&target);
        return Err(format!("{name}: nur teilweise kopiert"));
    }
    if mode == ImportMode::Move {
        std::fs::remove_file(source).map_err(|e| format!("{name} wurde kopiert, das Original blieb: {e}"))?;
    }
    Ok(target)
}

/// One JPEG of the source at `time`, so Claude can see raw footage.
pub fn still(path: &str, time: f64, width: u32) -> Result<Vec<u8>, String> {
    let mut command = tool("ffmpeg");
    command.args(["-v", "error", "-ss", &format!("{:.3}", time.max(0.0)), "-i", path]);
    command.args(["-frames:v", "1", "-vf", &format!("scale={width}:-2"), "-q:v", "4"]);
    command.args(["-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"]);
    let bytes = run(command)?;
    if bytes.is_empty() {
        return Err(format!("kein Bild bei {time:.2}s"));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn samples_are_stored_by_their_level_and_sign() {
        assert_eq!(encode(0), 0);
        assert_eq!(encode(32767) as i8, 127);
        assert_eq!(encode(-32768) as i8, -127);
        // 60 dB below full scale is the smallest level that still shows.
        assert_eq!(encode(33) as i8, 1);
        // Half the amplitude is 6 dB down: 12.6 of the 126 steps below the top.
        let half = encode(16384) as i8;
        assert!((112..=116).contains(&half), "{half}");
    }

    #[test]
    fn reads_an_upright_phone_video() {
        let probe = parse_probe(
            Path::new("clip.MOV"),
            &json!({
                "streams": [
                    {"codec_type":"video","codec_name":"hevc","width":1920,"height":1080,
                     "pix_fmt":"yuv420p","side_data_list":[{"rotation":-90}]},
                    {"codec_type":"audio","codec_name":"aac"}
                ],
                "format": {"duration":"12.5"}
            }),
        )
        .unwrap();
        assert_eq!((probe.width, probe.height, probe.has_audio), (1080, 1920, true));
        assert!(!webview_plays(&probe, "mov"));
    }

    #[test]
    fn reads_silences_up_to_the_end() {
        let log = "[silencedetect] silence_start: 1.5\n[silencedetect] silence_end: 2.25 | silence_duration: 0.75\n[silencedetect] silence_start: 8\n";
        assert_eq!(parse_silences(log, 10.0), [(1.5, 2.25), (8.0, 10.0)]);
    }

    #[test]
    fn importing_can_move_a_file_into_the_project() {
        let base = std::env::temp_dir().join(format!("vvps-test-import-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let project = base.join("p");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(base.join("a.txt"), "neu").unwrap();
        std::fs::create_dir_all(project.join("medien")).unwrap();
        std::fs::write(project.join("medien/a.txt"), "alt").unwrap();
        let moved = bring_in(&base.join("a.txt"), &project, ImportMode::Move).unwrap();
        assert_eq!(moved, project.join("medien").join("a-2.txt"));
        assert!(!base.join("a.txt").exists());
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn cover_art_does_not_make_a_song_a_video() {
        let probe = parse_probe(
            Path::new("song.mp3"),
            &json!({
                "streams": [
                    {"codec_type":"audio","codec_name":"mp3"},
                    {"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}}
                ],
                "format": {"duration":"180"}
            }),
        )
        .unwrap();
        assert_eq!(probe.kind, MediaKind::Audio);
        assert!(webview_plays(&probe, "mp3"));
    }
}

#[cfg(test)]
mod watch_tests {
    use super::*;
    use std::time::Duration;

    #[cfg(windows)]
    #[test]
    fn a_program_that_makes_no_progress_is_ended() {
        let mut command = tool("ping");
        command.args(["-n", "20", "127.0.0.1"]);
        let started = std::time::Instant::now();
        let result = watch(command, 10.0, &|_| {}, Duration::from_millis(700));
        assert!(result.unwrap_err().contains("nicht mehr voran"));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[cfg(windows)]
    #[test]
    fn a_program_that_finishes_is_fine_and_one_that_fails_says_why() {
        let mut ok = tool("cmd");
        ok.args(["/c", "echo hallo"]);
        assert!(watch(ok, 1.0, &|_| {}, Duration::from_secs(5)).is_ok());
        let mut bad = tool("cmd");
        bad.args(["/c", "echo kaputt 1>&2 & exit 3"]);
        assert!(watch(bad, 1.0, &|_| {}, Duration::from_secs(5)).unwrap_err().contains("kaputt"));
    }
}
