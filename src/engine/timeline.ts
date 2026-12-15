/** Which clips are seen and heard at a moment. Pure, shared by preview and export. */
import { clipEnd, type Blend, type Clip, type Media, type Project, type Track } from "../types";
import type { Look } from "./compositor";
import { effectInfo, hasPicture, toFx, type Fx } from "./effects";
import { propAt, sourceSpan, valueAt } from "./keyframes";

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
  | { kind: "transition"; id: string; progress: number; from: View | null; to: View };

export interface Sound {
  clip: Clip;
  media: Media;
  time: number;
  volume: number;
  pan: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function sourceTime(clip: Clip, media: Media, frame: number, fps: number): number {
  if (media.kind === "image") return 0;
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

/** The transition of `clips[i]` runs from `begin` for `duration` frames. */
function transitionWindow(clips: Clip[], i: number) {
  const clip = clips[i]!;
  const before = clips[i - 1];
  const joined = before && clipEnd(before) === clip.start ? before : null;
  const duration = clip.transition!.duration;
  // Between two clips it sits on the cut, after a gap it starts with the clip.
  const begin = joined ? clip.start - Math.floor(duration / 2) : clip.start;
  return { begin, duration, from: joined, to: clip };
}

function trackLayer(track: Track, frame: number, fps: number, media: Map<string, Media>): Layer | null {
  const clips = track.clips;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]!;
    if (!clip.transition) continue;
    const span = transitionWindow(clips, i);
    if (frame < span.begin || frame >= span.begin + span.duration) continue;
    const toMedia = media.get(span.to.media);
    const fromMedia = span.from && media.get(span.from.media);
    if (!toMedia) continue;
    return {
      kind: "transition",
      id: clip.transition.id,
      progress: (frame - span.begin) / span.duration,
      from: span.from && fromMedia ? view(span.from, fromMedia, frame, fps) : null,
      to: view(span.to, toMedia, frame, fps),
    };
  }
  const clip = clips.find((c) => c.start <= frame && frame < clipEnd(c));
  const found = clip && media.get(clip.media);
  return clip && found ? { kind: "clip", view: view(clip, found, frame, fps) } : null;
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
  layer.kind === "clip" ? [layer.view] : [layer.from, layer.to].filter((v): v is View => v !== null);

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
