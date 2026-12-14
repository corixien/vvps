/** Ruler, tracks with their clips, subtitle and curve rows, playhead and zoom bar. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { run } from "../core";
import { shownCaptions, type Shown } from "../engine/captions";
import { timecode } from "../engine/timeline";
import { clipEnd, projectLength, type Clip, type Project, type Track } from "../types";
import { propLabel } from "./ClipPanel";
import { drag, Slider } from "./controls";
import { CurveLane } from "./CurveLane";
import { Close, Eye, EyeOff, Lock, More, Muted, Plus, Sound, Unlock } from "./Icons";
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
  curves: string[];
  toggleCurve: (prop: string) => void;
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

type Row =
  | { kind: "captions"; height: number }
  | { kind: "track"; track: Track; height: number }
  | { kind: "curve"; track: Track; clip: Clip; prop: string; height: number };

const SNAP_PX = 8;

export function Timeline(p: Props) {
  const { project, frame, zoom, scroll, setView, seek, selected, select } = p;
  const fps = project.fps;
  const px = (f: number) => (f / fps) * zoom;
  const lanes = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(800);
  const [dragging, setDrag] = useState<Drag | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const length = projectLength(project);
  const viewLeft = scroll * zoom;
  const names = new Map(project.media.map((m) => [m.id, m]));
  const primary = selected.at(-1);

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
  const snap = (value: number, except: string[]) => {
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
      select(selected.includes(clip.id) ? selected.filter((id) => id !== clip.id) : [...selected, clip.id]);
      return;
    }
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
          const atStart = snap(start, ids);
          const snapped = atStart !== start ? atStart : snap(start + clip.duration, ids) - clip.duration;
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
          moved = snap(clip.start + delta, ids) - clip.start;
          moved = Math.min(clip.duration - 1, Math.max(-clip.start, moved));
        } else if (mode === "end") {
          moved = Math.max(1 - clip.duration, snap(clipEnd(clip) + delta, ids) - clipEnd(clip));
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
    rows.push({ kind: "track", track, height: track.kind === "video" ? 52 : 42 });
    const clip = track.clips.find((c) => c.id === primary);
    if (!clip) continue;
    for (const prop of p.curves) if (clip.keys[prop]?.length) rows.push({ kind: "curve", track, clip, prop, height: 64 });
  }

  // Ruler steps that stay readable at any zoom.
  const step = [1 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600].find((s) => s * zoom >= 70) ?? 1800;
  const ticks: number[] = [];
  for (let i = Math.floor(scroll / step); i * step <= scroll + width / zoom; i++) ticks.push(i * step);
  const tickLabel = (s: number) => {
    const code = timecode(Math.round(s * fps), fps);
    return step < 0.5 ? code.slice(3) : code.slice(s >= 3600 ? 0 : 3, 8);
  };

  const range = project.markIn !== null || project.markOut !== null ? ([project.markIn ?? 0, project.markOut ?? length] as const) : null;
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
    if (row.kind === "curve") {
      return (
        <div className="head curve-head" style={style} key={`c${row.prop}`}>
          <span className="track-name" data-tip="Punkt ziehen · Doppelklick: neuer Punkt · Rechtsklick: Verlauf">{propLabel(row.clip, row.prop)}</span>
          <button type="button" className="bare" aria-label="Kurve schließen" data-tip="Kurve schließen" onClick={() => p.toggleCurve(row.prop)}>
            <Close size={12} />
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
    if (row.kind === "curve") {
      return (
        <div className="lane curve-lane" style={style} key={`c${row.prop}`} onPointerDown={scrub}>
          <CurveLane clip={row.clip} prop={row.prop} fps={fps} left={px(row.clip.start)} width={Math.max(10, px(row.clip.duration))} height={row.height - 4} seek={seek} />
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
              { label: "Bereich aufheben", disabled: !range, run: () => void run({ cmd: "set_range", clear: true }) },
            ]);
          }}
        >
          <div className="shift" style={shift}>
            {ticks.map((s) => (
              <span key={s} className="tick" style={{ left: s * zoom }}>
                {tickLabel(s)}
              </span>
            ))}
            {range && <i className="range" style={{ left: px(range[0]), width: Math.max(2, px(range[1] - range[0])) }} />}
            {project.markers.map((m) => {
              const edit = () =>
                void ask("Anmerkung ändern", { value: m.text, ok: "Speichern", long: true }).then((text) => void (text && run({ cmd: "update_marker", id: m.id, text })));
              return (
                <button
                  type="button"
                  key={m.id}
                  className={m.done ? "marker done" : "marker"}
                  style={{ left: px(m.at) }}
                  data-tip={`${m.text}${m.done ? " (erledigt)" : ""}`}
                  aria-label={m.text}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    seek(m.at);
                  }}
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
