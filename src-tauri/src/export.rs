//! Export settings and the final ffmpeg step that joins picture and sound.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::media::{self, tool};
use crate::model::Project;
use crate::{audio, captions};

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    #[default]
    Mp4,
    Hevc,
    Webm,
    Prores,
    Gif,
    Mp3,
    Wav,
}

impl Format {
    pub fn extension(self) -> &'static str {
        match self {
            Format::Mp4 | Format::Hevc => "mp4",
            Format::Webm => "webm",
            Format::Prores => "mov",
            Format::Gif => "gif",
            Format::Mp3 => "mp3",
            Format::Wav => "wav",
        }
    }

    pub fn has_picture(self) -> bool {
        !matches!(self, Format::Mp3 | Format::Wav)
    }
}

/// What to do when the wanted shape differs from the project's.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Framing {
    #[default]
    Crop,
    Bars,
    Blur,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    Small,
    #[default]
    Good,
    Best,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Options {
    pub name: String,
    /// Other folder than `<project>/exports`.
    pub folder: Option<String>,
    pub format: Format,
    /// 0 keeps the project's size and frame rate.
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub quality: Quality,
    pub framing: Framing,
    /// Seconds; without them the whole timeline.
    pub from: Option<f64>,
    pub to: Option<f64>,
    pub mute: bool,
    pub audio_bitrate: u32,
    /// Draw the subtitles into the picture.
    pub burn_captions: bool,
    /// Also write them as a `.srt` file.
    pub srt: bool,
}

/// Settings with every gap filled in.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub options: Options,
    /// Size of the file.
    pub width: u32,
    pub height: u32,
    /// Size the window renders, in the project's shape.
    pub render_width: u32,
    pub render_height: u32,
    pub fps: u32,
    pub from: f64,
    pub to: f64,
    /// Bits per second of the picture the window hands over.
    pub bitrate: u64,
    pub burn_captions: bool,
}

fn even(v: f64) -> u32 {
    ((v / 2.0).round() as u32 * 2).clamp(2, 8192)
}

pub fn plan(project: &Project, options: Options) -> Result<Plan, String> {
    let tl = &project.timeline;
    let length = project.length() as f64 / tl.fps as f64;
    if length == 0.0 {
        return Err("die Timeline ist leer".into());
    }
    let from = options.from.unwrap_or(0.0).clamp(0.0, length);
    let to = options.to.unwrap_or(length).clamp(0.0, length);
    if to - from < 0.5 / tl.fps as f64 {
        return Err("der gewählte Abschnitt ist leer".into());
    }
    let width = even(if options.width == 0 { tl.width } else { options.width.min(4096) } as f64);
    let height = even(if options.height == 0 { tl.height } else { options.height.min(4096) } as f64);
    let fps = if options.fps == 0 { tl.fps } else { options.fps.clamp(1, 120) };
    // Cropping needs a picture that covers the target, the others one that fits inside.
    let (sx, sy) = (width as f64 / tl.width as f64, height as f64 / tl.height as f64);
    let scale = if options.framing == Framing::Crop { sx.max(sy) } else { sx.min(sy) };
    let (render_width, render_height) = (even(tl.width as f64 * scale), even(tl.height as f64 * scale));
    let per_pixel = match options.quality {
        Quality::Small => 0.06,
        Quality::Good => 0.12,
        Quality::Best => 0.22,
    };
    // Formats that are encoded again get a richer intermediate.
    let reencoded = options.format != Format::Mp4 || (render_width, render_height) != (width, height);
    let bitrate = (render_width as f64 * render_height as f64 * fps as f64 * if reencoded { 0.25 } else { per_pixel }) as u64;
    let burn_captions = options.burn_captions && !project.timeline.captions.is_empty();
    Ok(Plan { options, width, height, render_width, render_height, fps, from, to, bitrate: bitrate.max(800_000), burn_captions })
}

/// Letters, digits, spaces, `-` and `_` only, so the name cannot leave the folder.
pub fn file_name(wanted: &str) -> String {
    let mut wanted = wanted;
    for extension in [".mp4", ".webm", ".mov", ".gif", ".mp3", ".wav"] {
        wanted = wanted.strip_suffix(extension).unwrap_or(wanted);
    }
    let cleaned: String = wanted
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_') { c } else { '-' })
        .collect();
    let cleaned = cleaned.trim_matches([' ', '-']);
    if cleaned.is_empty() { "video".into() } else { cleaned.chars().take(80).collect() }
}

