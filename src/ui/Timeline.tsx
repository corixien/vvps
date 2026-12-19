/** Ruler, tracks with their clips, subtitle and curve rows, playhead and zoom bar. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { run } from "../core";
import { setTransitions } from "../transitionSound";
import { shownCaptions, type Shown } from "../engine/captions";
import { beatFrames, timecode } from "../engine/timeline";
import { transitionSpans, type TransitionSpan } from "../engine/timeline";
import { byId, TRANSITIONS, TRANSITION_GROUPS } from "../engine/transitions";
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
  /** Picks a single clip, without the clips linked to it. */
  selectOnly: (id: string) => void;
  /** Alt and the wheel: one size taller (1) or lower (-1). */
  stepTrackSize: (direction: 1 | -1) => void;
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
  /** The clip under the pointer: it alone may change the track. */
  lead: string;
  track: string;
  /** The clips as they were when the drag began: the drag is drawn from these, so a state that arrives early cannot add the move twice. */
  from: Record<string, Pick<Clip, "start" | "duration" | "fadeIn" | "fadeOut">>;
}

type Row = { kind: "captions"; height: number } | { kind: "track"; track: Track; height: number };

export type TrackSize = "s" | "m" | "l";
/** Height of a video and an audio track in pixels. */
export const TRACK_HEIGHTS: Record<TrackSize, [number, number]> = { s: [46, 34], m: [70, 52], l: [108, 84] };

export const SNAP_PX = 8;
/** Clips and captions this far (pixels) beyond the view stay drawn, so fast scrolling shows no gaps. */
const CULL = 700;

