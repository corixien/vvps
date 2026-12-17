/**
 * The effect catalogue (shared with the core) and a fragment shader per picture
 * effect. Shaders get the numbers of their effect in `p[]` and its colours in
 * `c[]`, both in the order of the catalogue.
 */
import catalogue from "./effects.json";

export interface ParamInfo {
  key: string;
  label: string;
  min?: number;
  max?: number;
  default: number | string;
  choices?: string[];
  file?: boolean;
}

export interface EffectInfo {
  kind: string;
  name: string;
  group: "bild" | "maske" | "farbe" | "ton";
  params: ParamInfo[];
}

export const EFFECTS = catalogue as EffectInfo[];

export const GROUPS: { id: EffectInfo["group"]; name: string }[] = [
  { id: "bild", name: "Bild" },
  { id: "maske", name: "Freistellen" },
  { id: "farbe", name: "Farbe" },
  { id: "ton", name: "Ton" },
];

export function effectInfo(kind: string): EffectInfo {
  const found = EFFECTS.find((e) => e.kind === kind);
  if (!found) throw new Error(`Unbekannter Effekt: ${kind}`);
  return found;
}

/** An effect as it is drawn at one moment. */
export interface Fx {
  kind: string;
  p: number[];
  c: [number, number, number][];
  file: string;
}

export const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Numbers, colours and file of an effect, with defaults filled in. */
export function toFx(kind: string, params: Record<string, string | number>, animated: (key: string, base: number) => number): Fx {
  const fx: Fx = { kind, p: [], c: [], file: "" };
  for (const info of effectInfo(kind).params) {
    const value = params[info.key] ?? info.default;
    if (info.file) fx.file = String(value);
    else if (typeof value === "string") fx.c.push(rgb(value));
    else fx.p.push(info.choices ? value : animated(info.key, value));
  }
  return fx;
}

