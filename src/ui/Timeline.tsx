/** Ruler, tracks with their clips, subtitle and curve rows, playhead and zoom bar. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { run } from "../core";
import { shownCaptions, type Shown } from "../engine/captions";
import { timecode } from "../engine/timeline";
import { byId, TRANSITIONS } from "../engine/transitions";
import { clipEnd, projectLength, type Clip, type Project, type Track } from "../types";
import { drag, Slider } from "./controls";
import { Eye, EyeOff, Lock, More, Muted, Plus, Sound, Unlock } from "./Icons";
import { Dropdown, MenuList, type Item } from "./Menu";
import { ask, contextMenu } from "./Popups";
import { ClipView, type ClipViewProps } from "./TimelineClip";
import { MAX_ZOOM, MIN_ZOOM, ZoomBar } from "./ZoomBar";

export interface Pauses {
  track: string;
  ranges: { from: number; to: number; off?: boolean }[];
}

interface Props {
  /** With the current draft applied. */
  project: Project;
  frame: number;
  playing: boolean;
  selected: string[];
  select: (ids: string[]) => void;
  /** Clips Claude just touched. */
  touched: Set<string>;
  /** Readable names of graphics, by media id. */
  labels: Record<string, { name: string }>;
  zoom: number;
  scroll: number;
  setView: (zoom: number, scroll: number) => void;
  seek: (frame: number) => void;
  blade: boolean;
  /** Edges of clips, markers and the playhead pull things towards them. */
  snapOn: boolean;
  trackSize: TrackSize;
  pauses: Pauses | null;
  togglePause: (index: number) => void;
  clipItems: (clip: Clip, track: Track, frame: number) => Item[];
  laneItems: (track: Track, frame: number) => Item[];
  trackItems: (track: Track) => Item[];
  openPanel: () => void;
}

interface Drag {
  ids: string[];
  mode: "move" | "start" | "end" | "fadeIn" | "fadeOut";
  /** Frames moved, or the new fade length. */
  delta: number;
  track: string;
}

type Row = { kind: "captions"; height: number } | { kind: "track"; track: Track; height: number };

export type TrackSize = "s" | "m" | "l";
/** Height of a video and an audio track in pixels. */
export const TRACK_HEIGHTS: Record<TrackSize, [number, number]> = { s: [46, 34], m: [70, 52], l: [108, 84] };

const SNAP_PX = 8;

