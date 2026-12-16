/** Which clips are seen and heard at a moment. Pure, shared by preview and export. */
import { clipEnd, type Blend, type Clip, type Media, type Project, type Track, type Beats } from "../types";
import type { Look } from "./compositor";
import { effectInfo, hasPicture, toFx, type Fx } from "./effects";
import { propAt, sourceSpan, valueAt, frameOfSource } from "./keyframes";

export interface View {
  clip: Clip;
  media: Media;
  /** Seconds into the source. */
  time: number;
  /** Seconds the clip lasts, counted from the source start. Graphics animate by it. */
  duration: number;
  look: Look;
  effects: Fx[];
  blend: Blend;
}

export type Layer =
  | { kind: "clip"; view: View }
  /** An adjustment layer: no picture, its look and effects change what lies below. */
  | { kind: "adjust"; view: View }
  | { kind: "transition"; id: string; progress: number; from: View | null; to: View | null };

export interface Sound {
  clip: Clip;
  media: Media;
  time: number;
  volume: number;
  pan: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Where the beats of a clip's sound lie on the timeline, in frames, with their number in the grid. */
export function beatFrames(clip: Clip, beats: Beats, fps: number): { frame: number; beat: number }[] {
  const step = 60 / beats.bpm;
  const span = sourceSpan(clip, clip.duration, fps);
  const out: { frame: number; beat: number }[] = [];
  for (let beat = Math.max(0, Math.ceil((clip.offset - beats.first) / step - 1e-6)); ; beat++) {
    const used = beats.first + beat * step - clip.offset;
    if (used > span) return out;
    const frame = frameOfSource(clip, Math.max(0, used), fps);
    if (frame < clip.duration) out.push({ frame: clip.start + frame, beat });
  }
}

export function sourceTime(clip: Clip, media: Media, frame: number, fps: number): number {
  if (media.kind === "image" || media.kind === "adjustment") return 0;
  const time = clip.offset + sourceSpan(clip, frame - clip.start, fps);
  // Drawn by code, so there is no end of the material.
  if (media.kind === "graphic") return Math.max(0, time);
  return clamp(time, 0, Math.max(0, media.duration - 1 / fps));
}

/** 0 to 1 from the clip's fade in and out. */
export function fadeAt(clip: Clip, frame: number): number {
  const local = frame - clip.start;
  const up = clip.fadeIn > 0 ? local / clip.fadeIn : 1;
  const down = clip.fadeOut > 0 ? (clip.duration - local) / clip.fadeOut : 1;
  return clamp(Math.min(up, down), 0, 1);
}

function view(clip: Clip, media: Media, frame: number, fps: number): View {
  const local = clamp(frame - clip.start, 0, clip.duration);
  const at = (prop: string) => propAt(clip, prop, local);
  const look: Look = {
    fit: clip.fit,
    scale: at("scale"),
    x: at("x"),
    y: at("y"),
    rotation: at("rotation"),
    brightness: at("brightness"),
    contrast: at("contrast"),
    saturation: at("saturation"),
    crop: [at("cropLeft"), at("cropTop"), at("cropRight"), at("cropBottom")],
    alpha: at("opacity") * fadeAt(clip, clip.start + local),
  };
  const effects = clip.effects
    .filter((e) => e.on && hasPicture(e.kind))
    .map((e) => toFx(e.kind, e.params, (key, base) => valueAt(clip.keys[`fx:${e.id}.${key}`], local, base)));
  return {
    clip,
    media,
    time: sourceTime(clip, media, frame, fps),
    duration: clip.offset + sourceSpan(clip, clip.duration, fps),
    look,
    effects,
    blend: clip.blend,
  };
}

/** A transition on a track: on a cut between two clips, or at the loose start or end of one. */
export interface TransitionSpan {
  id: string;
  /** First frame and length in frames. */
  begin: number;
  duration: number;
  offset: number;
  from: Clip | null;
  to: Clip | null;
  /** The clip whose `transition` / `transitionOut` holds it, and which of the two. */
  owner: Clip;
  side: "in" | "out";
  joined: boolean;
}

/** Where a transition of the given length lies around a cut at `cut`. */
export const windowAt = (cut: number, duration: number, offset: number) => cut - Math.round((duration * (1 - offset)) / 2);

/** Every transition of a track in the order of the clips. */
export function transitionSpans(clips: Clip[]): TransitionSpan[] {
  const spans: TransitionSpan[] = [];
  clips.forEach((clip, i) => {
    const before = clips[i - 1];
    const next = clips[i + 1];
    const joinedBefore = !!before && clipEnd(before) === clip.start;
    const joinedAfter = !!next && clipEnd(clip) === next.start;
    if (joinedBefore) {
      const t = clip.transition ?? before.transitionOut;
      if (t) spans.push({ id: t.id, begin: windowAt(clip.start, t.duration, t.offset ?? 0), duration: t.duration, offset: t.offset ?? 0, from: before, to: clip, owner: clip.transition ? clip : before, side: clip.transition ? "in" : "out", joined: true });
    } else if (clip.transition) {
      const t = clip.transition;
      spans.push({ id: t.id, begin: clip.start, duration: t.duration, offset: 0, from: null, to: clip, owner: clip, side: "in", joined: false });
    }
    if (!joinedAfter && clip.transitionOut) {
      const t = clip.transitionOut;
      spans.push({ id: t.id, begin: clipEnd(clip) - t.duration, duration: t.duration, offset: 0, from: clip, to: null, owner: clip, side: "out", joined: false });
    }
  });
  return spans;
}

function trackLayer(track: Track, frame: number, fps: number, media: Map<string, Media>): Layer | null {
  const clips = track.clips;
  for (const span of transitionSpans(clips)) {
    if (frame < span.begin || frame >= span.begin + span.duration) continue;
    const toMedia = span.to && media.get(span.to.media);
    const fromMedia = span.from && media.get(span.from.media);
    if ((span.to && !toMedia) || (span.from && !fromMedia)) continue;
    // An adjustment layer has no picture to blend.
    if (toMedia?.kind === "adjustment" || fromMedia?.kind === "adjustment") continue;
    return {
      kind: "transition",
      id: span.id,
      progress: (frame - span.begin) / span.duration,
      from: span.from && fromMedia ? view(span.from, fromMedia, frame, fps) : null,
      to: span.to && toMedia ? view(span.to, toMedia, frame, fps) : null,
    };
  }
  const clip = clips.find((c) => c.start <= frame && frame < clipEnd(c));
  const found = clip && media.get(clip.media);
  return clip && found ? { kind: found.kind === "adjustment" ? "adjust" : "clip", view: view(clip, found, frame, fps) } : null;
}

const mediaMap = (project: Project) => new Map(project.media.map((m) => [m.id, m]));

/** Picture layers at `frame`, bottom first. */
export function layersAt(project: Project, frame: number): Layer[] {
  const media = mediaMap(project);
  return project.tracks
    .filter((t) => t.kind === "video" && !t.hidden)
    .reverse()
    .flatMap((t) => trackLayer(t, frame, project.fps, media) ?? []);
}

/** Every view a layer needs a picture for. */
export const viewsOf = (layer: Layer): View[] =>
  layer.kind === "transition" ? [layer.from, layer.to].filter((v): v is View => v !== null) : [layer.view];

export function soundsAt(project: Project, frame: number): Sound[] {
  const media = mediaMap(project);
  const solo = project.tracks.some((t) => t.solo);
  return project.tracks
    .filter((t) => !t.muted && (!solo || t.solo))
    .flatMap((track) =>
      track.clips.flatMap((clip) => {
        const found = media.get(clip.media);
        if (!found?.hasAudio || frame < clip.start || frame >= clipEnd(clip)) return [];
        const local = frame - clip.start;
        const volume = propAt(clip, "volume", local) * fadeAt(clip, frame) * track.volume;
        const time = sourceTime(clip, found, frame, project.fps);
        return [{ clip, media: found, time, volume, pan: propAt(clip, "pan", local) }];
      }),
    );
}

/** Whether any audio effect of the clip is switched on. */
export const hasAudioEffects = (clip: Clip) => clip.effects.some((e) => e.on && effectInfo(e.kind).group === "ton");

/** `00:01:23:07` */
export function timecode(frame: number, fps: number): string {
  const f = Math.max(0, Math.round(frame));
  const two = (n: number) => String(n).padStart(2, "0");
  const s = Math.floor(f / fps);
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f % fps)}`;
}
