// Runs inside a graphics worker, before the graphic's own code. Graphics are
// code (often written by Claude), so they get a canvas and nothing else: a worker
// has no window and no way into the app, and the network is taken away here.
for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "importScripts", "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker"]) {
  for (let target = self; target; target = Object.getPrototypeOf(target)) {
    if (Object.prototype.hasOwnProperty.call(target, name)) delete target[name];
  }
  Object.defineProperty(self, name, { value: undefined });
}

const post = self.postMessage.bind(self);
let definition = null;
function graphic(spec) {
  definition = spec;
}

const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const lerp = (a, b, k) => a + (b - a) * k;
/** 0 to 1 between `start` and `start + length` seconds. */
const progress = (t, start = 0, length = 0.5) => clamp((t - start) / length);
const ease = {
  in: (k) => k * k * k,
  out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  expo: (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k)),
  back: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
};
/** 0 until the end of the clip, then up to 1: for leaving animations. */
const outro = (t, duration, length = 0.4) => ease.in(clamp((t - (duration - length)) / length));
const font = (size, weight = 600) => `${weight} ${size}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
/** Sets the font, shrunk if `text` would not fit into `width`. */
function fitFont(ctx, text, width, size, weight = 600) {
  ctx.font = font(size, weight);
  const measured = ctx.measureText(text).width;
  const used = measured > width ? (size * width) / measured : size;
  ctx.font = font(used, weight);
  return used;
}
/** Breaks `text` into lines that fit, using the current font. */
function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of String(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}
function box(ctx, x, y, width, height, radius, color) {
  if (width <= 0 || height <= 0) return;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
  ctx.fillStyle = color;
  ctx.fill();
}

let canvas = null;
let context = null;

/** The design of the project, drawn the way the design editor shows it. */
function designed(ctx, t, p, info, kind) {
  DesignCore.draw(ctx, t, p, info, kind, info.design);
}

// Helpers for graphics of your own that follow the design of the project.
const dcolor = (info, name) => info.design.colors[name] ?? "#ff00ff";
const dfont = (info, role, size, weight) =>
  `${weight ?? info.design.weight} ${size}px "${info.design.fonts[role === "body" ? "body" : "heading"]}", "Segoe UI Variable Display", "Segoe UI", sans-serif`;
const deased = (info) => ({ weich: ease.out, schnell: ease.expo, federnd: ease.back, linear: (k) => k })[info.design.motion.style] ?? ease.out;
const dspeed = (info) => Math.max(0.2, info.design.motion.speed || 1);
/** A panel in the style of the design: bar, card, block, line or minimal. */
function dpanel(ctx, info, x, y, w, h) {
  const d = info.design;
  const r = Math.min(d.radius, w / 2, h / 2);
  ctx.save();
  if (d.style === "linie" || d.style === "minimal") {
    ctx.fillStyle = dcolor(info, "accent");
    if (d.style === "linie") ctx.fillRect(x, y + h + 6, Math.min(w, 160), 8);
    else ctx.fillRect(x - 26, y, 8, h);
  } else {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = dcolor(info, d.style === "kasten" ? "accent" : d.style === "karte" ? "panel" : "bg");
    ctx.globalAlpha *= d.style === "kasten" ? 1 : 0.94;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (d.style === "karte") {
      ctx.lineWidth = 3;
      ctx.strokeStyle = dcolor(info, "accent");
      ctx.stroke();
    } else if (d.style === "balken") {
      ctx.fillStyle = dcolor(info, "accent");
      ctx.fillRect(x - 14, y, 14, h);
    }
  }
  ctx.restore();
}

self.onmessage = async ({ data }) => {
  // Fonts come from the window; the worker cannot fetch them itself.
  if (data.type === "font") {
    try {
      const face = new FontFace(data.family, data.data, { weight: data.weight || "100 900" });
      await face.load();
      self.fonts.add(face);
      post({ type: "font-ready", family: data.family });
    } catch (error) {
      post({ type: "font-ready", family: data.family, error: String(error) });
    }
    return;
  }
  try {
    if (!canvas || canvas.width !== data.width || canvas.height !== data.height) {
      canvas = new OffscreenCanvas(data.width, data.height);
      context = canvas.getContext("2d");
    }
    context.reset();
    // Graphics think in a picture whose short side is 1080, whatever the output.
    const scale = Math.min(data.width, data.height) / 1080;
    context.scale(scale, scale);
    const params = { ...definition.params };
    for (const [key, value] of Object.entries(data.params)) {
      params[key] = typeof params[key] === "number" ? Number(value) : value;
    }
    const width = data.width / scale;
    const height = data.height / scale;
    // A transition on the clip replaces the graphic's own entrance and exit (_ein / _aus = 0):
    // the graphic is then drawn as if the entrance were over and the exit still far away.
    const SKIP = 5;
    const skipIn = Number(params._ein ?? 1) === 0;
    const skipOut = Number(params._aus ?? 1) === 0;
    const t = data.t + (skipIn ? SKIP : 0);
    const duration = data.duration + (skipIn ? SKIP : 0) + (skipOut ? SKIP : 0);
    definition.draw(context, t, params, { width, height, duration, portrait: height > width, design: DesignCore.tokens(data.design) });
    const bitmap = canvas.transferToImageBitmap();
    post({ type: "frame", id: data.id, bitmap }, [bitmap]);
  } catch (error) {
    post({ type: "error", id: data.id, message: String(error) });
  }
};

// Sent after the graphic's code has run.
queueMicrotask(() => {
  if (!definition || typeof definition.draw !== "function") {
    post({ type: "error", message: "graphic({ name, params, draw }) fehlt" });
  } else {
    const { name, description = "", params = {}, labels = {}, controls = {} } = definition;
    post({ type: "info", name: String(name), description: String(description), params, labels, controls });
  }
});
