/** Mirrors the Rust model. Timeline positions are frames, source times seconds. */
export type MediaKind = "video" | "audio" | "image" | "graphic";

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
}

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
  fit: "cover" | "contain";
  fadeIn: number;
  fadeOut: number;
  transition: { id: string; duration: number } | null;
  params: Record<string, string | number>;
}

export interface Track {
  id: string;
  kind: "video" | "audio";
  muted: boolean;
  hidden: boolean;
  clips: Clip[];
}

export interface Marker {
  id: string;
  at: number;
  text: string;
  done: boolean;
}

export interface Project {
  name: string;
  width: number;
  height: number;
  fps: number;
  tracks: Track[];
  markers: Marker[];
  media: Media[];
}

export interface EditorState {
  dir: string;
  project: Project;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ExportStatus {
  state: "" | "rendering" | "mixing" | "done" | "error";
  progress: number;
  path: string;
  message: string;
}

export const clipEnd = (clip: Clip) => clip.start + clip.duration;

export const projectLength = (project: Project) =>
  Math.max(0, ...project.tracks.flatMap((t) => t.clips.map(clipEnd)));
