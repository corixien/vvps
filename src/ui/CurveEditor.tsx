/** The curves of the animated values of a clip as a graph: keys and Bézier handles can be dragged. */
import { useEffect, useRef, useState } from "react";
import { run } from "../core";
import { effectInfo } from "../engine/effects";
import { BEZIER, valueAt } from "../engine/keyframes";
import type { Clip, Ease, Handles, Key } from "../types";
import { PROPS, propLabel } from "./ClipPanel";
import { drag } from "./controls";
import { Close, Diamond, Trash } from "./Icons";
import { contextMenu } from "./Popups";

export const EASES: { id: Ease; label: string; short: string }[] = [
  { id: "smooth", label: "Weich", short: "Weich" },
  { id: "linear", label: "Gleichmäßig", short: "Linear" },
  { id: "in", label: "Langsam los", short: "Langsam los" },
  { id: "out", label: "Sanft ankommen", short: "Sanft an" },
  { id: "back", label: "Überschwingen", short: "Überschwingen" },
  { id: "elastic", label: "Federn", short: "Federn" },
  { id: "bounce", label: "Hüpfen", short: "Hüpfen" },
  { id: "hold", label: "Halten (Sprung)", short: "Halten" },
  { id: "bezier", label: "Frei (Griffe ziehen)", short: "Frei" },
];

/** The handles that come closest to a ready-made curve; none for the ones that cannot be drawn. */
const PRESET_HANDLES: Partial<Record<Ease, Handles>> = {
  linear: [0, 0, 1, 1],
  smooth: [0.65, 0, 0.35, 1],
  in: [0.32, 0, 0.67, 0],
  out: [0.33, 1, 0.68, 1],
  back: [0.34, 1.56, 0.64, 1],
  bezier: BEZIER,
};

const handlesOf = (key: Key): Handles | null => (key.e === "bezier" ? (key.b ?? BEZIER) : (PRESET_HANDLES[key.e] ?? null));

/** One colour per curve, picked from the palette of the app. */
const COLORS = ["#5b8fce", "#e0a458", "#6cc08b", "#c77dba", "#e26d6d", "#8fd0e0"];

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(".", ",");

/** Range the graph shows: the usual one of the property, widened by its values. */
function rangeOf(clip: Clip, prop: string, keys: Key[]): [number, number] {
  const [, id, name] = prop.match(/^fx:(.+)\.(\w+)$/) ?? [];
  let min: number;
  let max: number;
  if (id) {
    const effect = clip.effects.find((e) => e.id === id);
    const info = effect && effectInfo(effect.kind).params.find((p) => p.key === name);
    [min, max] = [info?.min ?? 0, info?.max ?? 1];
  } else {
    const info = PROPS[prop]!;
    // Position and size are rarely as large as their sliders reach.
    [min, max] = prop === "x" || prop === "y" ? [-0.6, 0.6] : prop === "scale" ? [0, 2] : [info.min, info.max];
  }
  return [Math.min(min, ...keys.map((k) => k.v)), Math.max(max, ...keys.map((k) => k.v))];
}

/** The limits a value may take, for dragging. */
function limitsOf(clip: Clip, prop: string): [number, number] {
  const [, id, name] = prop.match(/^fx:(.+)\.(\w+)$/) ?? [];
  if (id) {
    const effect = clip.effects.find((e) => e.id === id);
    const info = effect && effectInfo(effect.kind).params.find((p) => p.key === name);
    return [info?.min ?? 0, info?.max ?? 1];
  }
  const info = PROPS[prop]!;
  return [info.min, info.max];
}

interface Props {
  clip: Clip;
  fps: number;
  /** Playhead on the timeline, in frames. */
  frame: number;
  curves: string[];
  toggleCurve: (prop: string) => void;
  seek: (frame: number) => void;
  close: () => void;
}

const LEFT = 52;
const RIGHT = 14;
const TOP = 12;
const BOTTOM = 22;