/** A colour for a group id, the same one every time. */
const groupColor = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 65% 62%)`;
};

/** Where the transition of `clips[i]` runs: on the cut to the clip before it, or from its start. */
function transitionSpan(clips: Clip[], i: number, duration = clips[i]!.transition!.duration) {
  const before = clips[i - 1];
  const joined = !!before && clipEnd(before) === clips[i]!.start;
  return { joined, begin: joined ? clips[i]!.start - Math.floor(duration / 2) : clips[i]!.start, duration };
}

export function Timeline(p: Props) {
  const { project, frame, zoom, scroll, setView, seek, selected, select } = p;
  const fps = project.fps;
  const px = (f: number) => (f / fps) * zoom;
  const lanes = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(800);
  const [dragging, setDrag] = useState<Drag | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** What is being dragged in the ruler, in frames, before it is saved. */
  const [rulerDrag, setRulerDrag] = useState<{ marker?: { id: string; at: number }; range?: [number | null, number | null] } | null>(null);
  const [transitionDrag, setTransitionDrag] = useState<{ clip: string; duration: number } | null>(null);
  const [pickedTransition, setPickedTransition] = useState<string | null>(null);
  const length = projectLength(project);
  const viewLeft = scroll * zoom;
  const names = new Map(project.media.map((m) => [m.id, m]));

  useLayoutEffect(() => {
    const el = lanes.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth || 800));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Frame under the pointer. */
  const frameAt = useCallback(
    (clientX: number) => Math.max(0, Math.round(((clientX - lanes.current!.getBoundingClientRect().left) / zoom + scroll) * fps)),
    [zoom, scroll, fps],
  );

  /** Nearest edge, marker or playhead within a few pixels. */
  const snap = (value: number, except: string[], off = false) => {
    if (!p.snapOn !== off) return value;
    const points = [
      0,
      frame,
      ...project.markers.map((m) => m.at),
      ...project.tracks.flatMap((t) => t.clips.filter((c) => !except.includes(c.id)).flatMap((c) => [c.start, clipEnd(c)])),
    ];
    let best = value;
    let distance = SNAP_PX;
    for (const point of points) {
      const d = Math.abs(px(point - value));
      if (d < distance) [best, distance] = [point, d];
    }
    return best;
  };

  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    seek(frameAt(e.clientX));
    drag(e, (m) => seek(frameAt(m.clientX)));
  };

  const clipDown = (e: React.PointerEvent, clip: Clip, track: Track, mode: Drag["mode"]) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (p.blade) {
      void run({ cmd: "split", at: frameAt(e.clientX) / fps, clip: clip.id });
      return;
    }
    if (mode === "move" && (e.ctrlKey || e.shiftKey)) {
      // A group is picked and dropped as a whole.
      const members = clip.group ? project.tracks.flatMap((t) => t.clips).filter((c) => c.group === clip.group).map((c) => c.id) : [clip.id];
      select(selected.includes(clip.id) ? selected.filter((id) => !members.includes(id)) : [...selected, ...members]);
      return;
    }
    const clickedAt = frameAt(e.clientX);
    const ids = mode === "move" && selected.includes(clip.id) ? [...selected.filter((id) => id !== clip.id), clip.id] : [clip.id];
    select(ids);
    if (track.locked) return;
    const moving = project.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id));
    const earliest = Math.min(...moving.map((c) => c.start));
    const origin = { x: e.clientX, y: e.clientY };
    let next: Drag | null = null;
    let ripple = false;
    let roll = false;
    drag(
      e,
      (m) => {
        if (!next && Math.abs(m.clientX - origin.x) < 4 && !(mode === "move" && Math.abs(m.clientY - origin.y) > 8)) return;
        const delta = Math.round(((m.clientX - origin.x) / zoom) * fps);
        ripple = m.shiftKey;
        roll = m.ctrlKey && mode === "start";
        let moved: number;
        let to = track.id;
        if (mode === "move") {
          const start = Math.max(0, clip.start + delta);
          const atStart = snap(start, ids, m.altKey);
          const snapped = atStart !== start ? atStart : snap(start + clip.duration, ids, m.altKey) - clip.duration;
          moved = Math.max(-earliest, snapped - clip.start);
          if (ids.length === 1) {
            const lane = document
              .elementsFromPoint(m.clientX, m.clientY)
              .find((el) => el instanceof HTMLElement && el.dataset.track && el.classList.contains("lane")) as HTMLElement | undefined;
            const target = project.tracks.find((t) => t.id === lane?.dataset.track);
            const fits = target && !target.locked && (target.kind === track.kind || (target.kind === "audio" && names.get(clip.media)?.hasAudio));
            to = fits ? target.id : (next?.track ?? track.id);
          }
        } else if (mode === "start") {
          moved = snap(clip.start + delta, ids, m.altKey) - clip.start;
          moved = Math.min(clip.duration - 1, Math.max(-clip.start, moved));
        } else if (mode === "end") {
          moved = Math.max(1 - clip.duration, snap(clipEnd(clip) + delta, ids, m.altKey) - clipEnd(clip));
        } else {
          const base = mode === "fadeIn" ? clip.fadeIn + delta : clip.fadeOut - delta;
          moved = Math.min(clip.duration, Math.max(0, base));
        }
        next = { ids, mode, delta: moved, track: to };
        setDrag(next);
      },
      () => {
        const done = next;
        if (!done) {
          // A plain click on one of several selected clips picks that one.
          if (mode === "move" && ids.length > 1) select([clip.id]);
          // A click anywhere puts the playhead there.
          if (mode === "move") seek(clickedAt);
          return;
        }
        const at = (f: number) => f / fps;
        const command =
          mode === "move"
            ? ids.length === 1
              ? { cmd: "move", clip: clip.id, at: at(clip.start + done.delta), track: done.track }
              : { cmd: "move_many", moves: moving.map((c) => ({ clip: c.id, at: at(c.start + done.delta) })) }
            : mode === "start"
              ? roll
                ? { cmd: "roll", clip: clip.id, at: at(clip.start + done.delta) }
                : { cmd: "trim", clip: clip.id, start: at(clip.start + done.delta), ripple }
              : mode === "end"
                ? { cmd: "trim", clip: clip.id, end: at(clipEnd(clip) + done.delta), ripple }
                : { cmd: "set_clip", clip: clip.id, [mode === "fadeIn" ? "fade_in" : "fade_out"]: at(done.delta) };
        void run(command).finally(() => setDrag(null));
      },
    );
  };

  /** On empty ground: a click moves the playhead, dragging selects what the box touches. */
  const laneDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    const kept = e.ctrlKey || e.shiftKey ? selected : [];
    let boxed = false;
    drag(
      e,
      (m) => {
        if (!boxed && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 5) return;
        boxed = true;
        const area = lanes.current!.getBoundingClientRect();
        const [x1, x2] = [Math.min(from.x, m.clientX), Math.max(from.x, m.clientX)];
        const [y1, y2] = [Math.min(from.y, m.clientY), Math.max(from.y, m.clientY)];
        setBox({ x: x1 - area.left, y: y1 - area.top, w: x2 - x1, h: y2 - y1 });
        const hit = [...lanes.current!.querySelectorAll<HTMLElement>(".clip")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < x2 && r.right > x1 && r.top < y2 && r.bottom > y1;
          })
          .map((el) => el.dataset.clip!);
        select([...new Set([...kept, ...hit])]);
      },
      () => {
        setBox(null);
        if (!boxed) {
          select(kept);
          seek(frameAt(from.x));
        }
      },
    );
  };

  // Wheel: Ctrl zooms around the pointer, Shift (or a sideways swipe) scrolls.
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      const body = el.querySelector(".tl-body")!;
      if (e.ctrlKey) {
        e.preventDefault();
        const at = Math.max(0, e.clientX - lanes.current!.getBoundingClientRect().left);
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
        setView(next, Math.max(0, scroll + at / zoom - at / next));
        return;
      }
      const sideways = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (sideways || body.scrollHeight <= body.clientHeight) {
        e.preventDefault();
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setView(zoom, Math.max(0, Math.min(length / fps + 2, scroll + delta / zoom)));
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, scroll, setView, length, fps]);

  // While playing, the view follows the playhead.
  useEffect(() => {
    if (!p.playing) return;
    const t = frame / fps;
    const view = width / zoom;
    if (t > scroll + view * 0.95 || t < scroll) setView(zoom, Math.max(0, t - view * 0.1));
  }, [frame, p.playing]);

  const rows: Row[] = [];
  const captions = project.captions.length ? shownCaptions(project) : [];
  if (captions.length) rows.push({ kind: "captions", height: 30 });
  for (const track of project.tracks) {
    rows.push({ kind: "track", track, height: TRACK_HEIGHTS[p.trackSize][track.kind === "video" ? 0 : 1] });
  }

  // Ruler steps that stay readable at any zoom.
  const step = [1 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600].find((s) => s * zoom >= 70) ?? 1800;
  const ticks: number[] = [];
  for (let i = Math.floor(scroll / step); i * step <= scroll + width / zoom; i++) ticks.push(i * step);
  const tickLabel = (s: number) => {
    const code = timecode(Math.round(s * fps), fps);
    return step < 0.5 ? code.slice(3) : code.slice(s >= 3600 ? 0 : 3, 8);
  };

  const points = rulerDrag?.range ?? [project.markIn, project.markOut];
  const range = points[0] !== null || points[1] !== null ? ([points[0] ?? 0, points[1] ?? length] as const) : null;

  const markerDown = (e: React.PointerEvent, id: string, at: number) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const from = e.clientX;
    let moved = false;
    let last = at;
    drag(
      e,
      (m) => {
        if (!moved && Math.abs(m.clientX - from) < 4) return;
        moved = true;
        last = snap(frameAt(m.clientX), [], m.altKey);
        setRulerDrag({ marker: { id, at: last } });
      },
      () => {
        setRulerDrag(null);
        if (moved) void run({ cmd: "update_marker", id, at: last / fps });
        else seek(at);
      },
    );
  };

  /** Drags the in point, the out point or the whole range. */
  const rangeDown = (e: React.PointerEvent, part: "in" | "out" | "move") => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const [a0, b0] = [project.markIn, project.markOut];
    const grabbed = frameAt(e.clientX);
    let moved = false;
    let next: [number | null, number | null] = [a0, b0];
    drag(
      e,
      (m) => {
        if (!moved && Math.abs(m.clientX - e.clientX) < 3) return;
        moved = true;
        const delta = frameAt(m.clientX) - grabbed;
        if (part === "in" && a0 !== null) next = [Math.max(0, Math.min((b0 ?? length) - 1, snap(a0 + delta, [], m.altKey))), b0];
        else if (part === "out" && b0 !== null) next = [a0, Math.max((a0 ?? 0) + 1, snap(b0 + delta, [], m.altKey))];
        else if (part === "move") {
          const d = Math.max(delta, -Math.min(a0 ?? Infinity, b0 ?? Infinity));
          next = [a0 === null ? null : a0 + d, b0 === null ? null : b0 + d];
        }
        setRulerDrag({ range: next });
      },
      () => {
        setRulerDrag(null);
        if (!moved) {
          seek(grabbed);
          return;
        }
        void run({ cmd: "set_range", ...(next[0] !== null ? { mark_in: next[0] / fps } : {}), ...(next[1] !== null ? { mark_out: next[1] / fps } : {}) });
      },
    );
  };
  const rangeItems: Item[] = [
    { label: "In-Punkt entfernen", disabled: project.markIn === null, run: () => void run({ cmd: "set_range", clear_in: true }) },
    { label: "Out-Punkt entfernen", disabled: project.markOut === null, run: () => void run({ cmd: "set_range", clear_out: true }) },
    { label: "Bereich entfernen", keys: "Umschalt+X", run: () => void run({ cmd: "set_range", clear: true }) },
  ];

  const transitionItems = (clip: Clip): Item[] => [
    ...(["ruhig", "edit"] as const).flatMap((group): Item[] => [
      { heading: group === "ruhig" ? "Ruhig" : "Edit" },
      ...TRANSITIONS.filter((t) => t.group === group).map((t) => ({
        label: t.name,
        checked: clip.transition?.id === t.id,
        run: () => void run({ cmd: "set_transition", clip: clip.id, transition: t.id }),
      })),
    ]),
    ...(clip.transition ? ["line" as const, { label: "Übergang entfernen", danger: true, run: () => void run({ cmd: "set_transition", clip: clip.id, transition: null }) }] : []),
  ];

  const transitionEdge = (e: React.PointerEvent, clip: Clip, clips: Clip[], i: number, side: "l" | "r") => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const { joined } = transitionSpan(clips, i);
    if (!joined && side === "l") return;
    let last = clip.transition!.duration;
    drag(
      e,
      (m) => {
        const f = frameAt(m.clientX);
        const length = joined ? 2 * (side === "r" ? f - clip.start : clip.start - f) : f - clip.start;
        last = Math.round(Math.max(3, Math.min(fps * 4, length)));
        setTransitionDrag({ clip: clip.id, duration: last });
      },
      () => {
        setTransitionDrag(null);
        if (last !== clip.transition!.duration) void run({ cmd: "set_transition", clip: clip.id, transition: clip.transition!.id, duration: last / fps });
      },
    );
  };

  /** The blocks of the transitions on a track, and a plus at every cut that has none. */
  const transitionBlocks = (track: Track) =>
    track.clips.map((clip, i) => {
      const { joined } = transitionSpan(track.clips, i, clip.transition?.duration ?? 1);
      if (!clip.transition) {
        if (!joined || track.locked) return null;
        return (
          <button
            type="button"
            key={`add${clip.id}`}
            className="cut-add"
            style={{ left: px(clip.start) }}
            data-tip="Übergang auf diesen Schnitt legen"
            aria-label="Übergang hinzufügen"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => contextMenu(e, [{ heading: "Übergang auf diesen Schnitt" }, ...transitionItems(clip)])}
          >
            <Plus size={11} />
          </button>
        );
      }
      const duration = transitionDrag?.clip === clip.id ? transitionDrag.duration : clip.transition.duration;
      const span = transitionSpan(track.clips, i, duration);
      const info = byId(clip.transition.id);
      return (
        <div
          key={`t${clip.id}`}
          className={pickedTransition === clip.id ? "tblock picked" : "tblock"}
          style={{ left: px(span.begin), width: Math.max(18, px(span.duration)) }}
          data-tip={`${info.name} · ${(duration / fps).toFixed(1).replace(".", ",")} s · Ränder ziehen: Länge · Rechtsklick: ändern`}
          onPointerDown={(e) => {
            e.stopPropagation();
            setPickedTransition(clip.id);
            select([clip.id]);
          }}
          onDoubleClick={p.openPanel}
          onContextMenu={(e) => {
            select([clip.id]);
            contextMenu(e, transitionItems(clip));
          }}
        >
          <span className="tname">{info.name}</span>
          <span className="tedge l" onPointerDown={(e) => transitionEdge(e, clip, track.clips, i, "l")} />
          <span className="tedge r" onPointerDown={(e) => transitionEdge(e, clip, track.clips, i, "r")} />
        </div>
      );
    });
  const shift = { transform: `translateX(${-viewLeft}px)` };

  const editCaption = async (c: Shown) => {
    const text = await ask("Untertitel ändern", { value: c.text, ok: "Speichern", long: true });
    if (text !== null) void run({ cmd: "set_caption", id: c.id, text });
  };
  const captionEdge = (e: React.PointerEvent, c: Shown, side: "start" | "end") => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const from = e.clientX;
    drag(e, () => {}, (up) => {
      const delta = (up.clientX - from) / zoom;
      if (Math.abs(delta) > 0.02) void run({ cmd: "set_caption", id: c.id, [side]: delta });
    });
  };

  const trackMenu = (track: Track, close: () => void) => (
    <>
      <div className="prop wide">
        <span className="prop-label">Lautstärke</span>
        <Slider value={track.volume} min={0} max={2} factor={100} unit=" %" reset={1} commit={(volume) => void run({ cmd: "set_track", track: track.id, volume })} />
      </div>
      <MenuList items={p.trackItems(track)} close={close} />
    </>
  );

  const head = (row: Row) => {
    const style = { height: row.height };
    if (row.kind === "captions") {
      const visible = project.captionStyle.visible;
      return (
        <div className="head" style={style} key="captions">
          <span className="track-name">Untertitel</span>
          <button type="button" className={visible ? "bare" : "bare off"} data-tip={visible ? "Untertitel ausblenden" : "Untertitel zeigen"} aria-label="Untertitel zeigen" onClick={() => void run({ cmd: "set_caption_style", visible: !visible })}>
            {visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        </div>
      );
    }
    const t = row.track;
    const set = (change: Record<string, unknown>) => void run({ cmd: "set_track", track: t.id, ...change });
    const rename = async () => {
      const name = await ask(`Spur ${t.id} benennen`, { value: t.name, ok: "Speichern", placeholder: "z. B. Musik" });
      if (name !== null) set({ name });
    };
    return (
      <div className="head" style={style} key={t.id} onContextMenu={(e) => contextMenu(e, p.trackItems(t))}>
        <span className="track-name" data-tip={`${t.id} · Doppelklick: benennen`} onDoubleClick={() => void rename()}>
          {t.name || t.id}
        </span>
        {t.kind === "video" && (
          <button type="button" className={t.hidden ? "bare off" : "bare"} data-tip={t.hidden ? "Bild zeigen" : "Bild ausblenden"} aria-label="Bild" onClick={() => set({ hidden: !t.hidden })}>
            {t.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        )}
        <button type="button" className={t.muted ? "bare off" : "bare"} data-tip={t.muted ? "Ton einschalten" : "Stumm schalten"} aria-label="Ton" onClick={() => set({ muted: !t.muted })}>
          {t.muted ? <Muted size={14} /> : <Sound size={14} />}
        </button>
        <button type="button" className={t.solo ? "bare solo" : "bare"} data-tip={t.solo ? "Solo ausschalten" : "Solo: nur diese Spur hören"} aria-label="Solo" onClick={() => set({ solo: !t.solo })}>
          S
        </button>
        <button type="button" className={t.locked ? "bare off" : "bare"} data-tip={t.locked ? "Entsperren" : "Spur sperren"} aria-label="Sperren" onClick={() => set({ locked: !t.locked })}>
          {t.locked ? <Lock size={14} /> : <Unlock size={14} />}
        </button>
        <Dropdown className="bare" tip="Spur" label={<More size={14} />}>
          {(close) => trackMenu(t, close)}
        </Dropdown>
      </div>
    );
  };

  const lane = (row: Row) => {
    const style = { height: row.height };
    if (row.kind === "captions") {
      return (
        <div className="lane captions" style={style} key="captions" onPointerDown={laneDown}>
          {captions
            .filter((c) => c.to * zoom > viewLeft - 50 && c.from * zoom < viewLeft + width + 50)
            .map((c, i) => (
              <div
                key={`${c.id}-${i}`}
                className="caption-block"
                style={{ left: c.from * zoom, width: Math.max(3, (c.to - c.from) * zoom - 1) }}
                data-tip={c.text}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  seek(Math.ceil(c.from * fps));
                }}
                onDoubleClick={() => void editCaption(c)}
                onContextMenu={(e) =>
                  contextMenu(e, [
                    { label: "Text ändern …", run: () => void editCaption(c) },
                    { label: "Untertitel löschen", danger: true, run: () => void run({ cmd: "remove_caption", id: c.id }) },
                    "line",
                    { label: "Alle Untertitel löschen", danger: true, run: () => void run({ cmd: "clear_captions" }) },
                  ])
                }
              >
                {c.text}
                <span className="edge start" onPointerDown={(e) => captionEdge(e, c, "start")} />
                <span className="edge end" onPointerDown={(e) => captionEdge(e, c, "end")} />
              </div>
            ))}
        </div>
      );
    }
    const { track } = row;
    const d = dragging;
    const shownIn = (c: Clip, home: string) => (d?.mode === "move" && d.ids.length === 1 && d.ids[0] === c.id ? d.track : home);
    return (
      <div
        className={`lane ${track.kind}${track.locked ? " locked" : ""}`}
        style={style}
        key={track.id}
        data-track={track.id}
        onPointerDown={laneDown}
        onContextMenu={(e) => contextMenu(e, p.laneItems(track, frameAt(e.clientX)))}
      >
        {project.tracks
          .flatMap((t) => t.clips.map((clip) => ({ clip, home: t })))
          .filter(({ clip, home }) => shownIn(clip, home.id) === track.id)
          .map(({ clip, home }) => {
            const live = d?.ids.includes(clip.id) ? d : null;
            let start = clip.start;
            let duration = clip.duration;
            let shown = clip;
            if (live?.mode === "move") start += live.delta;
            if (live?.mode === "start") {
              start += live.delta;
              duration -= live.delta;
            }
            if (live?.mode === "end") duration += live.delta;
            if (live?.mode === "fadeIn") shown = { ...clip, fadeIn: live.delta };
            if (live?.mode === "fadeOut") shown = { ...clip, fadeOut: live.delta };
            const left = px(start);
            const w = Math.max(2, px(duration));
            if (!live && !selected.includes(clip.id) && (left + w < viewLeft - 200 || left > viewLeft + width + 200)) return null;
            const media = names.get(clip.media);
            const classes = ["clip", home.kind];
            if (media?.kind === "graphic") classes.push("graphic");
            if (selected.includes(clip.id)) classes.push("selected");
            if (p.touched.has(clip.id)) classes.push("touched");
            if (live) classes.push("dragging");
            const text = Object.values(clip.params).find((v) => typeof v === "string" && !v.startsWith("#"));
            const props: ClipViewProps = {
              clip: shown,
              track: home,
              media,
              title: String(text ?? p.labels[clip.media]?.name ?? media?.name ?? clip.media),
              fps,
              left,
              width: w,
              viewLeft,
              viewWidth: width,
              classes: classes.join(" "),
              height: row.height,
              group: clip.group ? groupColor(clip.group) : undefined,
              onDown: (e, mode) => clipDown(e, clip, home, mode),
              onMenu: (e) => {
                if (!selected.includes(clip.id)) select([clip.id]);
                contextMenu(e, p.clipItems(clip, home, frameAt(e.clientX)));
              },
              onKey: (f) => {
                select([clip.id]);
                seek(f);
              },
              onOpen: p.openPanel,
            };
            return <ClipView key={clip.id} {...props} />;
          })}
        {transitionBlocks(track)}
      </div>
    );
  };

  return (
    <section className={p.blade ? "timeline blade" : "timeline"} aria-label="Timeline" ref={root}>
      <div className="tl-top">
        <div className="corner">
          <button type="button" className="bare add-track" data-tip="Videospur hinzufügen" onClick={() => void run({ cmd: "add_track", kind: "video" })}>
            <Plus size={12} /> Video
          </button>
          <button type="button" className="bare add-track" data-tip="Tonspur hinzufügen" onClick={() => void run({ cmd: "add_track", kind: "audio" })}>
            <Plus size={12} /> Ton
          </button>
        </div>
        <div
          className="ruler"
          onPointerDown={scrub}
          onContextMenu={(e) => {
            const at = frameAt(e.clientX) / fps;
            contextMenu(e, [
              {
                label: "Anmerkung hier setzen …",
                run: () => void ask("Anmerkung für Claude", { ok: "Setzen", long: true, placeholder: "Was soll hier passieren?" }).then((text) => void (text && run({ cmd: "add_marker", at, text }))),
              },
              "line",
              { label: "Bereich beginnt hier", keys: "I", run: () => void run({ cmd: "set_range", mark_in: at }) },
              { label: "Bereich endet hier", keys: "O", run: () => void run({ cmd: "set_range", mark_out: at }) },
              ...rangeItems,
            ]);
          }}
        >
          <div className="shift" style={shift}>
            {ticks.map((s) => (
              <span key={s} className="tick" style={{ left: s * zoom }}>
                {tickLabel(s)}
              </span>
            ))}
            {range && (
              <div
                className="range-bar"
                style={{ left: px(range[0]), width: Math.max(8, px(range[1] - range[0])) }}
                data-tip="In/Out-Bereich: ziehen verschiebt ihn, Rechtsklick: entfernen"
                onPointerDown={(e) => rangeDown(e, "move")}
                onContextMenu={(e) => contextMenu(e, rangeItems)}
              >
                {points[0] !== null && <span className="range-handle in" data-tip="In-Punkt ziehen" onPointerDown={(e) => rangeDown(e, "in")} />}
                {points[1] !== null && <span className="range-handle out" data-tip="Out-Punkt ziehen" onPointerDown={(e) => rangeDown(e, "out")} />}
              </div>
            )}
            {project.markers.map((m) => {
              const edit = () =>
                void ask("Anmerkung ändern", { value: m.text, ok: "Speichern", long: true }).then((text) => void (text && run({ cmd: "update_marker", id: m.id, text })));
              return (
                <button
                  type="button"
                  key={m.id}
                  className={m.done ? "marker done" : "marker"}
                  style={{ left: px(rulerDrag?.marker?.id === m.id ? rulerDrag.marker.at : m.at) }}
                  data-tip={`${m.text}${m.done ? " (erledigt)" : ""}`}
                  aria-label={m.text}
                  onPointerDown={(e) => markerDown(e, m.id, m.at)}
                  onDoubleClick={edit}
                  onContextMenu={(e) =>
                    contextMenu(e, [
                      { label: "Anmerkung ändern …", run: edit },
                      { label: "Erledigt", checked: m.done, run: () => void run({ cmd: "update_marker", id: m.id, done: !m.done }) },
                      { label: "Löschen", danger: true, run: () => void run({ cmd: "remove_marker", id: m.id }) },
                    ])
                  }
                />
              );
            })}
            <div className="playhead-cap" style={{ left: px(frame) }} />
          </div>
        </div>
      </div>
      <div className="tl-body">
        <div className="heads">{rows.map(head)}</div>
        <div className="lanes" ref={lanes}>
          <div className="shift" style={shift}>
            {rows.map(lane)}
            {range && <i className="range-shade" style={{ left: px(range[0]), width: Math.max(2, px(range[1] - range[0])) }} />}
            {p.pauses?.ranges.map((r, i) => (
              <button
                type="button"
                key={i}
                className={r.off ? "pause-band off" : "pause-band"}
                style={{ left: r.from * zoom, width: Math.max(3, (r.to - r.from) * zoom) }}
                data-tip={r.off ? "Bleibt erhalten. Klicken: doch schneiden" : "Wird geschnitten. Klicken: behalten"}
                aria-label="Pause"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => p.togglePause(i)}
              />
            ))}
            <div className="playhead" style={{ left: px(frame) }} />
          </div>
          {box && <div className="select-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        </div>
      </div>
      <ZoomBar zoom={zoom} scroll={scroll} width={width} length={length / fps} setView={setView} />
    </section>
  );
}
