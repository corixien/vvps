/** Where a graphic really draws: the rectangle around its visible pixels, in project pixels. */
import type { Project } from "../types";
import { graphicFor } from "./graphics";
import type { View } from "./timeline";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Longest side of the pictures that are searched for visible pixels. */
const PROBE = 480;
/** Alpha above this counts as visible. */
const VISIBLE = 6;

const known = new Map<string, Rect | null>();
const pending = new Set<string>();

/** Same key, same rectangle: it depends on the graphic, its settings, its length and the look of the project. */
export function boundsKey(view: View, project: Project): string {
  const { media, clip, duration } = view;
  return JSON.stringify([media.path, media.revision, clip.params, Math.round(duration * 4) / 4, project.width, project.height, project.design ?? null]);
}

/** The rectangle if it has been measured; null means the graphic draws nothing. */
/** The middle of what a clip's graphic last drew, as a share of the picture, and the picture's height per width. */
export const middles = new Map<string, { x: number; y: number; aspect: number }>();

export function knownBounds(key: string): Rect | null | undefined {
  return known.get(key);
}

export function isMeasuring(key: string): boolean {
  return pending.has(key);
}

/** Draws the graphic at a few moments after its entrance and merges what it covers. */
async function measure(view: View, project: Project): Promise<Rect | null> {
  const { width: W, height: H } = project;
  const factor = Math.min(1, PROBE / Math.max(W, H));
  const [w, h] = [Math.max(2, Math.round(W * factor)), Math.max(2, Math.round(H * factor))];
  const duration = Math.max(0.2, view.duration);
  const times = [0.35, 0.5, 0.65].map((share) => Math.min(Math.max(duration * share, 0.6), Math.max(0, duration - 0.4)));
  const scratch = new OffscreenCanvas(w, h);
  const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (const t of new Set(times)) {
    const bitmap = await graphicFor(view.media).render({ t, duration, params: view.clip.params, width: w, height: h, design: project.design });
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3]! <= VISIBLE) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const k = 1 / factor;
  const rect = { x: x0 * k, y: y0 * k, w: (x1 + 1 - x0) * k, h: (y1 + 1 - y0) * k };
  // The whole picture, give or take a pixel, is the picture.
  if (rect.w >= W - 2 * k && rect.h >= H - 2 * k) return { x: 0, y: 0, w: W, h: H };
  return rect;
}

/** Starts measuring if nobody has; `done` is called when the answer is there. */
export function request(view: View, project: Project, done: () => void): void {
  const key = boundsKey(view, project);
  if (known.has(key) || pending.has(key)) return;
  pending.add(key);
  if (known.size > 400) known.clear();
  measure(view, project)
    .catch(() => null)
    .then((rect) => void known.set(key, rect))
    .finally(() => {
      pending.delete(key);
      done();
    });
}
