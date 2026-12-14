/** Which clips are seen and heard at a moment. Pure, shared by preview and export. */
import { clipEnd, type Clip, type Media, type Project, type Track } from "../types";
import type { Look } from "./compositor";

export interface View {
  clip: Clip;
  media: Media;
  /** Seconds into the source. */
  time: number;
  /** Seconds the clip lasts, counted from the source start. Graphics animate by it. */
  duration: number;
  look: Look;
}

export type Layer =
  | { kind: "clip"; view: View }
  | { kind: "transition"; id: string; progress: number; from: View | null; to: View };

export interface Sound {
  clip: Clip;
  media: Media;
  time: number;
  volume: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function sourceTime(clip: Clip, media: Media, frame: number, fps: number): number {
  const time = clip.offset + ((frame - clip.start) / fps) * clip.speed;
  if (media.kind === "image") return 0;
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
  const { fit, scale, x, y, rotation, brightness, contrast, saturation } = clip;
  const alpha = clip.opacity * fadeAt(clip, clamp(frame, clip.start, clipEnd(clip)));
  return {
    clip,
    media,
    time: sourceTime(clip, media, frame, fps),
    duration: clip.offset + (clip.duration / fps) * clip.speed,
    look: { fit, scale, x, y, rotation, brightness, contrast, saturation, alpha },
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
  return project.tracks
    .filter((t) => !t.muted)
    .flatMap((t) => t.clips)
    .flatMap((clip) => {
      const found = media.get(clip.media);
      if (!found?.hasAudio || frame < clip.start || frame >= clipEnd(clip)) return [];
      const volume = clip.volume * fadeAt(clip, frame);
      return [{ clip, media: found, time: sourceTime(clip, found, frame, project.fps), volume }];
    });
}

/** `00:01:23:07` */
export function timecode(frame: number, fps: number): string {
  const f = Math.max(0, Math.round(frame));
  const two = (n: number) => String(n).padStart(2, "0");
  const s = Math.floor(f / fps);
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f % fps)}`;
}