export function CurveEditor({ clip, fps, frame, curves, toggleCurve, seek, close }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 200 });
  const [active, setActive] = useState(curves.at(-1) ?? "");
  const [selected, setSelected] = useState(0);
  const [live, setLive] = useState<Key[] | null>(null);

  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(80, el.clientHeight) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!curves.includes(active)) setActive(curves.at(-1) ?? "");
  }, [curves, active]);
  useEffect(() => setSelected(0), [active]);

  const shown = curves.filter((c) => clip.keys[c]?.length);
  const stored = clip.keys[active] ?? [];
  const keys = live ?? stored;
  const [min, max] = active && stored.length ? rangeOf(clip, active, stored) : [0, 1];
  const [lo, hi] = limitsOf(clip, active || "x");
  const gw = size.w - LEFT - RIGHT;
  const gh = size.h - TOP - BOTTOM;
  const duration = Math.max(1, clip.duration);

  /** Every curve is drawn over the full height when there are several; the active one has real values. */
  const scaleOf = (prop: string): [number, number] => {
    if (prop === active) return [min, max];
    return rangeOf(clip, prop, clip.keys[prop] ?? []);
  };
  const xOf = (t: number) => LEFT + (t / duration) * gw;
  const yOf = (v: number, range: [number, number]) => TOP + (1 - (v - range[0]) / Math.max(1e-6, range[1] - range[0])) * gh;
  const timeAt = (px: number) => ((px - LEFT) / gw) * duration;
  const valueFor = (py: number, range: [number, number]) => range[0] + (1 - (py - TOP) / gh) * (range[1] - range[0]);

  const save = (list: Key[], prop = active) =>
    run({
      cmd: "set_keys",
      clip: clip.id,
      prop,
      keys: list.map((k) => ({ at: k.t / fps, value: k.v, ease: k.e, ...(k.e === "bezier" ? { bezier: k.b ?? BEZIER } : {}) })),
    });

  const edit = (index: number, change: Partial<Key>) => void save(stored.map((k, i) => (i === index ? { ...k, ...change } : k)));

  /** Pointer position inside the graph, in SVG pixels. */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const moveKey = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelected(index);
    const key = stored[index]!;
    const from = local(e);
    const lowest = index > 0 ? stored[index - 1]!.t + 1 : 0;
    const highest = index < stored.length - 1 ? stored[index + 1]!.t - 1 : clip.duration;
    let next: Key[] | null = null;
    drag(
      e,
      (m) => {
        const now = local(m);
        if (!next && Math.hypot(now.x - from.x, now.y - from.y) < 3) return;
        // Shift holds the time, Ctrl the value.
        const t = m.shiftKey ? key.t : Math.min(highest, Math.max(lowest, Math.round(key.t + ((now.x - from.x) / gw) * duration)));
        const v = m.ctrlKey ? key.v : Math.min(hi, Math.max(lo, valueFor(yOf(key.v, [min, max]) + (now.y - from.y), [min, max])));
        next = stored.map((k, i) => (i === index ? { ...k, t, v } : k));
        setLive(next);
      },
      () => {
        if (next) void save(next).finally(() => setLive(null));
        else seek(clip.start + Math.min(key.t, clip.duration - 1));
      },
    );
  };

  /** Segment `i` (key `i` to key `i + 1`) with new handles. */
  const setHandles = (list: Key[], i: number, b: Handles): Key[] => list.map((k, j) => (j === i ? { ...k, e: "bezier", b } : k));

  const moveHandle = (e: React.PointerEvent, i: number, which: 0 | 1) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const a = stored[i]!;
    const b = stored[i + 1]!;
    const start = handlesOf(a) ?? BEZIER;
    const dt = Math.max(1, b.t - a.t);
    const dv = b.v - a.v || Math.max(1e-6, (max - min) / 4);
    let next: Key[] | null = null;
    drag(
      e,
      (m) => {
        const now = local(m);
        const x = Math.min(1, Math.max(0, (timeAt(now.x) - a.t) / dt));
        const y = Math.min(3, Math.max(-2, (valueFor(now.y, [min, max]) - a.v) / dv));
        const handles = [...start] as Handles;
        handles[which * 2] = x;
        handles[which * 2 + 1] = y;
        next = setHandles(stored, i, handles);
        setLive(next);
      },
      () => {
        if (next) void save(next).finally(() => setLive(null));
        else setLive(null);
      },
    );
  };

  const add = (e: React.MouseEvent) => {
    if (!active) return;
    const at = local(e);
    const t = Math.round(Math.min(duration, Math.max(0, timeAt(at.x))));
    void run({ cmd: "set_key", clip: clip.id, prop: active, at: t / fps, value: Math.min(hi, Math.max(lo, valueFor(at.y, [min, max]))) });
  };

  const addHere = () => {
    const t = Math.min(clip.duration, Math.max(0, frame - clip.start));
    if (active) void run({ cmd: "set_key", clip: clip.id, prop: active, at: t / fps });
  };

  const pathOf = (prop: string, list: Key[]) => {
    const range = scaleOf(prop);
    const points: string[] = [];
    const step = Math.max(2, gw / 500);
    for (let px = 0; px <= gw; px += step) points.push(`${(LEFT + px).toFixed(1)},${yOf(valueAt(list, (px / gw) * duration, 0), range).toFixed(1)}`);
    points.push(`${LEFT + gw},${yOf(valueAt(list, duration, 0), range)}`);
    return points.join(" ");
  };

  const ticks = [0, 1, 2, 3, 4].map((i) => min + ((max - min) * i) / 4);
  const seconds = duration / fps;
  const timeStep = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find((s) => (s / seconds) * gw >= 56) ?? 120;
  const timeTicks: number[] = [];
  for (let s = 0; s <= seconds + 1e-6; s += timeStep) timeTicks.push(s);
  const playhead = frame - clip.start;
  const key = keys[selected];
  const eases = key ? EASES.filter((e) => selected < keys.length - 1 || e.id === key.e) : [];

  const keyMenu = (e: React.MouseEvent, index: number) => {
    setSelected(index);
    contextMenu(e, [
      { heading: "Weiter zum nächsten Keyframe" },
      ...EASES.map((ease) => ({
        label: ease.label,
        disabled: index >= stored.length - 1,
        checked: stored[index]!.e === ease.id,
        run: () => edit(index, { e: ease.id, b: ease.id === "bezier" ? (handlesOf(stored[index]!) ?? BEZIER) : undefined }),
      })),
      "line",
      { label: "Keyframe löschen", danger: true, run: () => void save(stored.filter((_, j) => j !== index)) },
    ]);
  };

  return (
    <section className="curve-editor" aria-label="Kurven">
      <div className="ce-bar">
        <div className="ce-chips">
          {shown.length === 0 && <span className="muted">Keine Kurve gewählt</span>}
          {shown.map((prop, i) => (
            <span key={prop} className={prop === active ? "ce-chip on" : "ce-chip"} style={{ "--c": COLORS[i % COLORS.length] } as React.CSSProperties}>
              <button type="button" className="bare" onClick={() => setActive(prop)} data-tip="Diese Kurve bearbeiten">
                {propLabel(clip, prop)}
              </button>
              <button type="button" className="bare x" aria-label="Kurve ausblenden" data-tip="Kurve ausblenden" onClick={() => toggleCurve(prop)}>
                <Close size={10} />
              </button>
            </span>
          ))}
        </div>
        <div className="ce-tools">
          {key && (
            <>
              <label className="ce-field">
                Zeit
                <input
                  key={`t${selected}${key.t}`}
                  type="number"
                  step={0.05}
                  min={0}
                  defaultValue={(key.t / fps).toFixed(2)}
                  onBlur={(e) => {
                    const t = Math.round(Number(e.target.value) * fps);
                    const lowest = selected > 0 ? stored[selected - 1]!.t + 1 : 0;
                    const highest = selected < stored.length - 1 ? stored[selected + 1]!.t - 1 : clip.duration;
                    if (Number.isFinite(t) && t !== key.t) edit(selected, { t: Math.min(highest, Math.max(lowest, t)) });
                  }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
                s
              </label>
              <label className="ce-field">
                Wert
                <input
                  key={`v${selected}${key.v}`}
                  type="number"
                  step={Math.abs(hi - lo) > 20 ? 1 : 0.05}
                  defaultValue={Number(key.v.toFixed(3))}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v !== key.v) edit(selected, { v: Math.min(hi, Math.max(lo, v)) });
                  }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
              </label>
              <span className="ce-eases">
                {eases.map((ease) => (
                  <button
                    type="button"
                    key={ease.id}
                    className={key.e === ease.id ? "on" : ""}
                    data-tip={ease.label}
                    onClick={() => edit(selected, { e: ease.id, b: ease.id === "bezier" ? (handlesOf(key) ?? BEZIER) : undefined })}
                  >
                    {ease.short}
                  </button>
                ))}
              </span>
              <button type="button" className="icon" data-tip="Keyframe löschen" aria-label="Keyframe löschen" onClick={() => void save(stored.filter((_, j) => j !== selected))}>
                <Trash size={14} />
              </button>
            </>
          )}
          <button type="button" className="icon" data-tip="Keyframe an der Abspielposition" aria-label="Keyframe hinzufügen" disabled={!active} onClick={addHere}>
            <Diamond size={13} />
          </button>
          <button type="button" className="icon" data-tip="Kurven schließen" aria-label="Kurven schließen" onClick={close}>
            <Close size={13} />
          </button>
        </div>
      </div>
      <div className="ce-graph" ref={box}>
        {shown.length === 0 ? (
          <p className="muted">Beim Wert im Eigenschaften-Feld auf das Wellen-Symbol klicken, um seine Kurve hier zu bearbeiten.</p>
        ) : (
          <svg width={size.w} height={size.h} onDoubleClick={add} onPointerDown={(e) => {
            const at = local(e);
            if (e.button === 0 && at.x >= LEFT) seek(clip.start + Math.round(Math.min(duration, Math.max(0, timeAt(at.x)))));
          }}>
            {timeTicks.map((s) => (
              <g key={s}>
                <line className="grid" x1={xOf(s * fps)} x2={xOf(s * fps)} y1={TOP} y2={TOP + gh} />
                <text className="label" x={xOf(s * fps)} y={size.h - 6} textAnchor="middle">
                  {`${s.toFixed(s < 1 ? 2 : 1).replace(".", ",")} s`}
                </text>
              </g>
            ))}
            {ticks.map((v, i) => (
              <g key={i}>
                <line className="grid" x1={LEFT} x2={LEFT + gw} y1={yOf(v, [min, max])} y2={yOf(v, [min, max])} />
                <text className="label" x={LEFT - 6} y={yOf(v, [min, max]) + 3} textAnchor="end">
                  {fmt(v)}
                </text>
              </g>
            ))}
            {min < 0 && max > 0 && <line className="zero" x1={LEFT} x2={LEFT + gw} y1={yOf(0, [min, max])} y2={yOf(0, [min, max])} />}
            {shown.map((prop, i) => {
              const list = prop === active ? keys : (clip.keys[prop] ?? []);
              return <polyline key={prop} className={prop === active ? "line on" : "line"} style={{ stroke: COLORS[i % COLORS.length] }} points={pathOf(prop, list)} onPointerDown={(e) => { if (prop !== active) { e.stopPropagation(); setActive(prop); } }} />;
            })}
            {playhead >= 0 && playhead <= duration && <line className="playhead-line" x1={xOf(playhead)} x2={xOf(playhead)} y1={TOP} y2={TOP + gh} />}
            {key && (
              <>
                {[selected - 1, selected].map((i) => {
                  const a = keys[i];
                  const b = keys[i + 1];
                  const handles = a && b ? handlesOf(a) : null;
                  if (!a || !b || !handles) return null;
                  const dt = b.t - a.t;
                  const dv = b.v - a.v || Math.max(1e-6, (max - min) / 4);
                  const p1 = { x: xOf(a.t + handles[0] * dt), y: yOf(a.v + handles[1] * dv, [min, max]) };
                  const p2 = { x: xOf(a.t + handles[2] * dt), y: yOf(a.v + handles[3] * dv, [min, max]) };
                  const out = i === selected;
                  return (
                    <g key={i} className="handles-pair">
                      {out ? (
                        <>
                          <line x1={xOf(a.t)} y1={yOf(a.v, [min, max])} x2={p1.x} y2={p1.y} />
                          <circle className="handle" cx={p1.x} cy={p1.y} r={4.5} onPointerDown={(e) => moveHandle(e, i, 0)} />
                        </>
                      ) : (
                        <>
                          <line x1={xOf(b.t)} y1={yOf(b.v, [min, max])} x2={p2.x} y2={p2.y} />
                          <circle className="handle" cx={p2.x} cy={p2.y} r={4.5} onPointerDown={(e) => moveHandle(e, i, 1)} />
                        </>
                      )}
                    </g>
                  );
                })}
              </>
            )}
            {keys.map((k, i) => (
              <rect
                key={i}
                className={i === selected ? "key on" : "key"}
                x={xOf(k.t) - 5}
                y={yOf(k.v, [min, max]) - 5}
                width={10}
                height={10}
                transform={`rotate(45 ${xOf(k.t)} ${yOf(k.v, [min, max])})`}
                data-tip={`${fmt(k.v)} · ${EASES.find((e) => e.id === k.e)?.label ?? k.e} · Rechtsklick: Verlauf`}
                onPointerDown={(e) => moveKey(e, i)}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => keyMenu(e, i)}
              />
            ))}
          </svg>
        )}
      </div>
    </section>
  );
}
