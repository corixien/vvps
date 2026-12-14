/** Where subtitles appear and how they look. The placing rule matches `captions.rs`. */
import type { CaptionStyle, Project, Word } from "../types";
import { frameOfSource, sourceSpan } from "./keyframes";

export interface Shown {
  id: string;
  /** Seconds on the timeline. */
  from: number;
  to: number;
  text: string;
  /** Words with timeline times, when the recogniser gave them. */
  words: Word[];
}

export function shownCaptions(project: Project): Shown[] {
  const fps = project.fps;
  const list: Shown[] = [];
  for (const caption of project.captions) {
    if (!caption.media) {
      list.push({ id: caption.id, from: caption.start, to: caption.end, text: caption.text, words: [] });
      continue;
    }
    for (const track of project.tracks) {
      if (track.muted) continue;
      for (const clip of track.clips) {
        if (clip.media !== caption.media || (clip.volume <= 0 && !clip.keys.volume)) continue;
        const used = clip.offset + sourceSpan(clip, clip.duration, fps);
        const overlap = Math.min(caption.end, used) - Math.max(caption.start, clip.offset);
        if (overlap < 0.25 && overlap < (caption.end - caption.start) * 0.5) continue;
        const at = (seconds: number) =>
          (clip.start + Math.min(clip.duration, frameOfSource(clip, Math.max(0, seconds - clip.offset), fps))) / fps;
        const from = at(caption.start);
        const to = at(caption.end);
        if (to <= from) continue;
        const words = (caption.words ?? []).map((w) => ({ s: at(w.s), e: at(w.e), w: w.w }));
        list.push({ id: caption.id, from, to, text: caption.text, words });
      }
    }
  }
  list.sort((a, b) => a.from - b.from || a.id.localeCompare(b.id));
  return list.filter((s, i) => !(i > 0 && list[i - 1]!.id === s.id && Math.abs(list[i - 1]!.from - s.from) < 0.05));
}

/** Words of a caption, spread by length when there are no recognised times. */
function words(caption: Shown): Word[] {
  if (caption.words.length) return caption.words;
  const parts = caption.text.split(/\s+/).filter(Boolean);
  const total = parts.reduce((sum, p) => sum + p.length + 2, 0);
  let at = caption.from;
  return parts.map((w) => {
    const s = at;
    at += ((w.length + 2) / total) * (caption.to - caption.from);
    return { s, e: at, w };
  });
}

/** Index of the word being spoken at `time`. */
export function wordAt(caption: Shown, time: number): number {
  const list = words(caption);
  let index = 0;
  for (let i = 0; i < list.length; i++) if (list[i]!.s <= time) index = i;
  return index;
}

/** Draws one caption onto a transparent canvas of the picture's size. */
export function drawCaption(ctx: OffscreenCanvasRenderingContext2D, caption: Shown, style: CaptionStyle, time: number) {
  const { width: W, height: H } = ctx.canvas;
  ctx.clearRect(0, 0, W, H);
  const unit = Math.min(W, H) / 1080;
  const size = style.size * unit;
  const room = W * (H > W ? 0.86 : 0.78);
  const word = style.look === "wort";
  ctx.font = `${word ? 800 : 600} ${word ? size * 1.5 : size}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";

  const all = words(caption);
  const current = wordAt(caption, time);
  // Word by word shows groups of three.
  const group = Math.floor(current / 3) * 3;
  const list = word ? all.slice(group, group + 3).map((w) => w.w) : caption.text.split(/\s+/).filter(Boolean);
  const lines: string[][] = [[]];
  for (const next of list) {
    const line = lines[lines.length - 1]!;
    if (line.length && ctx.measureText([...line, next].join(" ")).width > room) lines.push([next]);
    else line.push(next);
  }
  const height = (word ? size * 1.5 : size) * 1.32;
  const top = Math.min(H - lines.length * height - 12 * unit, Math.max(12 * unit, H * style.y - lines.length * height));
  const space = ctx.measureText(" ").width;
  let index = group;
  lines.forEach((line, row) => {
    const text = line.join(" ");
    const width = ctx.measureText(text).width;
    const x = (W - width) / 2;
    const y = top + row * height + height * 0.74;
    if (style.look === "box") {
      ctx.fillStyle = "rgba(11, 16, 24, 0.82)";
      ctx.beginPath();
      ctx.roundRect(x - 22 * unit, top + row * height + 2 * unit, width + 44 * unit, height - 4 * unit, 16 * unit);
      ctx.fill();
    }
    let at = x;
    for (const part of line) {
      const w = ctx.measureText(part).width;
      const active = word && index++ === current;
      if (active) {
        ctx.fillStyle = style.accent;
        ctx.beginPath();
        ctx.roundRect(at - 14 * unit, y - size * 1.3, w + 28 * unit, size * 1.75, 20 * unit);
        ctx.fill();
      }
      if (style.look !== "box" && !active) {
        ctx.strokeStyle = "rgba(11, 16, 24, 0.95)";
        ctx.lineWidth = size * 0.17;
        ctx.strokeText(part, at, y);
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillText(part, at, y);
      at += w + space;
    }
  });
}
