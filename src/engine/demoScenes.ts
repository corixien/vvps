/** Two drawn, moving scenes so transitions can be judged without any footage. */
import type { Picture } from "./compositor";

const W = 1280;
const H = 720;

/** Deterministic pseudo random number in [0, 1). */
const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function ridge(ctx: OffscreenCanvasRenderingContext2D, base: number, height: number, shift: number, color: string, seed: number) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) {
    const u = x + shift;
    const y = base - height * (0.55 * Math.sin(u / 190 + seed) + 0.3 * Math.sin(u / 73 + seed * 2) + 0.15 * Math.sin(u / 31));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H);
  ctx.fill();
}

function mountains(ctx: OffscreenCanvasRenderingContext2D, t: number) {
  const sky = ["#f6b26b", "#f79d65", "#f4845f", "#f27059", "#e8635a"];
  sky.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, (i * H) / 8, W, H);
  });
  ctx.fillStyle = "#fff1d0";
  ctx.beginPath();
  ctx.arc(W * 0.68, H * 0.36 + Math.sin(t / 4) * 8, 74, 0, Math.PI * 2);
  ctx.fill();
  ridge(ctx, H * 0.6, 90, t * 12, "#b4536a", 1);
  ridge(ctx, H * 0.7, 80, t * 28, "#7a3b69", 4);
  ridge(ctx, H * 0.82, 60, t * 60, "#432c5c", 7);
  ridge(ctx, H * 0.94, 40, t * 120, "#211b3d", 9);
  ctx.strokeStyle = "#211b3d";
  ctx.lineWidth = 4;
  for (let i = 0; i < 7; i++) {
    const x = ((rnd(i) * W + t * 70) % (W + 80)) - 40;
    const y = H * 0.18 + rnd(i + 20) * 120 + Math.sin(t * 3 + i) * 6;
    const flap = Math.sin(t * 9 + i * 2) * 8;
    ctx.beginPath();
    ctx.moveTo(x - 16, y - flap);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 16, y - flap);
    ctx.stroke();
  }
}

function city(ctx: OffscreenCanvasRenderingContext2D, t: number) {
  ctx.fillStyle = "#0b132b";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#dbe7ff";
  for (let i = 0; i < 140; i++) {
    const size = 1 + rnd(i + 2) * 2;
    ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(t * 2 + i));
    ctx.fillRect(rnd(i) * W, rnd(i + 1) * H * 0.55, size, size);
  }
  ctx.globalAlpha = 1;
  const layers = [
    { speed: 14, color: "#1c2541", lit: "#5bc0be", min: 200, extra: 200 },
    { speed: 40, color: "#232f52", lit: "#ffd166", min: 140, extra: 240 },
  ];
  layers.forEach((layer, li) => {
    const step = 130;
    const offset = t * layer.speed;
    const first = Math.floor(offset / step);
    for (let i = first; i < first + Math.ceil(W / step) + 2; i++) {
      const x = i * step - offset;
      const h = layer.min + rnd(i + li * 50) * layer.extra;
      ctx.fillStyle = layer.color;
      ctx.fillRect(x, H - 90 - h, step - 12, h);
      ctx.fillStyle = layer.lit;
      for (let wy = H - 90 - h + 16; wy < H - 110; wy += 26) {
        for (let wx = 12; wx < step - 30; wx += 24) {
          if (rnd(i * 31 + wy * 7 + wx + li) > 0.55) ctx.fillRect(x + wx, wy, 10, 14);
        }
      }
    }
  });
  ctx.fillStyle = "#05080f";
  ctx.fillRect(0, H - 90, W, 90);
  for (let i = 0; i < 9; i++) {
    const right = i % 2 === 0;
    const raw = (rnd(i) * W + t * (220 + rnd(i + 3) * 160)) % (W + 120);
    ctx.fillStyle = right ? "#ff5d73" : "#f3f6f9";
    ctx.fillRect(right ? raw - 60 : W - raw + 60, H - (right ? 58 : 32), 46, 8);
  }
}

function scene(draw: (ctx: OffscreenCanvasRenderingContext2D, t: number) => void) {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext("2d")!;
  return (t: number): Picture => {
    draw(ctx, t);
    return { image: canvas, width: W, height: H };
  };
}

export const demoScenes = () => [scene(mountains), scene(city)] as const;