const HEADER = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uTex;
uniform vec2 res;
uniform float unit;
uniform float time;
uniform float p[8];
uniform vec3 c[3];
/* Centre and half size of the clip in pixels (y down), and its angle. */
uniform vec4 rect;
uniform float rectAngle;
uniform sampler3D uLut;
uniform float lutSize;
in vec2 vUv;
out vec4 outColor;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec4 straight(vec4 v) { return vec4(v.rgb / max(v.a, 0.0001), v.a); }
vec4 premultiplied(vec3 rgb, float a) { return vec4(clamp(rgb, 0.0, 1.0) * a, a); }
float hash(vec2 q) { vec3 r = fract(vec3(q.xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
/* Pixel position with y pointing down, like the picture is seen. */
vec2 pixel() { return vec2(vUv.x, 1.0 - vUv.y) * res; }
`;

/** Effects that only change the colour of each pixel. */
const colour = (body: string) => `void main() {
  vec4 s = straight(texture(uTex, vUv));
  vec3 v = s.rgb;
  ${body}
  outColor = premultiplied(v, s.a);
}`;

/** One direction of a Gaussian blur; mip levels keep large radii cheap. */
const blur = (dx: number, dy: number) => `void main() {
  float radius = p[0] * unit;
  if (radius < 0.5) { outColor = texture(uTex, vUv); return; }
  float step = radius / 6.0;
  float lod = max(0.0, log2(step));
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 24.0);
    sum += textureLod(uTex, vUv + vec2(${dx}.0, ${dy}.0) * float(i) * step / res, lod) * w;
    total += w;
  }
  outColor = sum / total;
}`;

const BODIES: Record<string, string[]> = {
  blur: [blur(1, 0), blur(0, 1)],
  sharpen: [`void main() {
    vec4 m = texture(uTex, vUv);
    vec2 d = vec2(1.5 * unit) / res;
    vec4 n = texture(uTex, vUv + vec2(d.x, 0.0)) + texture(uTex, vUv - vec2(d.x, 0.0))
      + texture(uTex, vUv + vec2(0.0, d.y)) + texture(uTex, vUv - vec2(0.0, d.y));
    outColor = vec4(clamp(m.rgb + (m.rgb * 4.0 - n.rgb) * p[0] * 0.5, 0.0, m.a), m.a);
  }`],
  vignette: [colour(`
    vec2 q = (vUv - 0.5) * vec2(res.x / res.y, 1.0);
    float d = length(q) / length(vec2(res.x / res.y, 1.0) * 0.5);
    v *= 1.0 - p[0] * smoothstep(p[1], p[1] + p[2], d);`)],
  mono: [colour(`v = mix(v, vec3(dot(v, LUMA)), p[0]);`)],
  sepia: [colour(`
    vec3 tone = vec3(dot(v, vec3(0.393, 0.769, 0.189)), dot(v, vec3(0.349, 0.686, 0.168)), dot(v, vec3(0.272, 0.534, 0.131)));
    v = mix(v, tone, p[0]);`)],
  glow: [`void main() {
    vec4 base = texture(uTex, vUv);
    float lod = max(0.0, log2(p[2] * unit));
    vec3 light = vec3(0.0);
    for (int level = 0; level < 3; level++) {
      float l = max(0.0, lod - float(level));
      vec2 d = exp2(l) / res;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853981;
        vec3 v = textureLod(uTex, vUv + vec2(cos(a), sin(a)) * d, l).rgb;
        light += v * max(0.0, dot(v, LUMA) - p[1]) / max(0.05, 1.0 - p[1]);
      }
    }
    outColor = vec4(min(base.rgb + light / 16.0 * p[0], vec3(1.0)), base.a);
  }`],
  pixelate: [`void main() {
    float size = max(1.0, p[0] * unit);
    vec2 q = (floor((vUv * res - res * 0.5) / size) + 0.5) * size + res * 0.5;
    outColor = texture(uTex, q / res);
  }`],
  mirror: [`void main() {
    vec2 q = vUv;
    int d = int(p[0] + 0.5);
    if (d != 1) q.x = 1.0 - q.x;
    if (d != 0) q.y = 1.0 - q.y;
    outColor = texture(uTex, q);
  }`],
  shake: [`void main() {
    float t = time * p[1];
    vec2 n = vec2(hash(vec2(floor(t), 1.0)), hash(vec2(floor(t), 2.0)));
    vec2 m = vec2(hash(vec2(floor(t) + 1.0, 1.0)), hash(vec2(floor(t) + 1.0, 2.0)));
    vec2 off = (mix(n, m, smoothstep(0.0, 1.0, fract(t))) - 0.5) * 2.0 * p[0] * unit;
    /* Zoomed a little so the edges never show. */
    float zoom = 1.0 + 2.0 * p[0] * unit / min(res.x, res.y);
    outColor = texture(uTex, (vUv - 0.5) / zoom + 0.5 + off / res);
  }`],
  rgbshift: [`void main() {
    vec2 off = vec2(p[0] * unit, 0.0) / res;
    vec4 r = texture(uTex, vUv + off);
    vec4 g = texture(uTex, vUv);
    vec4 b = texture(uTex, vUv - off);
    outColor = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
  }`],
  grain: [colour(`v += (hash(floor(pixel() / max(1.0, unit * 1.5)) + fract(time * 7.31) * 517.0) - 0.5) * p[0] * 0.5;`)],
  /* p: amount, speed. c[0]: colour of the leak. */
  lightleak: [colour(`
    float t = time * p[1];
    float band = 0.5 + 0.5 * sin(vUv.x * 2.2 + vUv.y * 1.1 + t);
    float glow = pow(0.5 + 0.5 * sin(vUv.x * 1.7 - vUv.y * 0.9 + t * 1.3), 3.0);
    vec3 leak = mix(c[0], vec3(1.0, 0.9, 0.7), glow * 0.5) * (0.3 + 0.7 * glow) * (0.4 + 0.6 * band);
    v = 1.0 - (1.0 - v) * (1.0 - clamp(leak * p[0], 0.0, 1.0));`)],
  scanlines: [colour(`
    float line = 0.5 + 0.5 * sin(pixel().y / max(1.0, unit * p[1]) * 3.14159265);
    float flicker = 1.0 - 0.03 * sin(time * 60.0);
    v *= (1.0 - p[0] * (1.0 - line) * 0.9) * mix(1.0, flicker, p[0]);`)],
  aberration: [`void main() {
    vec2 off = (vUv - 0.5) * p[0] * 0.012;
    vec4 r = texture(uTex, vUv + off);
    vec4 g = texture(uTex, vUv);
    vec4 b = texture(uTex, vUv - off);
    outColor = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
  }`],
  /* p: beats per minute, amount: a zoom that snaps in on every beat and settles. */
  pulse: [`void main() {
    float beat = fract(time * p[0] / 60.0);
    float zoom = 1.0 + pow(1.0 - beat, 3.0) * p[1];
    outColor = texture(uTex, (vUv - 0.5) / zoom + 0.5);
  }`],
  cinelook: [colour(`
    float l = dot(v, LUMA);
    vec3 tint = mix(vec3(0.84, 1.0, 1.1), vec3(1.12, 1.0, 0.86), smoothstep(0.2, 0.8, l));
    vec3 graded = (v * tint - 0.5) * 1.12 + 0.5;
    v = mix(v, graded, p[0]);`)],
  wobble: [`void main() {
    float t = time * p[1];
    vec2 w = vec2(sin(vUv.y * 28.0 + t * 3.0), cos(vUv.x * 22.0 + t * 2.3)) * p[0] * unit / res;
    float zoom = 1.0 + 2.0 * p[0] * unit / min(res.x, res.y);
    outColor = texture(uTex, (vUv - 0.5) / zoom + 0.5 + w);
  }`],
  invert: [colour(`v = mix(v, 1.0 - v, p[0]);`)],
  posterize: [colour(`float n = max(2.0, floor(p[0] + 0.5)) - 1.0; v = floor(v * n + 0.5) / n;`)],
  /* p: radius, border, shadow. c[0]: border colour. */
  frame: [`float box(vec2 q, vec2 half_, float r) { vec2 d = abs(q) - half_ + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
  void main() {
    vec4 img = texture(uTex, vUv);
    float a = rectAngle;
    vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (pixel() - rect.xy);
    float r = min(p[0] * unit, min(rect.z, rect.w));
    float d = box(q, rect.zw, r);
    float inside = 1.0 - smoothstep(-1.0, 1.0, d);
    vec4 picture = img * inside;
    float ring = p[1] > 0.0 ? smoothstep(-1.0, 1.0, d + p[1] * unit) * inside * step(0.001, img.a) : 0.0;
    picture = mix(picture, vec4(c[0], 1.0), ring);
    float soft = 40.0 * unit;
    float shade = p[2] * 0.7 * (1.0 - smoothstep(-soft * 0.5, soft, box(q - mat2(cos(a), -sin(a), sin(a), cos(a)) * vec2(0.0, 14.0 * unit), rect.zw, r)));
    outColor = picture + vec4(0.0, 0.0, 0.0, shade) * (1.0 - picture.a);
  }`],
  /* p: tolerance, softness, spill. c[0]: key colour. */
  chromakey: [`vec2 chroma(vec3 v) { float y = dot(v, LUMA); return vec2((v.b - y) * 0.565, (v.r - y) * 0.713); }
  void main() {
    vec4 s = straight(texture(uTex, vUv));
    vec3 v = s.rgb;
    float d = distance(chroma(v), chroma(c[0])) / max(0.05, length(chroma(c[0])));
    float keep = smoothstep(p[0], p[0] + p[1] + 0.001, d);
    vec3 k = c[0];
    if (k.g >= k.r && k.g >= k.b) v.g = mix(v.g, min(v.g, max(v.r, v.b)), p[2]);
    else if (k.b >= k.r) v.b = mix(v.b, min(v.b, max(v.r, v.g)), p[2]);
    else v.r = mix(v.r, min(v.r, max(v.g, v.b)), p[2]);
    outColor = premultiplied(v, s.a * keep);
  }`],
  /* p: threshold, softness, direction. */
  lumakey: [`void main() {
    vec4 s = straight(texture(uTex, vUv));
    float y = dot(s.rgb, LUMA);
    if (p[2] > 0.5) y = 1.0 - y;
    outColor = premultiplied(s.rgb, s.a * smoothstep(p[0], p[0] + p[1] + 0.001, y));
  }`],
  /* p: shape, x, y, width, height, rotation, feather, invert. */
  mask: [`void main() {
    vec4 img = texture(uTex, vUv);
    float a = radians(p[5]);
    vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (pixel() - vec2(p[1], p[2]) * res);
    vec2 half_ = max(vec2(p[3], p[4]) * res * 0.5, vec2(0.5));
    float d;
    if (p[0] < 0.5) { vec2 e = abs(q) - half_; d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0); }
    else d = (length(q / half_) - 1.0) * min(half_.x, half_.y);
    float soft = max(1.0, p[6] * min(res.x, res.y));
    float inside = 1.0 - smoothstep(-soft * 0.5, soft * 0.5, d);
    outColor = img * (p[7] > 0.5 ? 1.0 - inside : inside);
  }`],
  /* p: temperature, tint, exposure, vibrance. */
  temperature: [colour(`
    v *= vec3(1.0 + p[0] * 0.22 + p[1] * 0.08, 1.0 - p[1] * 0.18, 1.0 - p[0] * 0.22 + p[1] * 0.08);
    v *= exp2(p[2]);
    float sat = max(v.r, max(v.g, v.b)) - min(v.r, min(v.g, v.b));
    v = mix(vec3(dot(v, LUMA)), v, 1.0 + p[3] * (1.0 - clamp(sat, 0.0, 1.0)));`)],
  /* c: lift, gamma, gain. p: their levels. */
  wheels: [colour(`
    vec3 lift = (c[0] - 0.502) * 0.6 + p[0];
    vec3 gamma = exp(-((c[1] - 0.502) * 1.6 + p[1] * 1.6));
    vec3 gain = 1.0 + (c[2] - 0.502) * 1.2 + p[2];
    v = v * gain + lift * (1.0 - v);
    v = pow(max(v, vec3(0.0)), gamma);`)],
  /* p: output at 0, 0.25, 0.5, 0.75 and 1. */
  curves: [`float knot(int i) { return p[clamp(i, 0, 4)]; }
  float curve(float x) {
    float s = clamp(x, 0.0, 1.0) * 4.0;
    int i = int(min(floor(s), 3.0));
    float t = s - float(i);
    float a = knot(i), b = knot(i + 1);
    float ma = (b - knot(i - 1)) * 0.5, mb = (knot(i + 2) - a) * 0.5;
    if (i == 0) ma = b - a;
    if (i == 3) mb = b - a;
    float t2 = t * t, t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * a + (t3 - 2.0 * t2 + t) * ma + (-2.0 * t3 + 3.0 * t2) * b + (t3 - t2) * mb;
  }
  ${colour(`v = vec3(curve(v.r), curve(v.g), curve(v.b));`)}`],
  /* p: amount. */
  lut: [colour(`
    if (lutSize > 1.0) {
      vec3 at = clamp(v, 0.0, 1.0) * (lutSize - 1.0) / lutSize + 0.5 / lutSize;
      v = mix(v, texture(uLut, at).rgb, p[0]);
    }`)],
};

/** The shader passes of a picture effect; none for audio effects. */
export const passes = (kind: string): string[] => (BODIES[kind] ?? []).map((body) => HEADER + body);

export const hasPicture = (kind: string) => kind in BODIES || kind === "backdrop";

/** A colour look read from a `.cube` file. */
export interface Lut {
  size: number;
  data: Uint8Array;
}

export function parseCube(text: string): Lut {
  let size = 0;
  const values: number[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("LUT_3D_SIZE")) size = Number(trimmed.split(/\s+/)[1]);
    else if (/^[-\d.]/.test(trimmed)) values.push(...trimmed.split(/\s+/).map(Number));
  }
  if (!(size >= 2 && size <= 129) || values.length !== size ** 3 * 3) throw new Error("Das ist keine 3D-LUT (.cube)");
  return { size, data: Uint8Array.from(values, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)) };
}

const luts = new Map<string, Lut | Promise<void>>();

export const lut = (name: string): Lut | null => {
  const found = luts.get(name);
  return found && !(found instanceof Promise) ? found : null;
};

/** Loads a look once; `read` gets the file of the open project. */
export function loadLut(key: string, read: () => Promise<string>): Promise<void> {
  const found = luts.get(key);
  if (found) return found instanceof Promise ? found : Promise.resolve();
  const loading = read().then(
    (text) => void luts.set(key, parseCube(text)),
    (error) => {
      luts.delete(key);
      throw error;
    },
  );
  luts.set(key, loading);
  return loading;
}
