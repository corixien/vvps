//! Where subtitles appear on the timeline. The same rule as `src/engine/captions.ts`.

use crate::model::{Clip, Project, Word};

#[derive(Debug, PartialEq)]
pub struct Shown {
    pub id: String,
    /// Seconds on the timeline.
    pub from: f64,
    pub to: f64,
    pub text: String,
}

/// The frame of a clip at which the source position `seconds` is shown.
fn local(clip: &Clip, seconds: f64, fps: u32) -> u32 {
    clip.frame_of_source((seconds - clip.offset).max(0.0), fps).min(clip.duration)
}

pub fn shown(project: &Project) -> Vec<Shown> {
    let fps = project.timeline.fps;
    let secs = |f: u32| f as f64 / fps as f64;
    let mut list = Vec::new();
    for caption in &project.timeline.captions {
        if caption.media.is_empty() {
            list.push(Shown { id: caption.id.clone(), from: caption.start, to: caption.end, text: caption.text.clone() });
            continue;
        }
        // Follows every place where this part of the source can be heard.
        for track in project.timeline.tracks.iter().filter(|t| !t.muted) {
            for clip in track.clips.iter().filter(|c| c.media == caption.media) {
                if clip.volume <= 0.0 && !clip.keys.contains_key("volume") {
                    continue;
                }
                let used = clip.offset + clip.source_span(clip.duration, fps);
                let overlap = caption.end.min(used) - caption.start.max(clip.offset);
                // A sliver at a cut would only flash up.
                if overlap < 0.25 && overlap < (caption.end - caption.start) * 0.5 {
                    continue;
                }
                let from = secs(clip.start + local(clip, caption.start, fps));
                let to = secs(clip.start + local(clip, caption.end, fps));
                if to > from {
                    list.push(Shown { id: caption.id.clone(), from, to, text: caption.text.clone() });
                }
            }
        }
    }
    list.sort_by(|a, b| a.from.total_cmp(&b.from).then(a.id.cmp(&b.id)));
    // Video and detached sound of the same take must not show a line twice.
    list.dedup_by(|b, a| a.id == b.id && (a.from - b.from).abs() < 0.05);
    list
}

fn stamp(seconds: f64) -> String {
    let ms = (seconds.max(0.0) * 1000.0).round() as u64;
    format!("{:02}:{:02}:{:02},{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}

/// An SRT file for the part of the timeline between `from` and `to`.
pub fn srt(project: &Project, from: f64, to: f64) -> String {
    shown(project)
        .iter()
        .filter(|s| s.to > from && s.from < to)
        .enumerate()
        .map(|(i, s)| {
            format!(
                "{}\n{} --> {}\n{}\n\n",
                i + 1,
                stamp(s.from.max(from) - from),
                stamp(s.to.min(to) - from),
                s.text.trim()
            )
        })
        .collect()
}

/// Cuts recognised words into captions: at sentence ends and pauses, and long
/// sentences into lines of about equal length.
pub fn lines(words: &[Word]) -> Vec<(f64, f64, String, Vec<Word>)> {
    const MOST: usize = 60;
    let width = |w: &Word| w.w.chars().count() + 1;
    let mut sentences: Vec<Vec<&Word>> = Vec::new();
    for word in words {
        match sentences.last_mut() {
            Some(s) if s.last().is_some_and(|l| word.s - l.e < 0.7 && !l.w.ends_with(['.', '!', '?', '…'])) => s.push(word),
            _ => sentences.push(vec![word]),
        }
    }
    let mut lines: Vec<Vec<Word>> = Vec::new();
    for sentence in sentences {
        let total: usize = sentence.iter().map(|w| width(w)).sum();
        let count = total.div_ceil(MOST).max(1);
        let target = total / count;
        let mut line: Vec<Word> = Vec::new();
        let (mut length, mut made) = (0, 1);
        for word in sentence {
            let next = width(word);
            // Full, or past its share while another line is still to come.
            if !line.is_empty() && (length + next > MOST + 1 || (made < count && length + next / 2 > target)) {
                lines.push(std::mem::take(&mut line));
                length = 0;
                made += 1;
            }
            length += next;
            line.push(word.clone());
        }
        lines.push(line);
    }
    lines
        .into_iter()
        .map(|words| {
            let start = words[0].s;
            // Short lines stay a moment so they can be read.
            let end = words.last().expect("not empty").e.max(start + 0.6);
            let text = words.iter().map(|w| w.w.as_str()).collect::<Vec<_>>().join(" ");
            (start, end, text, words)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Caption;

    fn word(s: f64, e: f64, w: &str) -> Word {
        Word { s, e, w: w.into() }
    }

    #[test]
    fn lines_break_at_sentences_and_pauses() {
        let got = lines(&[word(0.0, 0.3, "Hallo."), word(0.4, 0.7, "Wie"), word(0.8, 1.0, "gehts"), word(3.0, 3.4, "heute")]);
        let texts: Vec<&str> = got.iter().map(|l| l.2.as_str()).collect();
        assert_eq!(texts, ["Hallo.", "Wie gehts", "heute"]);
    }

    #[test]
    fn long_sentences_split_evenly() {
        let words: Vec<Word> = (0..11).map(|i| word(i as f64 * 0.4, i as f64 * 0.4 + 0.3, "abcdefgh")).collect();
        let lengths: Vec<usize> = lines(&words).iter().map(|l| l.3.len()).collect();
        assert_eq!(lengths, [6, 5]);
    }

    #[test]
    fn captions_follow_their_clip() {
        let mut p = Project::new("x");
        p.timeline.captions.push(Caption { id: "s1".into(), media: "v".into(), start: 5.0, end: 6.0, text: "a".into(), words: vec![] });
        let clip = |id: &str, start, offset| Clip { id: id.into(), media: "v".into(), start, duration: 90, offset, ..Clip::default() };
        p.timeline.tracks[1].clips = vec![clip("a", 0, 0.0), clip("b", 90, 4.0)];
        let found = shown(&p);
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].from, found[0].to), (4.0, 5.0));
        assert_eq!(srt(&p, 0.0, 10.0), "1\n00:00:04,000 --> 00:00:05,000\na\n\n");
    }
}