/// A file that does not exist yet.
pub fn target(dir: &Path, plan: &Plan, fallback: &str) -> Result<PathBuf, String> {
    let folder = match &plan.options.folder {
        Some(folder) if !folder.is_empty() => PathBuf::from(folder),
        _ => dir.join("exports"),
    };
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let name = if plan.options.name.trim().is_empty() { fallback } else { &plan.options.name };
    let base = file_name(name);
    let extension = plan.options.format.extension();
    let mut out = folder.join(format!("{base}.{extension}"));
    let mut n = 2;
    while out.exists() {
        out = folder.join(format!("{base}-{n}.{extension}"));
        n += 1;
    }
    Ok(out)
}

/// The filter that brings the rendered picture into the wanted shape, ending in `[v]`.
fn picture_filter(plan: &Plan) -> Option<String> {
    let (w, h) = (plan.width, plan.height);
    let gif = plan.options.format == Format::Gif;
    let shaped = (plan.render_width, plan.render_height) != (w, h);
    let shape = shaped.then(|| match plan.options.framing {
        Framing::Crop => format!("[0:v]crop={w}:{h}"),
        Framing::Bars => format!("[0:v]pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:black"),
        Framing::Blur => format!(
            "[0:v]split[bg][fg];[bg]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=24:2,eq=brightness=-0.12[b];[b][fg]overlay=(W-w)/2:(H-h)/2"
        ),
    });
    if gif {
        let start = shape.map_or("[0:v]".into(), |s| format!("{s},"));
        let fps = plan.fps.min(20);
        return Some(format!("{start}fps={fps},split[x][y];[x]palettegen[p];[y][p]paletteuse=dither=bayer[v]"));
    }
    shape.map(|s| format!("{s},format=yuv420p[v]"))
}

/// One more try for a step that got stuck; any other failure stays one.
fn twice(mut step: impl FnMut() -> Result<(), String>) -> Result<(), String> {
    match step() {
        Err(e) if e.contains("nicht mehr voran") => step(),
        other => other,
    }
}

/// Mixes the project's sound from `from` to `to` seconds like the export does and measures it.
pub fn loudness(project: &Project, dir: &Path, from: f64, to: f64) -> Result<media::Loudness, String> {
    let (inputs, graph) = audio::graph(project, dir, from, to, 0).ok_or("in diesem Abschnitt ist kein Ton")?;
    let work = dir.join(".vvps");
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let (mix, script) = (work.join("measure.wav"), work.join("measure-audio.filter"));
    std::fs::write(&script, graph).map_err(|e| e.to_string())?;
    let length = to - from;
    twice(|| {
        let mut command = tool("ffmpeg");
        command.args(["-v", "error", "-y", "-progress", "pipe:1"]);
        for input in &inputs {
            command.args(["-i", input]);
        }
        command.arg("-/filter_complex").arg(&script).args(["-map", "[a]", "-t"]).arg(format!("{length:.6}"));
        command.args(["-c:a", "pcm_s16le"]).arg(&mix);
        media::run_watched(command, length, &|_| {})
    })?;
    let measured = media::loudness(&mix);
    let _ = std::fs::remove_file(&mix);
    let _ = std::fs::remove_file(&script);
    measured.map(|mut m| {
        m.loudest_at += from;
        m
    })
}

