/** Live preview: one media element per clip near the playhead, drawn by the compositor. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { clipEnd, type Clip, type Media, type Project } from "../types";
import { drawCaption, shownCaptions, wordAt, type Shown } from "./captions";
import type { Compositor, DrawLayer, Picture, Source } from "./compositor";
import type { Design } from "./design";
import { graphicFor } from "./graphics";
import { sourceSpan, speedAt } from "./keyframes";
import { loadLuts } from "./luts";
import { hasAudioEffects, layersAt, soundsAt, sourceTime, viewsOf, type View } from "./timeline";

export interface Show {
  playing: boolean;
  /** Processed sound of clips with audio effects. */
  processed: Record<string, string | null>;
  /** Decode the originals instead of the small proxies. */
  full: boolean;
  /** Playback speed of the preview. */
  rate: number;
}

interface Element {
  media: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
  src: string;
  gain?: GainNode;
  pan?: StereoPannerNode;
}

/** The latest frame of a graphic clip; the next one is drawn in the background. */
interface Drawing {
  key: string;
  bitmap: ImageBitmap | null;
  busy: boolean;
}

const plain = { fit: "contain" as const, scale: 1, x: 0, y: 0, rotation: 0, brightness: 0, contrast: 1, saturation: 1, crop: [0, 0, 0, 0] as [number, number, number, number], alpha: 1 };

export class Player {
  private elements = new Map<string, Element>();
  private waitingSince = 0;
  private drawings = new Map<string, Drawing>();
  private audio: AudioContext | null = null;
  private caption: { key: string; canvas: OffscreenCanvas } | null = null;
  private master: { input: GainNode; left: AnalyserNode; right: AnalyserNode; buffer: Float32Array<ArrayBuffer> } | null = null;
  private design: Design | undefined;
  private designKey = "";
  private captions: { of: Project; list: Shown[] } | null = null;

  constructor(
    readonly compositor: Compositor,
    private report: (error: unknown) => void,
  ) {}

  private graphic(view: View): Picture | null {
    let drawing = this.drawings.get(view.clip.id);
    if (!drawing) this.drawings.set(view.clip.id, (drawing = { key: "", bitmap: null, busy: false }));
    const { width, height } = this.compositor.canvas;
    const { time: t, duration } = view;
    const params = view.clip.params;
    const key = JSON.stringify([view.media.revision, t.toFixed(3), duration, params, width, height, this.designKey]);
    if (drawing.key !== key && !drawing.busy) {
      const target = drawing;
      target.busy = true;
      graphicFor(view.media)
        .render({ t, duration, params, width, height, design: this.design })
        .then((bitmap) => {
          target.bitmap?.close();
          target.bitmap = bitmap;
        })
        // A broken graphic is reported once and retried only when something changes.
        .catch(this.report)
        .finally(() => {
          target.key = key;
          target.busy = false;
        });
    }
    const image = drawing.bitmap;
    return image && { image, width: image.width, height: image.height };
  }

