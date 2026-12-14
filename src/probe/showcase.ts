/** Demo reel (all transitions in one MP4) and a contact sheet for visual checks. */
import { Compositor } from "../engine/compositor";
import { demoScenes } from "../engine/demoScenes";
import { TRANSITIONS } from "../engine/transitions";
import { encodeMp4, type Encoded } from "./media";

const FPS = 30;
const HOLD = 0.7;

export function renderReel(onProgress?: (done: number) => void): Promise<Encoded> {
  const width = 1280;
  const height = 720;
  const gl = new OffscreenCanvas(width, height);
  const compositor = new Compositor(gl);
  const out = new OffscreenCanvas(width, height);
  const ctx = out.getContext("2d")!;
  const scenes = demoScenes();

  // Each segment holds the source, runs the transition, holds the target.
  let time = 0;
  const segments = TRANSITIONS.map((transition, index) => {
    const segment = { transition, index, start: time };
    time += HOLD * 2 + transition.duration;
    return segment;
  });

  return encodeMp4(
    out,
    Math.round(time * FPS),
    FPS,
    (frame) => {
      const t = frame / FPS;
      const { transition, index, start } = segments.findLast((s) => s.start <= t)!;
      const from = scenes[index % 2]!(t);
      const to = scenes[(index + 1) % 2]!(t);
      compositor.render(transition, from, to, (t - start - HOLD) / transition.duration);
      ctx.drawImage(gl, 0, 0);
      const label = `${transition.group === "ruhig" ? "Ruhig" : "Edit"} · ${transition.name}`;
      ctx.font = "600 30px 'Segoe UI', sans-serif";
      ctx.fillStyle = "#0f1620cc";
      ctx.beginPath();
      ctx.roundRect(28, height - 82, ctx.measureText(label).width + 40, 54, 14);
      ctx.fill();
      ctx.fillStyle = "#f3f6f9";
      ctx.fillText(label, 48, height - 45);
    },
    onProgress,
  );
}

/** One row per transition, one column per moment. */
export async function renderContactSheet(): Promise<Blob> {
  const steps = [0.25, 0.4, 0.49, 0.6, 0.75];
  const w = 384;
  const h = 216;
  const labelWidth = 190;
  const gl = new OffscreenCanvas(w, h);
  const compositor = new Compositor(gl);
  const sheet = new OffscreenCanvas(labelWidth + steps.length * (w + 4), TRANSITIONS.length * (h + 4));
  const ctx = sheet.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const [a, b] = demoScenes();
  TRANSITIONS.forEach((transition, row) => {
    ctx.fillStyle = "#0f1620";
    ctx.font = "600 17px 'Segoe UI', sans-serif";
    ctx.fillText(transition.name, 8, row * (h + 4) + h / 2);
    steps.forEach((p, col) => {
      compositor.render(transition, a(2), b(2), p);
      ctx.drawImage(gl, labelWidth + col * (w + 4), row * (h + 4));
    });
  });
  return sheet.convertToBlob({ type: "image/png" });
}