/// Writes the final file from the silent `picture` and the project's sound. The sound is mixed
/// into a file of its own first and joined afterwards: two plain steps instead of one large one
/// that once got stuck, and each of them is watched and tried again if it stops moving.
pub fn assemble(project: &Project, dir: &Path, plan: &Plan, picture: &Path, out: &Path, progress: &dyn Fn(f64)) -> Result<(), String> {
    let format = plan.options.format;
    let silent = plan.options.mute || format == Format::Gif;
    let sound = if silent { None } else { audio::graph(project, dir, plan.from, plan.to, 0) };
    if !format.has_picture() && sound.is_none() {
        return Err("in diesem Abschnitt ist kein Ton".into());
    }
    let length = plan.to - plan.from;
    let work = dir.join(".vvps");
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let (mix, audio_script, video_script) = (work.join("mix.wav"), work.join("export-audio.filter"), work.join("export-video.filter"));
    let bitrate = format!("{}k", if plan.options.audio_bitrate == 0 { 192 } else { plan.options.audio_bitrate.clamp(64, 320) });
    let crf = |small: u32, good: u32, best: u32| {
        match plan.options.quality {
            Quality::Small => small,
            Quality::Good => good,
            Quality::Best => best,
        }
        .to_string()
    };
    let result = (|| -> Result<(), String> {
        let mut mixed: Option<&Path> = None;
        if let Some((inputs, graph)) = &sound {
            let alone = !format.has_picture();
            std::fs::write(&audio_script, graph).map_err(|e| e.to_string())?;
            twice(|| {
                let mut command = tool("ffmpeg");
                command.args(["-v", "error", "-y", "-progress", "pipe:1"]);
                for input in inputs {
                    command.args(["-i", input]);
                }
                // The length is also given outright: what is longer than the timeline is never written.
                command.arg("-/filter_complex").arg(&audio_script).args(["-map", "[a]", "-t"]).arg(format!("{length:.6}"));
                match format {
                    Format::Mp3 => command.args(["-c:a", "libmp3lame", "-b:a", &bitrate]),
                    _ => command.args(["-c:a", "pcm_s16le"]),
                };
                command.arg(if alone { out } else { &mix });
                media::run_watched(command, length, &|p| progress(if alone { p } else { p * 0.5 }))
            })?;
            if alone {
                return Ok(());
            }
            mixed = Some(&mix);
        }
        let video = picture_filter(plan);
        let base = if mixed.is_some() { 0.5 } else { 0.0 };
        if let Some(filter) = &video {
            std::fs::write(&video_script, filter).map_err(|e| e.to_string())?;
        }
        twice(|| {
            let mut command = tool("ffmpeg");
            command.args(["-v", "error", "-y", "-progress", "pipe:1", "-i"]).arg(picture);
            if let Some(mixed) = mixed {
                command.arg("-i").arg(mixed);
            }
            if video.is_some() {
                command.arg("-/filter_complex").arg(&video_script);
            }
            command.args(["-map", if video.is_some() { "[v]" } else { "0:v" }]);
            if mixed.is_some() {
                command.args(["-map", "1:a"]);
            }
            match format {
                // Nothing to change: the window's picture goes in untouched.
                Format::Mp4 if video.is_none() => command.args(["-c:v", "copy"]),
                Format::Mp4 => command.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", &crf(27, 21, 17)]),
                Format::Hevc => command.args(["-c:v", "libx265", "-preset", "fast", "-crf", &crf(30, 25, 21), "-tag:v", "hvc1", "-pix_fmt", "yuv420p"]),
                Format::Webm => command.args(["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", &crf(40, 33, 27), "-row-mt", "1", "-deadline", "good", "-cpu-used", "4"]),
                Format::Prores => command.args(["-c:v", "prores_ks", "-profile:v", &crf(1, 2, 3), "-pix_fmt", "yuv422p10le"]),
                Format::Gif | Format::Mp3 | Format::Wav => &mut command,
            };
            if mixed.is_some() {
                match format {
                    Format::Mp4 | Format::Hevc => command.args(["-c:a", "aac", "-b:a", &bitrate]),
                    Format::Webm => command.args(["-c:a", "libopus", "-b:a", &bitrate]),
                    Format::Prores | Format::Wav => command.args(["-c:a", "pcm_s16le"]),
                    Format::Mp3 => command.args(["-c:a", "libmp3lame", "-b:a", &bitrate]),
                    Format::Gif => &mut command,
                };
            }
            if matches!(format, Format::Mp4 | Format::Hevc | Format::Prores) {
                command.args(["-movflags", "+faststart"]);
            }
            command.arg(out);
            media::run_watched(command, length, &|p| progress(base + p * (1.0 - base)))
        })
    })();
    for file in [&mix, &audio_script, &video_script] {
        let _ = std::fs::remove_file(file);
    }
    if result.is_err() {
        // A half written file would pass for a finished video.
        let _ = std::fs::remove_file(out);
    }
    if result.is_ok() && plan.options.srt {
        std::fs::write(out.with_extension("srt"), captions::srt(project, plan.from, plan.to)).map_err(|e| e.to_string())?;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Clip;

    fn project() -> Project {
        let mut p = Project::new("x");
        p.timeline.tracks[1].clips = vec![Clip { id: "c".into(), duration: 300, ..Clip::default() }];
        p
    }

    #[test]
    fn a_vertical_export_of_a_wide_project_renders_large_enough_to_crop() {
        let options = Options { width: 1080, height: 1920, ..Options::default() };
        let plan = plan(&project(), options).unwrap();
        assert_eq!((plan.render_width, plan.render_height), (3414, 1920));
        assert!(picture_filter(&plan).unwrap().starts_with("[0:v]crop=1080:1920"));
    }

    #[test]
    fn the_same_shape_needs_no_filter_and_ranges_are_kept_inside() {
        let options = Options { from: Some(2.0), to: Some(99.0), ..Options::default() };
        let plan = plan(&project(), options).unwrap();
        assert_eq!((plan.from, plan.to, plan.width, plan.height), (2.0, 10.0, 1920, 1080));
        assert!(picture_filter(&plan).is_none());
    }

    #[test]
    fn export_names_stay_in_the_folder() {
        assert_eq!(file_name("Mein Film.mp4"), "Mein Film");
        assert_eq!(file_name("..\\..\\x"), "x");
        assert_eq!(file_name("///"), "video");
        assert_eq!(file_name("Übung 1"), "Übung 1");
    }
}
