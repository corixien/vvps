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
    command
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
    })
}

/// Can the webview decode the original directly?
fn webview_plays(info: &Probe, extension: &str) -> bool {
    match info.kind {
        MediaKind::Image | MediaKind::Graphic => true,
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
        MediaKind::Image | MediaKind::Graphic => Ok((media.path.clone(), media.path.clone())),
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
