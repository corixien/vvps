/** Keyframes and speed ramps. The same maths lives in `src-tauri/src/anim.rs`. */
import type { Clip, Ease, Handles, Key } from "../types";

/** What a new free curve starts as: a gentle ease in and out. */
export const BEZIER: Handles = [0.42, 0, 0.58, 1];

/** A cubic Bézier from (0, 0) to (1, 1): the height at horizontal position `raw`. */
export function bezier(b: Handles, raw: number): number {
  const k = Math.min(1, Math.max(0, raw));
  const x1 = Math.min(1, Math.max(0, b[0]));
  const x2 = Math.min(1, Math.max(0, b[2]));
  const [y1, y2] = [b[1], b[3]];
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const x = (s: number) => ((ax * s + bx) * s + cx) * s;
  const y = (s: number) => ((ay * s + by) * s + cy) * s;
  let s = k;
  for (let i = 0; i < 8; i++) {
    const error = x(s) - k;
    if (Math.abs(error) < 1e-7) return y(s);
    const d = (3 * ax * s + 2 * bx) * s + cx;
    if (Math.abs(d) < 1e-6) break;
    s -= error / d;
  }
  let low = 0;
  let high = 1;
  s = k;
  for (let i = 0; i < 40; i++) {
    const error = x(s) - k;
    if (Math.abs(error) < 1e-7) break;
    if (error > 0) high = s;
    else low = s;
    s = (low + high) / 2;
  }
  return y(s);
}

/** The fraction of the way to the next key after `k` of the time. */
export function shape(key: Key, k: number): number {
  return key.e === "bezier" ? bezier(key.b ?? BEZIER, k) : ease(key.e, k);
}
export function ease(kind: Ease, raw: number): number {
  const k = Math.min(1, Math.max(0, raw));
  switch (kind) {
    case "linear":
    case "bezier":
      return k;
    case "hold":
      return k >= 1 ? 1 : 0;
    case "smooth":
      return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    case "in":
      return k * k * k;
    case "out":
      return 1 - (1 - k) ** 3;
    case "back":
      return 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
    case "elastic":
      return k === 0 || k === 1 ? k : 2 ** (-10 * k) * Math.sin(((k * 10 - 0.75) * Math.PI * 2) / 3) + 1;
    case "bounce": {
      const n = 7.5625;
      const d = 2.75;
      if (k < 1 / d) return n * k * k;
      if (k < 2 / d) return n * (k - 1.5 / d) ** 2 + 0.75;
      if (k < 2.5 / d) return n * (k - 2.25 / d) ** 2 + 0.9375;
      return n * (k - 2.625 / d) ** 2 + 0.984375;
    }
  }
}

/** The value `t` frames into the clip; `base` when there are no keyframes. */
export function valueAt(keys: Key[] | undefined, t: number, base: number): number {
  if (!keys?.length) return base;
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  if (t <= first.t) return first.v;
  if (t >= last.t) return last.v;
  let i = 1;
  while (keys[i]!.t <= t) i++;
  const a = keys[i - 1]!;
  const b = keys[i]!;
  return a.v + (b.v - a.v) * shape(a, (t - a.t) / (b.t - a.t));
}

/** A property of a clip at `t` frames after its start. */
export function propAt(clip: Clip, prop: string, t: number): number {
  return valueAt(clip.keys[prop], t, (clip as unknown as Record<string, number>)[prop]!);
}

export const speedAt = (clip: Clip, t: number) => Math.min(16, Math.max(0.1, valueAt(clip.keys.speed, t, clip.speed)));

// Seconds of source used up per whole frame, remembered per clip object.
const spans = new WeakMap<Clip, number[]>();

/** Seconds of source material used up after `local` frames. */
export function sourceSpan(clip: Clip, local: number, fps: number): number {
  if (!clip.keys.speed?.length) return (local / fps) * clip.speed;
  if (local <= 0) return (local / fps) * speedAt(clip, 0);
  let table = spans.get(clip);
  if (!table) {
    table = [0];
    for (let f = 0; f < clip.duration; f++) table.push(table[f]! + speedAt(clip, f + 0.5) / fps);
    spans.set(clip, table);
  }
  const whole = Math.min(clip.duration, Math.floor(local));
  return table[whole]! + ((local - whole) / fps) * speedAt(clip, whole + 0.5);
}

/** The frame from the clip start at which `seconds` of source are used up. */
export function frameOfSource(clip: Clip, seconds: number, fps: number): number {
  if (!clip.keys.speed?.length) return Math.max(0, Math.round((seconds / clip.speed) * fps));
  let used = 0;
  for (let f = 0; f < clip.duration; f++) {
    const next = used + speedAt(clip, f + 0.5) / fps;
    if (next >= seconds) return seconds - used < next - seconds ? f : f + 1;
    used = next;
  }
  return clip.duration;
}
