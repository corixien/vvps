/** Live preview: one media element per clip near the playhead, drawn by the compositor. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { clipEnd, type Clip, type Media, type Project } from "../types";
import type { Compositor, DrawLayer, Picture, Source } from "./compositor";
import { layersAt, soundsAt, sourceTime, viewsOf, type View } from "./timeline";

interface Element {
  media: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
  src: string;
}

const fileOf = (media: Media) => media.preview;

export class Player {
  private elements = new Map<string, Element>();
  private waitingSince = 0;

  constructor(private compositor: Compositor) {}

  private element(clip: Clip, media: Media): Element | null {
    const file = fileOf(media);
    if (!file) return null;
    // Stills are shared, moving media needs its own playhead per clip.
    const key = media.kind === "image" ? `image:${media.id}` : clip.id;
    let entry = this.elements.get(key);
    if (entry && entry.src !== file) {
      this.drop(key);
      entry = undefined;
    }
    if (!entry) {
      const el =
        media.kind === "image" ? new Image() : document.createElement(media.kind === "video" ? "video" : "audio");
      el.crossOrigin = "anonymous";
      el.src = convertFileSrc(file);
      if (!(el instanceof HTMLImageElement)) {
        el.preload = "auto";
        if (el instanceof HTMLVideoElement) el.playsInline = true;
      }
      entry = { media: el, src: file };
      this.elements.set(key, entry);
    }
    return entry;
  }

  private drop(key: string) {
    const el = this.elements.get(key)?.media;
    if (el && !(el instanceof HTMLImageElement)) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    this.elements.delete(key);
  }

  private picture(view: View): Picture | null {
    const el = this.element(view.clip, view.media)?.media;
    if (el instanceof HTMLImageElement) {
      return el.complete && el.naturalWidth ? { image: el, width: el.naturalWidth, height: el.naturalHeight } : null;
    }
    if (el instanceof HTMLVideoElement) {
      return el.readyState >= 2 ? { image: el, width: el.videoWidth, height: el.videoHeight } : null;
    }
    return null;
  }

  /** Brings every element to `frame` and draws the picture there. */
  show(project: Project, frame: number, playing: boolean) {
    const fps = project.fps;
    const layers = layersAt(project, frame);
    const views = layers.flatMap(viewsOf);
    const sounds = soundsAt(project, frame);

    // What runs now: the source time and volume per clip.
    const active = new Map<string, { clip: Clip; media: Media; time: number; volume: number }>();
    for (const v of views) active.set(v.clip.id, { clip: v.clip, media: v.media, time: v.time, volume: 0 });
    for (const s of sounds) {
      active.set(s.clip.id, { clip: s.clip, media: s.media, time: s.time, volume: s.volume });
    }

    // Load what comes within the next moments so cuts do not stall.
    const keep = new Set<string>();
    const media = new Map(project.media.map((m) => [m.id, m]));
    for (const clip of project.tracks.flatMap((t) => t.clips)) {
      const source = media.get(clip.media);
      const near = clipEnd(clip) >= frame - fps && clip.start <= frame + fps * 2;
      if (!source || !(near || active.has(clip.id))) continue;
      const entry = this.element(clip, source);
      if (!entry) continue;
      const key = source.kind === "image" ? `image:${source.id}` : clip.id;
      keep.add(key);
      const el = entry.media;
      if (el instanceof HTMLImageElement) continue;

      const now = active.get(clip.id);
      const target = now?.time ?? sourceTime(clip, source, Math.max(frame, clip.start), fps);
      el.volume = Math.min(1, now?.volume ?? 0);
      el.muted = !now?.volume;
      el.playbackRate = Math.min(16, Math.max(0.0625, clip.speed));
      // In a transition without spare material the frame is held instead of played.
      const raw = clip.offset + ((frame - clip.start) / fps) * clip.speed;
      if (playing && now && raw >= 0 && raw < source.duration) {
        if (el.paused) {
          el.currentTime = target;
          void el.play().catch(() => {});
        } else if (!el.seeking && Math.abs(el.currentTime - target) > 0.2) {
          el.currentTime = target;
        }
      } else {
        if (!el.paused) el.pause();
        if (!el.seeking && Math.abs(el.currentTime - target) > 0.5 / fps) el.currentTime = target;
      }
    }
    for (const key of this.elements.keys()) if (!keep.has(key)) this.drop(key);

    let missing = false;
    const source = (view: View | null): Source | null => {
      if (!view) return null;
      const picture = this.picture(view);
      if (!picture) missing = true;
      return picture && { picture, look: view.look };
    };
    const drawn: DrawLayer[] = [];
    for (const layer of layers) {
      if (layer.kind === "clip") {
        const s = source(layer.view);
        if (s) drawn.push({ kind: "clip", source: s });
      } else {
        drawn.push({
          kind: "transition",
          id: layer.id,
          progress: layer.progress,
          from: source(layer.from),
          to: source(layer.to),
        });
      }
    }
    // Keep the last picture while a video is still seeking, but not for ever.
    const time = performance.now();
    this.waitingSince = missing ? this.waitingSince || time : 0;
    if (!missing || time - this.waitingSince > 600) this.compositor.render(drawn);
  }

  dispose() {
    for (const key of [...this.elements.keys()]) this.drop(key);
  }
}
