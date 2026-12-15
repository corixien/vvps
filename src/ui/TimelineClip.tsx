/** One clip on the timeline: thumbnails, waveform, fades and keyframes. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { memo, useEffect, useRef, useState } from "react";
import { sourceSpan, valueAt } from "../engine/keyframes";
import type { Clip, Media, Track } from "../types";

const peakFiles = new Map<string, Promise<Uint8Array>>();

function usePeaks(path: string | null | undefined): Uint8Array | null {
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let stale = false;
    setPeaks(null);
    if (!path) return;
    let loading = peakFiles.get(path);
    if (!loading) {
      loading = fetch(convertFileSrc(path)).then(async (r) => new Uint8Array(await r.arrayBuffer()));
      loading.catch(() => peakFiles.delete(path));
      peakFiles.set(path, loading);
    }
    void loading.then((data) => !stale && setPeaks(data), () => {});
    return () => {
      stale = true;
    };
  }, [path]);
  return peaks;
}

/** Peaks per second in the file, see `media::peaks`. The first byte is the number of channels. */
const RATE = 400;
const PEAK_FILE = ".peaks3";
/** Pictures in the strip of a video and their size, see `media::strip_count` and `media::strip`. */
const stripCount = (duration: number) => Math.min(150, Math.max(1, Math.ceil(duration * 2)));
const TILE_W = 256;
const TILE_H = 144;

interface Visible {
  /** Pixels from the clip's left edge that are on screen. */
  from: number;
  to: number;
  width: number;
}

const pictures = new Map<string, Promise<HTMLImageElement>>();

function usePicture(url: string | null): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let stale = false;
    setImage(null);
    if (!url) return;
    let loading = pictures.get(url);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Bild nicht geladen"));
        el.src = url;
      });
      loading.catch(() => pictures.delete(url));
      pictures.set(url, loading);
    }
    void loading.then((el) => !stale && setImage(el), () => {});
    return () => {
      stale = true;
    };
  }, [url]);
  return image;
}

/** Loudness as 0 to 1: 0 dB is the top, -54 dB the bottom, so quiet parts still show. */
const level = (byte: number) => (byte <= 0 ? 0 : Math.min(1, Math.max(0, (20 * Math.log10(byte / 255) + 54) / 54)));

/**
 * The waveform: one row for mono, two for stereo. A light shape shows the peaks and a
 * darker one the average, so louder and quieter parts can be told apart at any zoom.
 */
function Wave({ clip, peaks, fps, height, visible }: { clip: Clip; peaks: Uint8Array; fps: number; height: number; visible: Visible }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = Math.max(1, Math.ceil(visible.to - visible.from));
  const channels = Math.max(1, Math.min(2, peaks[0] ?? 1));
  useEffect(() => {
    const el = canvas.current!;
    const scale = Math.min(2, devicePixelRatio || 1);
    el.width = Math.ceil(span * scale);
    el.height = Math.ceil(height * scale);
    const ctx = el.getContext("2d")!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, span, height);
    const color = getComputedStyle(el).color;
    const row = height / channels;
    const sample = (x: number) => (clip.offset + sourceSpan(clip, (x / visible.width) * clip.duration, fps)) * RATE;
    const blocks = (peaks.length - 1) / channels;
    const top = new Float32Array(span + 1);
    const body = new Float32Array(span + 1);
    for (let c = 0; c < channels; c++) {
      for (let x = 0; x <= span; x++) {
        const at = visible.from + x;
        const a = Math.floor(sample(at));
        const b = Math.max(a + 1, Math.floor(sample(at + 1)));
        const gain = valueAt(clip.keys.volume, (at / visible.width) * clip.duration, clip.volume);
        const stride = Math.max(1, Math.ceil((b - a) / 48));
        let peak = 0;
        let sum = 0;
        let n = 0;
        for (let i = a; i < b && i < blocks; i += stride) {
          const v = peaks[1 + i * channels + c] ?? 0;
          peak = Math.max(peak, v);
          sum += v;
          n++;
        }
        top[x] = level(peak * gain);
        body[x] = n ? level((sum / n) * gain) : 0;
      }
      const middle = c * row + row / 2;
      const shape = (values: Float32Array, alpha: number) => {
        ctx.beginPath();
        ctx.moveTo(0, middle);
        for (let x = 0; x <= span; x++) ctx.lineTo(x, middle - Math.max(0.5, values[x]! * (row / 2 - 0.5)));
        for (let x = span; x >= 0; x--) ctx.lineTo(x, middle + Math.max(0.5, values[x]! * (row / 2 - 0.5)));
        ctx.closePath();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fill();
      };
      shape(top, 0.42);
      shape(body, 0.95);
    }
    ctx.globalAlpha = 1;
  }, [clip, peaks, fps, height, span, channels, visible.from, visible.width]);
  return <canvas ref={canvas} className="wave" style={{ left: visible.from, width: span, height }} />;
}

