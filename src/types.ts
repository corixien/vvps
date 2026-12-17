/** Mirrors the Rust model. Timeline positions are frames, source times seconds. */
export type MediaKind = "video" | "audio" | "image" | "graphic" | "adjustment";

export interface Media {
  id: string;
  name: string;
  path: string;
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  preview: string | null;
  full: string | null;
  error: string | null;
  revision: number;
  peaks: string | null;
  strip: string | null;
}

export type Ease = "linear" | "smooth" | "in" | "out" | "hold" | "back" | "elastic" | "bounce" | "bezier";

/** Handles of a free curve to the next key, like CSS `cubic-bezier(x1, y1, x2, y2)`. */
export type Handles = [number, number, number, number];

export interface Key {
  /** Frames after the start of the clip. */
  t: number;
  v: number;
  e: Ease;
  b?: Handles;
}

export interface Effect {
  id: string;
  kind: string;
  on: boolean;
  params: Record<string, string | number>;
}

export type Blend = "normal" | "multiply" | "screen" | "add" | "overlay" | "darken" | "lighten" | "difference" | "softlight";

export interface Clip {
  id: string;
  media: string;
  start: number;
  duration: number;
  offset: number;
  speed: number;
  volume: number;
  opacity: number;
  scale: number;
  x: number;
  y: number;
  rotation: number;
  brightness: number;
  contrast: number;
  saturation: number;
  cropLeft: number;
  cropTop: number;
  cropRight: number;
  cropBottom: number;
  pan: number;
  blend: Blend;
  fit: "cover" | "contain";
  fadeIn: number;
  fadeOut: number;
  transition: Transition | null;
  /** The end of the clip; on a cut it is the same one as the `transition` of the next clip. */
  transitionOut?: Transition | null;
  color?: string | null;
  label?: string | null;
  params: Record<string, string | number>;
  keys: Record<string, Key[]>;
  effects: Effect[];
  /** Clips with the same group are selected, moved and trimmed together. */
  group?: string;
}

export interface Transition {
  id: string;
  duration: number;
  /** -1 entirely before the cut, 0 centred, 1 entirely after it. */
  offset?: number;
}

export interface Track {
  id: string;
  kind: "video" | "audio";
  name: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  solo?: boolean;
  /** Height of the lane in pixels; absent follows the size setting. */
  height?: number;
  volume: number;
  clips: Clip[];
}

export interface Marker {
  id: string;
  at: number;
  text: string;
  done: boolean;
}

export interface Word {
  s: number;
  e: number;
  w: string;
}

export interface Caption {
  id: string;
  /** Empty for captions written by hand, which use timeline seconds. */
  media: string;
  start: number;
  end: number;
  text: string;
  words?: Word[];
}

export interface CaptionStyle {
  look: "ruhig" | "box" | "wort";
  size: number;
  y: number;
  accent: string;
  visible: boolean;
}

export interface LibraryItem {
  id: string;
  file: string;
  kind: "sfx" | "musik";
  category: string;
  title: string;
  creator: string;
  tags: string[];
  mood: string[];
  bpm: number | null;
  duration: number;
  gain: number;
  license: string;
  credit: string | null;
  quality: number;
  issues: string[];
  rating: number;
}

export interface LibraryStatus {
  root: string;
  sfx: number;
  musik: number;
  categories: { kind: "sfx" | "musik"; name: string; count: number }[];
  missing: number;
  missingBytes: number;
}

/** A result of the online search. */
export interface OnlineSound {
  id: string;
  title: string;
  creator: string;
  license: string;
  seconds: number;
  megabytes: number;
  page: string;
}

export interface Beats {
  bpm: number;
  first: number;
}

export interface Project {
  name: string;
  width: number;
  height: number;
  fps: number;
  tracks: Track[];
  markers: Marker[];
  /** Beat grids by media id, in seconds of the source. */
  beats?: Record<string, Beats>;
  captions: Caption[];
  captionStyle: CaptionStyle;
  markIn: number | null;
  markOut: number | null;
  media: Media[];
  /** The look of the graphics; absent for the standard design. */
  design?: import("./engine/design").Design;
}

export interface EditorState {
  dir: string;
  file: string;
  project: Project;
  canUndo: boolean;
  canRedo: boolean;
  /** Names of the undo steps (oldest first) and of the redo steps (next first). */
  history: { undo: string[]; redo: string[] };
  /** Clips with audio effects and the processed sound, `null` while it is made. */
  processed: Record<string, string | null>;
  /** Media whose file is gone. */
  missing: string[];
}

export interface ExportStatus {
  state: "" | "rendering" | "mixing" | "done" | "error";
  progress: number;
  path: string;
  message: string;
}

export interface ExportOptions {
  name: string;
  folder: string | null;
  format: "mp4" | "hevc" | "webm" | "prores" | "gif" | "mp3" | "wav";
  width: number;
  height: number;
  fps: number;
  quality: "small" | "good" | "best";
  framing: "crop" | "bars" | "blur";
  from: number | null;
  to: number | null;
  mute: boolean;
  audioBitrate: number;
  burnCaptions: boolean;
  srt: boolean;
}

export interface ExportPlan {
  options: ExportOptions;
  width: number;
  height: number;
  renderWidth: number;
  renderHeight: number;
  fps: number;
  from: number;
  to: number;
  bitrate: number;
  burnCaptions: boolean;
}

export interface Job {
  state: "" | "running" | "done" | "error";
  what: "" | "install" | "transcribe" | "library";
  progress: number;
  message: string;
}

export interface SpeechStatus {
  engine: boolean;
  engineSize: number;
  engineSource: string;
  models: { id: string; file: string; size: number; about: string; installed: boolean }[];
}

export interface Recent {
  dir: string;
  name: string;
  opened: number;
  thumb: string | null;
}

export const clipEnd = (clip: Clip) => clip.start + clip.duration;

export const projectLength = (project: Project) =>
  Math.max(0, ...project.tracks.flatMap((t) => t.clips.map(clipEnd)));
