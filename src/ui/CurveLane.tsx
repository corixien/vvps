/** The curve of one animated property, below its track. */
import { useState } from "react";
import { run } from "../core";
import { effectInfo } from "../engine/effects";
import { valueAt } from "../engine/keyframes";
import type { Clip, Ease, Key } from "../types";
import { PROPS } from "./ClipPanel";
import { drag } from "./controls";
import { contextMenu } from "./Popups";

export const EASES: { id: Ease; label: string }[] = [
  { id: "smooth", label: "Weich" },
  { id: "linear", label: "Gleichmäßig" },
  { id: "in", label: "Langsam los" },
  { id: "out", label: "Sanft ankommen" },
  { id: "back", label: "Überschwingen" },
  { id: "elastic", label: "Federn" },
  { id: "bounce", label: "Hüpfen" },
  { id: "hold", label: "Halten (Sprung)" },
];

/** Range the lane shows: the usual one of the property, widened by its values. */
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

export function CurveLane({ clip, prop, fps, left, width, height, seek }: { clip: Clip; prop: string; fps: number; left: number; width: number; height: number; seek: (frame: number) => void }) {
  const [live, setLive] = useState<Key[] | null>(null);
  const stored = clip.keys[prop] ?? [];
  const keys = live ?? stored;
  const [min, max] = rangeOf(clip, prop, stored);
  const pad = 7;
  const x = (t: number) => (t / clip.duration) * width;
  const y = (v: number) => pad + (1 - (v - min) / Math.max(1e-6, max - min)) * (height - pad * 2);
  const valueFor = (py: number) => min + (1 - (py - pad) / (height - pad * 2)) * (max - min);

  const save = (list: Key[]) =>
    run({ cmd: "set_keys", clip: clip.id, prop, keys: list.map((k) => ({ at: k.t / fps, value: k.v, ease: k.e })) });

  const points: string[] = [];
  const step = Math.max(2, width / 600);
  for (let px = 0; px <= width; px += step) points.push(`${px.toFixed(1)},${y(valueAt(keys, (px / width) * clip.duration, 0)).toFixed(1)}`);
  points.push(`${width},${y(valueAt(keys, clip.duration, 0))}`);

  const move = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const key = stored[index]!;
    const from = { x: e.clientX, y: e.clientY };
    const lowest = index > 0 ? stored[index - 1]!.t + 1 : 0;
    const highest = index < stored.length - 1 ? stored[index + 1]!.t - 1 : clip.duration;
    let next: Key[] | null = null;
    drag(
      e,
      (m) => {
        const dx = m.clientX - from.x;
        const dy = m.clientY - from.y;
        if (!next && Math.hypot(dx, dy) < 3) return;
        // Shift holds the time, Ctrl the value.
        const t = m.shiftKey ? key.t : Math.min(highest, Math.max(lowest, Math.round(key.t + (dx / width) * clip.duration)));
        const v = m.ctrlKey ? key.v : Math.min(max, Math.max(min, valueFor(y(key.v) + dy)));
        next = stored.map((k, i) => (i === index ? { ...k, t, v } : k));
        setLive(next);
      },
      () => {
        if (next) void save(next).finally(() => setLive(null));
        else seek(clip.start + Math.min(key.t, clip.duration - 1));
      },
    );
  };

  const add = (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = Math.round(((e.clientX - box.left) / width) * clip.duration);
    void run({ cmd: "set_key", clip: clip.id, prop, at: t / fps, value: Math.min(max, Math.max(min, valueFor(e.clientY - box.top))) });
  };

  return (
    <svg className="curve" style={{ left, width, height }} viewBox={`0 0 ${width} ${height}`} onDoubleClick={add} onPointerDown={(e) => e.stopPropagation()}>
      {min < 0 && max > 0 && <line className="zero" x1={0} x2={width} y1={y(0)} y2={y(0)} />}
      <polyline points={points.join(" ")} />
      {keys.map((k, i) => (
        <circle
          key={i}
          cx={x(k.t)}
          cy={y(k.v)}
          r={5}
          data-tip={`${k.v.toFixed(2).replace(".", ",")} · ${EASES.find((e) => e.id === k.e)!.label} · Rechtsklick: Verlauf`}
          onPointerDown={(e) => move(e, i)}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) =>
            contextMenu(e, [
              { heading: "Weiter zum nächsten Keyframe" },
              ...EASES.map((ease) => ({ label: ease.label, checked: k.e === ease.id, run: () => void save(stored.map((o, j) => (j === i ? { ...o, e: ease.id } : o))) })),
              "line",
              { label: "Keyframe löschen", danger: true, run: () => void save(stored.filter((_, j) => j !== i)) },
            ])
          }
        />
      ))}
    </svg>
  );
}