/** The pictures of a video side by side, or one picture over and over for an image. */
function Thumbs({ clip, media, fps, height, visible }: { clip: Clip; media: Media; fps: number; height: number; visible: Visible }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = Math.max(1, Math.ceil(visible.to - visible.from));
  const file = media.kind === "image" ? (media.preview ?? media.path) : media.strip;
  const image = usePicture(file ? convertFileSrc(file) : null);
  // Every picture is 16:9 and cropped in the middle, so nothing is stretched.
  const tile = Math.max(24, Math.round((height * TILE_W) / TILE_H));
  useEffect(() => {
    if (!image) return;
    const el = canvas.current!;
    el.width = span;
    el.height = Math.round(height);
    const ctx = el.getContext("2d")!;
    ctx.clearRect(0, 0, span, height);
    ctx.imageSmoothingQuality = "high";
    const count = stripCount(media.duration);
    const first = Math.floor(visible.from / tile);
    const last = Math.ceil(visible.to / tile);
    for (let n = first; n < last; n++) {
      const x = Math.round(n * tile - visible.from);
      const w = Math.round((n + 1) * tile - visible.from) - x;
      if (media.kind === "image") {
        // The middle part of the picture with the shape of a tile.
        const want = TILE_W / TILE_H;
        const have = image.width / image.height;
        const sw = have > want ? image.height * want : image.width;
        const sh = have > want ? image.height : image.width / want;
        ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, 0, w, height);
      } else {
        // The picture in the middle of the tile, not at its left edge.
        const at = clip.offset + sourceSpan(clip, ((n * tile + tile / 2) / visible.width) * clip.duration, fps);
        const index = Math.min(count - 1, Math.max(0, Math.floor((at / Math.max(0.001, media.duration)) * count)));
        ctx.drawImage(image, index * TILE_W, 0, TILE_W, TILE_H, x, 0, w, height);
      }
    }
  }, [image, clip, media, fps, height, span, tile, visible.from, visible.width]);
  return <canvas ref={canvas} className="thumbs" style={{ left: visible.from, width: span, height }} />;
}

export interface ClipViewProps {
  clip: Clip;
  track: Track;
  media: Media | undefined;
  title: string;
  fps: number;
  left: number;
  width: number;
  /** Left edge and width of the visible part of the timeline in pixels. */
  viewLeft: number;
  viewWidth: number;
  classes: string;
  /** Height of the clip's lane in pixels. */
  height: number;
  /** Colour of the group the clip belongs to. */
  group?: string;
  /** The colour chosen for the clip. */
  color?: string | null;
  onDown: (e: React.PointerEvent, mode: "move" | "start" | "end" | "fadeIn" | "fadeOut") => void;
  onMenu: (e: React.MouseEvent) => void;
  onKey: (frame: number) => void;
  onOpen: () => void;
}

export const ClipView = memo(function ClipView(p: ClipViewProps) {
  const { clip, media, track, width, fps } = p;
  const inner = Math.max(20, p.height - 7);
  const from = Math.max(0, p.viewLeft - p.left - 100);
  const to = Math.min(width, p.viewLeft + p.viewWidth - p.left + 100);
  const visible: Visible = { from, to: Math.max(from, to), width };
  const peaks = usePeaks(media?.hasAudio && media.peaks?.endsWith(PEAK_FILE) ? media.peaks : null);
  const stereo = (peaks?.[0] ?? 1) > 1;
  const waveHeight = track.kind === "video" ? Math.min(Math.round(inner * 0.5), stereo ? 34 : 20) : inner - 4;
  const keyTimes = [...new Set(Object.values(clip.keys).flatMap((keys) => keys.map((k) => k.t)))];
  const fade = (frames: number) => (frames / clip.duration) * width;
  const effects = clip.effects.filter((e) => e.on).length;

  return (
    <div
      className={p.color ? `${p.classes} tinted` : p.classes}
      data-clip={clip.id}
      style={{ left: p.left, width, ...(p.color ? ({ "--tint": p.color } as React.CSSProperties) : {}) }}
      onPointerDown={(e) => p.onDown(e, "move")}
      onContextMenu={p.onMenu}
      onDoubleClick={p.onOpen}
    >
      {track.kind === "video" && media && (media.kind === "image" || media.strip) && <Thumbs clip={clip} media={media} fps={fps} height={inner} visible={visible} />}
      {peaks && <Wave clip={clip} peaks={peaks} fps={fps} height={waveHeight} visible={visible} />}
      {p.group && <span className="group-mark" style={{ background: p.group }} data-tip="Gruppe" />}
      {(clip.fadeIn > 0 || clip.fadeOut > 0) && (
        <svg className="fades" viewBox={`0 0 ${width} 10`} preserveAspectRatio="none">
          {clip.fadeIn > 0 && <path d={`M0 0H${fade(clip.fadeIn)}L0 10Z`} />}
          {clip.fadeOut > 0 && <path d={`M${width} 0H${width - fade(clip.fadeOut)}L${width} 10Z`} />}
        </svg>
      )}
      <span className="title">{p.title}</span>
      {(clip.speed !== 1 || clip.keys.speed) && <span className="badge">{clip.keys.speed ? "Rampe" : `${String(clip.speed).replace(".", ",")}×`}</span>}
      {effects > 0 && <span className="badge">fx {effects}</span>}
      {keyTimes.map((t) => (
        <span
          key={t}
          className="key-mark"
          style={{ left: fade(t) }}
          onPointerDown={(e) => {
            e.stopPropagation();
            p.onKey(clip.start + Math.min(t, clip.duration - 1));
          }}
        />
      ))}
      <span className="edge start" data-tip="Ziehen: kürzen · Umschalt: Rest rückt nach · Strg: Schnitt verschieben" onPointerDown={(e) => p.onDown(e, "start")} />
      <span className="edge end" data-tip="Ziehen: kürzen · Umschalt: Rest rückt nach" onPointerDown={(e) => p.onDown(e, "end")} />
      <span className="fade-handle in" data-tip="Einblenden" style={{ left: fade(clip.fadeIn) }} onPointerDown={(e) => p.onDown(e, "fadeIn")} />
      <span className="fade-handle out" data-tip="Ausblenden" style={{ right: fade(clip.fadeOut) }} onPointerDown={(e) => p.onDown(e, "fadeOut")} />
    </div>
  );
});