  private element(key: string, file: string, tag: "video" | "audio" | "img"): Element {
    let entry = this.elements.get(key);
    if (entry && entry.src !== file) {
      this.drop(key);
      entry = undefined;
    }
    if (!entry) {
      const el = tag === "img" ? new Image() : document.createElement(tag);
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
    const entry = this.elements.get(key);
    const el = entry?.media;
    if (el && !(el instanceof HTMLImageElement)) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    entry?.gain?.disconnect();
    entry?.pan?.disconnect();
    this.elements.delete(key);
  }

  /** Everything that is heard passes here, so its level can be shown. */
  private output(audio: AudioContext): AudioNode {
    if (!this.master) {
      const input = audio.createGain();
      const split = audio.createChannelSplitter(2);
      const left = audio.createAnalyser();
      const right = audio.createAnalyser();
      left.fftSize = right.fftSize = 1024;
      input.connect(audio.destination);
      input.connect(split);
      split.connect(left, 0);
      split.connect(right, 1);
      this.master = { input, left, right, buffer: new Float32Array(1024) };
    }
    return this.master.input;
  }

  /** The loudest recent sample of the left and right channel, 0 to 1 and beyond. */
  levels(): [number, number] {
    const m = this.master;
    if (!m) return [0, 0];
    const peak = (node: AnalyserNode) => {
      node.getFloatTimeDomainData(m.buffer);
      let top = 0;
      for (const v of m.buffer) top = Math.max(top, Math.abs(v));
      return top;
    };
    return [peak(m.left), peak(m.right)];
  }

  /** Volume above 100 % and left/right need WebAudio. */
  private level(entry: Element, volume: number, pan: number) {
    const el = entry.media as HTMLMediaElement;
    if (!entry.gain) {
      if (!this.audio) {
        el.muted = !volume;
        el.volume = Math.min(1, volume);
        return;
      }
      entry.gain = this.audio.createGain();
      entry.pan = this.audio.createStereoPanner();
      this.audio.createMediaElementSource(el).connect(entry.gain).connect(entry.pan).connect(this.output(this.audio));
    }
    el.muted = false;
    el.volume = 1;
    entry.gain.gain.value = volume;
    entry.pan!.pan.value = Math.min(1, Math.max(-1, pan));
  }

  private sync(entry: Element, clip: Clip, media: Media, frame: number, fps: number, running: boolean, target: number, rate: number) {
    const el = entry.media;
    if (el instanceof HTMLImageElement) return;
    const speed = speedAt(clip, Math.max(0, frame - clip.start)) * rate;
    el.playbackRate = Math.min(16, Math.max(0.0625, speed));
    // In a transition without spare material the frame is held instead of played.
    const raw = clip.offset + sourceSpan(clip, frame - clip.start, fps);
    if (running && raw >= 0 && raw < media.duration) {
      if (el.paused) {
        el.currentTime = target;
        void el.play().catch(() => {});
      } else if (!el.seeking && Math.abs(el.currentTime - target) > 0.2 * Math.max(1, speed)) {
        el.currentTime = target;
      }
    } else {
      if (!el.paused) el.pause();
      if (!el.seeking && Math.abs(el.currentTime - target) > 0.5 / fps) el.currentTime = target;
    }
  }

  private captionLayer(project: Project, frame: number): DrawLayer | null {
    const style = project.captionStyle;
    if (!style.visible || !project.captions.length) return null;
    if (this.captions?.of !== project) this.captions = { of: project, list: shownCaptions(project) };
    const time = frame / project.fps;
    const found = this.captions.list.filter((c) => c.from <= time && time < c.to).pop();
    if (!found) return null;
    const { width, height } = this.compositor.canvas;
    const word = style.look === "wort" ? wordAt(found, time) : 0;
    const key = JSON.stringify([found.id, found.text, word, width, height, style]);
    if (this.caption?.key !== key) {
      const canvas = this.caption?.canvas ?? new OffscreenCanvas(width, height);
      canvas.width = width;
      canvas.height = height;
      drawCaption(canvas.getContext("2d")!, found, style, time);
      this.caption = { key, canvas };
    }
    return { kind: "clip", source: { picture: { image: this.caption.canvas, width, height }, look: plain } };
  }

  /** Brings every element to `frame` and draws the picture there. */
  show(project: Project, frame: number, { playing, processed, full, rate }: Show) {
    const fps = project.fps;
    if (project.design !== this.design) {
      this.design = project.design;
      this.designKey = JSON.stringify(project.design ?? null);
    }
    if (playing) {
      this.audio ??= new AudioContext();
      if (this.audio.state === "suspended") void this.audio.resume();
    }
    const layers = layersAt(project, frame);
    const views = layers.flatMap(viewsOf);
    const viewed = new Map(views.map((v) => [v.clip.id, v]));
    const sounds = new Map(soundsAt(project, frame).map((s) => [s.clip.id, s]));
    for (const loading of loadLuts(layers)) void loading.catch(this.report);

    // Load what comes within the next moments so cuts do not stall.
    const keep = new Set<string>();
    const media = new Map(project.media.map((m) => [m.id, m]));
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        const source = media.get(clip.media);
        const near = clipEnd(clip) >= frame - fps && clip.start <= frame + fps * 2;
        if (!source || !(near || viewed.has(clip.id))) continue;
        if (source.kind === "graphic") {
          graphicFor(source);
          keep.add(clip.id);
          continue;
        }
        const view = viewed.get(clip.id);
        const sound = sounds.get(clip.id);
        const at = sourceTime(clip, source, Math.max(frame, clip.start), fps);
        const fx = hasAudioEffects(clip) ? processed[clip.id] : null;
        const volume = sound?.volume ?? 0;
        const file = full ? (source.full ?? source.preview) : source.preview;

        if (track.kind === "video" && source.kind !== "audio" && file) {
          const key = source.kind === "image" ? `image:${source.id}` : `v:${clip.id}`;
          keep.add(key);
          const entry = this.element(key, file, source.kind === "image" ? "img" : "video");
          if (source.kind === "video") {
            // Its own sound, unless a processed copy plays instead.
            this.level(entry, fx ? 0 : volume, sound?.pan ?? 0);
            this.sync(entry, clip, source, frame, fps, playing && (!!view || !!sound), view?.time ?? at, rate);
          }
        }
        const soundFile = fx ?? (track.kind === "audio" ? source.preview : null);
        if (soundFile && source.hasAudio) {
          const key = `a:${clip.id}`;
          keep.add(key);
          const entry = this.element(key, soundFile, "audio");
          this.level(entry, volume, sound?.pan ?? 0);
          this.sync(entry, clip, source, frame, fps, playing && !!sound, sound?.time ?? at, rate);
        }
      }
    }
    for (const key of this.elements.keys()) if (!keep.has(key)) this.drop(key);
    for (const [key, drawing] of this.drawings) {
      if (keep.has(key)) continue;
      drawing.bitmap?.close();
      this.drawings.delete(key);
    }