/** A colour for a group id, the same one every time. */
const groupColor = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 65% 62%)`;
};

/** Volume of a whole track: dragging shows the value at once and saves it when released. */
function Fader({ value, commit }: { value: number; commit: (value: number) => void }) {
  const [live, setLive] = useState<number | null>(null);
  const shown = live ?? value;
  const percent = Math.round(shown * 100);
  // The saved value arrives from the core; until then the dragged one stays.
  useEffect(() => setLive(null), [value]);
  return (
    <label className="fader" data-tip={`Lautstärke der Spur: ${percent} %. Doppelklick: 100 %`}>
      <input
        type="range"
        min={0}
        max={2}
        step={0.01}
        value={shown}
        aria-label="Lautstärke der Spur"
        onChange={(e) => setLive(Number(e.target.value))}
        onPointerUp={() => {
          if (live !== null && live !== value) commit(live);
          else setLive(null);
        }}
        onKeyUp={() => {
          if (live !== null && live !== value) commit(live);
          else setLive(null);
        }}
        onDoubleClick={() => commit(1)}
        style={{ "--fill": `${shown * 50}%` } as React.CSSProperties}
      />
      <span className="num">{percent}</span>
    </label>
  );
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
  /** A transition being dragged: its first frame and length before they are saved. */
  const [transitionDrag, setTransitionDrag] = useState<{ key: string; begin: number; duration: number } | null>(null);
  const [pickedTransition, setPickedTransition] = useState<string | null>(null);
  /** The height of a lane while its bottom edge is dragged, before it is saved. */
  const [heightDrag, setHeightDrag] = useState<{ id: string; height: number } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const wheelHeight = useRef(0);
  /** Pulling the top edge keeps the bottom edge where it is: the tracks above move up, out of the view. */
  const anchor = useRef<{ scroll: number; from: number } | null>(null);
  useLayoutEffect(() => {
    if (heightDrag && anchor.current && body.current) body.current.scrollTop = anchor.current.scroll + heightDrag.height - anchor.current.from;
  }, [heightDrag]);
  const [headWidth, setHeadWidth] = useState(() => Math.min(360, Math.max(96, Number(localStorage.getItem("headWidth")) || 164)));
  const length = projectLength(project);
  /** While the wheel scrolls, the view moves at once and the rest of the screen follows a moment later. */
  const liveScroll = useRef<number | null>(null);
  const commitTimer = useRef<number | null>(null);
  const latest = useRef({ zoom, scroll, length, fps });
  latest.current = { zoom, scroll: liveScroll.current ?? scroll, length, fps };
  const viewLeft = (liveScroll.current ?? scroll) * zoom;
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

  /** The beats of every music clip, as places to snap to. */
  const beats = useMemo(() => {
    const out = new Map<string, { frame: number }[]>();
    for (const clip of project.tracks.flatMap((t) => t.clips)) {
      const grid = project.beats?.[clip.media];
      if (grid) out.set(clip.id, beatFrames(clip, grid, project.fps));
    }
    return out;
  }, [project.tracks, project.beats, project.fps]);
  /** Nearest edge, beat, marker or playhead within a few pixels. */
  const snap = (value: number, except: string[], off = false) => {
    if (!p.snapOn !== off) return value;
    const points = [
      0,
      frame,
      ...project.markers.map((m) => m.at),
      ...[...beats].flatMap(([id, list]) => (except.includes(id) ? [] : list.map((b) => b.frame))),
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
    // Linked clips (a picture and its sound, or a group) act together; Alt takes this one alone.
    const alone = e.altKey;
    const all = project.tracks.flatMap((t) => t.clips);
    const linked = clip.group && !alone ? all.filter((c) => c.group === clip.group) : [clip];
    const edge = mode === "start" ? (c: Clip) => c.start === clip.start : mode === "end" ? (c: Clip) => clipEnd(c) === clipEnd(clip) : null;
    const mates = mode === "move" ? linked : edge ? linked.filter(edge) : [clip];
    const along = mode === "move" && !alone && selected.includes(clip.id) ? selected : [];
    const ids = [...new Set([...along, ...mates.map((c) => c.id)])].filter((id) => id !== clip.id).concat(clip.id);
    if (alone) p.selectOnly(clip.id);
    else select(ids);
    if (track.locked) return;
    const moving = project.tracks.flatMap((t) => t.clips).filter((c) => ids.includes(c.id));
    const earliest = Math.min(...moving.map((c) => c.start));
    const origin = { x: e.clientX, y: e.clientY };
    let next: Drag | null = null;
    let ripple = false;
    let rippleAll = false;
    let roll = false;
    drag(
      e,
      (m) => {
        if (!next && Math.abs(m.clientX - origin.x) < 4 && !(mode === "move" && Math.abs(m.clientY - origin.y) > 8)) return;
        const delta = Math.round(((m.clientX - origin.x) / zoom) * fps);
        ripple = m.shiftKey;
        // Umschalt+Strg: everything behind follows on all tracks.
        rippleAll = m.shiftKey && m.ctrlKey;
        roll = m.ctrlKey && !m.shiftKey && mode === "start";
        let moved: number;
        let to = track.id;
        if (mode === "move") {
          const start = Math.max(0, clip.start + delta);
          const atStart = snap(start, ids, m.altKey);
          const snapped = atStart !== start ? atStart : snap(start + clip.duration, ids, m.altKey) - clip.duration;
          moved = Math.max(-earliest, snapped - clip.start);
          {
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
        next = { ids, mode, delta: moved, track: to, lead: clip.id, from: Object.fromEntries(moving.map((c) => [c.id, { start: c.start, duration: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut }])) };
        setDrag(next);
      },
      () => {
        const done = next;
        if (!done) {
          // A plain click on one of several selected clips picks that one. The playhead stays where it is.
          if (mode === "move" && along.length > 1) select([clip.id]);
          return;
        }
        const at = (f: number) => f / fps;
        // The core cuts linked clips of the same length along, so one command does it.
        const edge = mode === "start" ? { start: at(clip.start + done.delta) } : { end: at(clipEnd(clip) + done.delta) };
        const commands =
          rippleAll && (mode === "start" || mode === "end")
            ? [{ cmd: "trim", clip: clip.id, ...edge, ripple_all: true }]
            : mode === "move"
            ? ids.length === 1
              ? [{ cmd: "move", clip: clip.id, at: at(clip.start + done.delta), track: done.track }]
              : [{ cmd: "move_many", moves: moving.map((c) => ({ clip: c.id, at: at(c.start + done.delta), ...(c.id === clip.id ? { track: done.track } : {}) })) }]
            : mode === "start"
              ? roll
                ? moving
                  // Linked clips roll along where they too have a neighbour at that cut.
                  .filter((c) => c.id === clip.id || project.tracks.some((t) => t.clips.some((m) => m.id === c.id) && t.clips.some((m) => clipEnd(m) === c.start)))
                  .map((c) => ({ cmd: "roll", clip: c.id, at: at(c.start + done.delta) }))
                : moving.map((c) => ({ cmd: "trim", clip: c.id, start: at(c.start + done.delta), ripple }))
              : mode === "end"
                ? moving.map((c) => ({ cmd: "trim", clip: c.id, end: at(clipEnd(c) + done.delta), ripple }))
                : [{ cmd: "set_clip", clip: clip.id, [mode === "fadeIn" ? "fade_in" : "fade_out"]: at(done.delta) }];
        void run(...commands).finally(() => setDrag(null));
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
      if (e.altKey) {
        // Height zoom: a turn of the wheel is a step.
        e.preventDefault();
        wheelHeight.current += e.deltaY;
        if (Math.abs(wheelHeight.current) >= 50) {
          p.stepTrackSize(wheelHeight.current < 0 ? 1 : -1);
          wheelHeight.current = 0;
        }
        return;
      }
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
        const now = latest.current;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const next = Math.max(0, Math.min(now.length / now.fps + 2, now.scroll + delta / now.zoom));
        liveScroll.current = next;
        // Move the picture right away, without drawing every clip again for each turn of the wheel.
        for (const shiftEl of el.querySelectorAll<HTMLElement>(".ruler > .shift, .lanes > .shift")) shiftEl.style.transform = `translateX(${-next * now.zoom}px)`;
        // The rest (ruler marks, clips that come into view, the zoom bar) follows at most every 90 ms.
        commitTimer.current ??= window.setTimeout(() => {
          commitTimer.current = null;
          const target = liveScroll.current;
          if (target === null) return;
          setView(latest.current.zoom, target);
          liveScroll.current = null;
        }, 90);
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, scroll, setView, length, fps, p.stepTrackSize]);
  useEffect(
    () => () => {
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
    },
    [],
  );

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
    const standard = TRACK_HEIGHTS[p.trackSize][track.kind === "video" ? 0 : 1];
    rows.push({ kind: "track", track, height: heightDrag?.id === track.id ? heightDrag.height : (track.height ?? standard) });
  }

  // Ruler steps that stay readable at any zoom.
  const step = [1 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600].find((s) => s * zoom >= 70) ?? 1800;
  const ticks: number[] = [];
  // Some more than the view shows, so the ruler is not bare for a moment while the wheel scrolls fast.
  for (let i = Math.max(0, Math.floor((scroll - width / zoom / 2) / step)); i * step <= scroll + (width / zoom) * 1.5; i++) ticks.push(i * step);
  const tickLabel = (s: number) => {
    const code = timecode(Math.round(s * fps), fps);
    // Below a second the frames are needed, or neighbouring marks read the same.
    return step < 1 ? code.slice(3) : code.slice(s >= 3600 ? 0 : 3, 8);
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
        if (moved) void run({ cmd: "update_marker", id, at: last / fps }).finally(() => setRulerDrag(null));
        else {
          setRulerDrag(null);
          seek(at);
        }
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
        if (!moved) {
          setRulerDrag(null);
          seek(grabbed);
          return;
        }
        void run({ cmd: "set_range", ...(next[0] !== null ? { mark_in: next[0] / fps } : {}), ...(next[1] !== null ? { mark_out: next[1] / fps } : {}) }).finally(() => setRulerDrag(null));
      },
    );
  };
  const rangeItems: Item[] = [
    { label: "In-Punkt entfernen", disabled: project.markIn === null, run: () => void run({ cmd: "set_range", clear_in: true }) },
    { label: "Out-Punkt entfernen", disabled: project.markOut === null, run: () => void run({ cmd: "set_range", clear_out: true }) },
    { label: "Bereich entfernen", keys: "Umschalt+X", run: () => void run({ cmd: "set_range", clear: true }) },
  ];

  const transitionItems = (clip: Clip, side: "in" | "out" = "in"): Item[] => {
    const current = side === "in" ? clip.transition : clip.transitionOut;
    return [
      ...TRANSITION_GROUPS.flatMap(({ id: group, name }): Item[] => [
        { heading: name },
        ...TRANSITIONS.filter((t) => t.group === group).map((t) => ({
          label: t.name,
          checked: current?.id === t.id,
          run: () => void setTransitions(project, [clip], side, t.id),
        })),
      ]),
      ...(current ? ["line" as const, { label: "Übergang entfernen", danger: true, run: () => void run({ cmd: "set_transition", clip: clip.id, side, transition: null }) }] : []),
    ];
  };

  /**
   * Drags a transition: an edge changes its length (and where it lies around the cut), the
   * middle moves it before or after the cut. On a loose end only the free edge moves.
   */
  const transitionDragStart = (e: React.PointerEvent, span: TransitionSpan, mode: "l" | "r" | "move") => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const key = `${span.owner.id}:${span.side}`;
    const start = frameAt(e.clientX);
    const cut = span.joined ? span.to!.start : 0;
    const min = 3;
    const max = fps * 4;
    let last = { begin: span.begin, duration: span.duration };
    let moved = false;
    drag(
      e,
      (m) => {
        const delta = frameAt(m.clientX) - start;
        if (Math.abs(m.clientX - e.clientX) > 3) moved = true;
        let begin = span.begin;
        let end = span.begin + span.duration;
        if (mode === "move") {
          if (!span.joined) return;
          begin += delta;
          end += delta;
        } else if (mode === "l") {
          if (span.joined || span.side === "out") begin = Math.min(end - min, begin + delta);
          else return;
        } else {
          if (span.joined || span.side === "in") end = Math.max(begin + min, end + delta);
          else return;
        }
        if (span.joined) {
          // The cut stays inside the window.
          begin = Math.min(begin, cut);
          end = Math.max(end, cut);
        }
        const duration = Math.max(min, Math.min(max, end - begin));
        last = { begin: span.side === "out" && !span.joined ? end - duration : begin, duration };
        setTransitionDrag({ key, ...last });
      },
      () => {
        if (!moved) {
          setTransitionDrag(null);
          setPickedTransition(key);
          select([span.owner.id]);
          return;
        }
        const offset = span.joined ? Math.max(-1, Math.min(1, (2 * last.begin + last.duration - 2 * cut) / last.duration)) : undefined;
        if (last.duration !== span.duration || (offset ?? 0) !== span.offset) {
          void run({ cmd: "set_transition", clip: span.owner.id, side: span.side, transition: span.id, duration: last.duration / fps, offset }).finally(() => setTransitionDrag(null));
        } else setTransitionDrag(null);
      },
    );
  };

  /** The blocks of the transitions on a track, and a plus at every cut that has none. */
  const transitionBlocks = (track: Track) => {
    const spans = transitionSpans(track.clips);
    const blocks = spans.map((span) => {
      const key = `${span.owner.id}:${span.side}`;
      const live = transitionDrag?.key === key ? transitionDrag : null;
      const begin = live?.begin ?? span.begin;
      const duration = live?.duration ?? span.duration;
      const info = byId(span.id);
      const where = span.joined ? "auf dem Schnitt" : span.side === "in" ? "am Anfang" : "am Ende";
      return (
        <div
          key={key}
          className={pickedTransition === key ? "tblock picked" : "tblock"}
          style={{ left: px(begin), width: Math.max(18, px(duration)) }}
          data-tip={`${info.name} ${where} · ${(duration / fps).toFixed(1).replace(".", ",")} s · Ziehen: verschieben, Ränder: Länge · Rechtsklick: ändern`}
          onPointerDown={(e) => transitionDragStart(e, span, "move")}
          onDoubleClick={p.openPanel}
          onContextMenu={(e) => {
            select([span.owner.id]);
            contextMenu(e, transitionItems(span.owner, span.side));
          }}
        >
          <span className="tname">{info.name}</span>
          {(span.joined || span.side === "out") && <span className="tedge l" onPointerDown={(e) => transitionDragStart(e, span, "l")} />}
          {(span.joined || span.side === "in") && <span className="tedge r" onPointerDown={(e) => transitionDragStart(e, span, "r")} />}
        </div>
      );
    });
    const adds = track.locked
      ? []
      : track.clips.flatMap((clip, i) => {
          const before = track.clips[i - 1];
          if (!before || clipEnd(before) !== clip.start || spans.some((s) => s.joined && s.to === clip)) return [];
          return [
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
            </button>,
          ];
        });
    return [...blocks, ...adds];
  };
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
    const resizeHeight = (edge: "top" | "bottom") => (e: React.PointerEvent) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      const from = row.height;
      const startY = e.clientY;
      let last = from;
      anchor.current = edge === "top" ? { scroll: body.current?.scrollTop ?? 0, from } : null;
      drag(
        e,
        (m) => {
          // Top edge: up makes the track taller and pushes the tracks above away. Bottom edge: down does, for those below.
          const grow = edge === "top" ? startY - m.clientY : m.clientY - startY;
          last = Math.round(Math.min(400, Math.max(24, from + grow)));
          setHeightDrag({ id: t.id, height: last });
        },
        () => {
          anchor.current = null;
          if (last === from) setHeightDrag(null);
          else void run({ cmd: "set_track", track: t.id, height: last }).finally(() => setHeightDrag(null));
        },
      );
    };
    const sound = t.kind === "audio" || project.media.some((m) => m.hasAudio && t.clips.some((c) => c.media === m.id));
    return (
      <div className={row.height < 66 ? "head low" : "head"} style={style} key={t.id} onContextMenu={(e) => contextMenu(e, p.trackItems(t))}>
        <div className="head-row">
          <span className="track-name" data-tip={`${t.id} · Doppelklick: benennen`} onDoubleClick={() => void rename()}>
            {t.name || t.id}
          </span>
          <span className="head-buttons">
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
          </span>
        </div>
        {sound && row.height >= 44 && <Fader value={t.volume} commit={(volume) => set({ volume })} />}
        <span className="head-grip top" data-tip="Obere Kante ziehen: nach oben höher, Spuren darüber rücken weg. Doppelklick: Standard" onPointerDown={resizeHeight("top")} onDoubleClick={() => set({ height: 0 })} />
        <span className="head-grip bottom" data-tip="Untere Kante ziehen: nach unten höher, Spuren darunter rücken weg. Doppelklick: Standard" onPointerDown={resizeHeight("bottom")} onDoubleClick={() => set({ height: 0 })} />
      </div>
    );
  };

  const lane = (row: Row) => {
    // The lanes are shifted left while scrolled: they have to be that much wider to reach the right edge.
    const style = { height: row.height, marginRight: -viewLeft };
    if (row.kind === "captions") {
      return (
        <div className="lane captions" style={style} key="captions" onPointerDown={laneDown}>
          {captions
            .filter((c) => c.to * zoom > viewLeft - CULL && c.from * zoom < viewLeft + width + CULL)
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
    const shownIn = (c: Clip, home: string) => (d?.mode === "move" && d.lead === c.id ? d.track : home);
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
            const base = live?.from[clip.id] ?? clip;
            let start = base.start;
            let duration = base.duration;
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
            if (!live && !selected.includes(clip.id) && (left + w < viewLeft - CULL || left > viewLeft + width + CULL)) return null;
            const media = names.get(clip.media);
            const classes = ["clip", home.kind];
            if (media?.kind === "graphic") classes.push("graphic");
            if (media?.kind === "adjustment") classes.push("adjustment");
            if (selected.includes(clip.id)) classes.push("selected");
            if (p.touched.has(clip.id)) classes.push("touched");
            if (live) classes.push("dragging");
            const text = Object.values(clip.params).find((v) => typeof v === "string" && !v.startsWith("#"));
            const props: ClipViewProps = {
              clip: shown,
              track: home,
              media,
              title: clip.label || (media?.name === "form" ? (p.labels[clip.media]?.name ?? "Form") : String(text ?? p.labels[clip.media]?.name ?? media?.name ?? clip.media)),
              color: clip.color,
              grid: project.beats?.[clip.media],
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
    <section className={p.blade ? "timeline blade" : "timeline"} aria-label="Timeline" ref={root} style={{ "--heads": `${headWidth}px` } as React.CSSProperties}>
      <span
        className="head-split"
        style={{ left: headWidth - 3 }}
        data-tip="Ziehen: Spurköpfe breiter oder schmaler. Doppelklick: Standard"
        onPointerDown={(e) => {
          const from = headWidth;
          let last = from;
          drag(
            e,
            (m) => {
              last = Math.round(Math.min(360, Math.max(96, from + m.clientX - e.clientX)));
              setHeadWidth(last);
            },
            () => localStorage.setItem("headWidth", String(last)),
          );
        }}
        onDoubleClick={() => {
          setHeadWidth(164);
          localStorage.setItem("headWidth", "164");
        }}
      />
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
      <div className="tl-body" ref={body}>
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
