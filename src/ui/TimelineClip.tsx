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
const RATE = 50;
const PEAK_FILE = ".peaks2";
/** Pictures in the strip of a video, see `media::strip_count`. */
const stripCount = (duration: number) => Math.min(150, Math.max(1, Math.ceil(duration)));

interface Visible {
  /** Pixels from the clip's left edge that are on screen. */
  from: number;
  to: number;
  width: number;
}

/** The waveform: one row for mono, two for stereo, bars mirrored around the middle of their row. */
function Wave({ clip, peaks, fps, height, visible }: { clip: Clip; peaks: Uint8Array; fps: number; height: number; visible: Visible }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = Math.max(1, Math.ceil(visible.to - visible.from));
  const channels = Math.max(1, Math.min(2, peaks[0] ?? 1));
  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.clearRect(0, 0, span, height);
    ctx.fillStyle = getComputedStyle(canvas.current!).color;
    const row = height / channels;
    const sample = (x: number) => (clip.offset + sourceSpan(clip, (x / visible.width) * clip.duration, fps)) * RATE;
    const blocks = (peaks.length - 1) / channels;
    for (let x = 0; x < span; x += 2) {
      const a = Math.floor(sample(visible.from + x));
      const b = Math.max(a + 1, Math.floor(sample(visible.from + x + 2)));
      const volume = valueAt(clip.keys.volume, ((visible.from + x) / visible.width) * clip.duration, clip.volume);
      for (let c = 0; c < channels; c++) {
        let peak = 0;
        for (let i = a; i < b && i < blocks; i++) peak = Math.max(peak, peaks[1 + i * channels + c] ?? 0);
        const h = Math.max(1, Math.min(row, Math.sqrt(peak / 255) * volume * row));
        ctx.fillRect(x, c * row + (row - h) / 2, 1.4, h);
      }
    }
  }, [clip, peaks, fps, height, span, channels, visible.from, visible.width]);
  return <canvas ref={canvas} className="wave" width={span} height={height} style={{ left: visible.from, width: span, height }} />;
}

/** The pictures of a video side by side, or one picture over and over for an image. */
function Thumbs({ clip, media, fps, height, visible }: { clip: Clip; media: Media; fps: number; height: number; visible: Visible }) {
  const tile = Math.max(24, (height * (media.width && media.height ? media.width / media.height : 16 / 9)));
  if (media.kind === "image") {
    const url = `url("${convertFileSrc(media.preview ?? media.path)}")`;
    return <i className="thumb-tile" style={{ left: 0, width: visible.width, backgroundImage: url, backgroundSize: `${tile}px 100%`, backgroundRepeat: "repeat-x" }} />;
  }
  const count = stripCount(media.duration);
  const url = `url("${convertFileSrc(media.strip!)}")`;
  const first = Math.floor(visible.from / tile);
  const last = Math.ceil(visible.to / tile);
  return Array.from({ length: Math.max(0, last - first) }, (_, n) => {
    const x = (first + n) * tile;
    // The picture in the middle of the tile, not at its left edge.
    const at = clip.offset + sourceSpan(clip, ((x + tile / 2) / visible.width) * clip.duration, fps);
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
  /** Height of the clip's lane in pixels. */
  height: number;
  /** Colour of the group the clip belongs to. */
  group?: string;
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
      className={p.classes}
      data-clip={clip.id}
      style={{ left: p.left, width }}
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