    let missing = false;
    const picture = (view: View): Picture | null => {
      if (view.media.kind === "graphic") return this.graphic(view);
      if (view.media.kind === "adjustment") return null;
      const key = view.media.kind === "image" ? `image:${view.media.id}` : `v:${view.clip.id}`;
      const el = this.elements.get(key)?.media;
      let found: Picture | null = null;
      if (el instanceof HTMLImageElement) {
        if (el.complete && el.naturalWidth) found = { image: el, width: el.naturalWidth, height: el.naturalHeight };
      } else if (el instanceof HTMLVideoElement) {
        if (el.readyState >= 2) found = { image: el, width: el.videoWidth, height: el.videoHeight };
      }
      if (!found) missing = true;
      return found;
    };
    const source = (view: View | null): Source | null => {
      const found = view && picture(view);
      return view && found ? { picture: found, look: view.look, effects: view.effects, blend: view.blend } : null;
    };
    const drawn: DrawLayer[] = [];
    for (const layer of layers) {
      if (layer.kind === "clip") {
        const s = source(layer.view);
        if (s) drawn.push({ kind: "clip", source: s });
      } else if (layer.kind === "adjust") {
        const { look, effects, blend } = layer.view;
        drawn.push({ kind: "adjust", look, effects, blend });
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
    const caption = this.captionLayer(project, frame);
    if (caption) drawn.push(caption);
    // Keep the last picture while a video is still seeking, but not for ever.
    const time = performance.now();
    this.waitingSince = missing ? this.waitingSince || time : 0;
    if (!missing || time - this.waitingSince > 600) this.compositor.render(drawn, frame / fps);
  }

  /** Lets go of every file, so the project folder can be renamed. */
  release() {
    for (const key of [...this.elements.keys()]) this.drop(key);
  }

  dispose() {
    this.release();
    for (const drawing of this.drawings.values()) drawing.bitmap?.close();
    this.drawings.clear();
    void this.audio?.close();
  }
}
