/** Keyframes and speed ramps. The same maths lives in `src-tauri/src/anim.rs`. */
import type { Clip, Ease, Key } from "../types";

export function ease(kind: Ease, raw: number): number {
  const k = Math.min(1, Math.max(0, raw));
  switch (kind) {
    case "linear":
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
  return a.v + (b.v - a.v) * ease(a.e, (t - a.t) / (b.t - a.t));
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
