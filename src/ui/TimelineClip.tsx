/** One clip on the timeline: thumbnails, waveform, fades and keyframes. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { memo, useEffect, useRef, useState } from "react";
import { sourceSpan, valueAt } from "../engine/keyframes";
import { byId } from "../engine/transitions";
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

/** Peaks per second in the file, see `media::peaks`. */
const RATE = 50;

interface Visible {
  /** Pixels from the clip's left edge that are on screen. */
  from: number;
  to: number;
  width: number;
}

function Wave({ clip, peaks, fps, height, visible }: { clip: Clip; peaks: Uint8Array; fps: number; height: number; visible: Visible }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = Math.max(1, Math.ceil(visible.to - visible.from));
  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.clearRect(0, 0, span, height);
    ctx.fillStyle = getComputedStyle(canvas.current!).color;
    const sample = (x: number) => (clip.offset + sourceSpan(clip, (x / visible.width) * clip.duration, fps)) * RATE;
    for (let x = 0; x < span; x += 2) {
      const a = Math.floor(sample(visible.from + x));
      const b = Math.max(a + 1, Math.floor(sample(visible.from + x + 2)));
      let peak = 0;
      for (let i = a; i < b && i < peaks.length; i++) peak = Math.max(peak, peaks[i] ?? 0);
      const volume = valueAt(clip.keys.volume, ((visible.from + x) / visible.width) * clip.duration, clip.volume);
      const h = Math.min(height, Math.sqrt(peak / 255) * volume * height);
      ctx.fillRect(x, height - h, 1.4, h);
    }
  }, [clip, peaks, fps, height, span, visible.from, visible.width]);
  return <canvas ref={canvas} className="wave" width={span} height={height} style={{ left: visible.from, width: span, height }} />;
}

function Thumbs({ clip, media, fps, height, visible }: { clip: Clip; media: Media; fps: number; height: number; visible: Visible }) {
  const count = Math.min(40, Math.max(1, Math.ceil(media.duration / 2)));
  const tile = (height * 16) / 9;
  const url = `url("${convertFileSrc(media.strip!)}")`;
  const first = Math.floor(visible.from / tile);
  const last = Math.ceil(visible.to / tile);
  return Array.from({ length: Math.max(0, last - first) }, (_, n) => {
    const x = (first + n) * tile;
    const at = clip.offset + sourceSpan(clip, (x / visible.width) * clip.duration, fps);
    const index = Math.min(count - 1, Math.max(0, Math.floor((at / Math.max(0.001, media.duration)) * count)));
    return (
      <i
        key={first + n}
        className="thumb-tile"
        style={{ left: x, width: tile, backgroundImage: url, backgroundSize: `${count * 100}% 100%`, backgroundPositionX: `${count > 1 ? (index / (count - 1)) * 100 : 0}%` }}
      />
    );
  });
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
  onDown: (e: React.PointerEvent, mode: "move" | "start" | "end" | "fadeIn" | "fadeOut") => void;
  onMenu: (e: React.MouseEvent) => void;
  onKey: (frame: number) => void;
  onOpen: () => void;
}

export const ClipView = memo(function ClipView(p: ClipViewProps) {
  const { clip, media, track, width, fps } = p;
  const height = track.kind === "video" ? 48 : 38;
  const from = Math.max(0, p.viewLeft - p.left - 100);
  const to = Math.min(width, p.viewLeft + p.viewWidth - p.left + 100);
  const visible: Visible = { from, to: Math.max(from, to), width };
  const peaks = usePeaks(media?.hasAudio ? media.peaks : null);
  const keyTimes = [...new Set(Object.values(clip.keys).flatMap((keys) => keys.map((k) => k.t)))];
  const fade = (frames: number) => (frames / clip.duration) * width;
  const effects = clip.effects.filter((e) => e.on).length;

  return (
    <div
      className={p.classes}
      data-clip={clip.id}
      style={{ left: p.left, width }}
      onPointerDown={(e) => p.onDown(e, "move")}
      onContextMenu={p.onMenu}
      onDoubleClick={p.onOpen}
    >
      {track.kind === "video" && media?.strip && <Thumbs clip={clip} media={media} fps={fps} height={height} visible={visible} />}
      {peaks && <Wave clip={clip} peaks={peaks} fps={fps} height={track.kind === "video" ? 16 : height - 6} visible={visible} />}
      {clip.transition && <span className="cut" data-tip={byId(clip.transition.id).name} style={{ width: Math.max(10, fade(clip.transition.duration / 2)) }} />}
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
