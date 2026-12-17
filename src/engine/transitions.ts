/**
 * Original VVPS transitions. The shader interface matches gl-transitions
 * (`transition(uv)`, `getFromColor`, `getToColor`, `progress`, `ratio`), so
 * further transitions can be dropped in the same way. Names, groups and
 * lengths live in transitions.json, which the Rust core reads as well.
 */
import catalog from "./transitions.json";

export type TransitionGroup = "ruhig" | "edit" | "kino" | "form";

/** The groups in the order the menus show them. */
export const TRANSITION_GROUPS: { id: TransitionGroup; name: string }[] = [
  { id: "ruhig", name: "Ruhig" },
  { id: "edit", name: "Edit" },
  { id: "kino", name: "Kino" },
  { id: "form", name: "Formen" },
];

export interface Transition {
  id: string;
  name: string;
  group: TransitionGroup;
  /** Default length in seconds. */
  duration: number;
  /** The kind of sound that suits it (a library category), if any. */
  sound?: string;
  glsl: string;
}

/**
 * Real motion blur: averages `shot(uv, t)` over the shutter interval.
 * `speedPx` is how far a pixel travels between two samples; it selects a mip
 * level so that fast moves smear instead of showing ghost copies.
 */
const motionBlur = (samples: number, shutter: number, speedPx: string) => `
vec4 transition(vec2 uv) {
  float step_t = ${shutter.toFixed(4)} / float(${samples});
  float travel = ${speedPx};
  blurLod = max(0.0, log2(max(travel, 1.0)) - 1.5);
  float jitter = hash(gl_FragCoord.xy);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${samples}; i++) {
    float t = progress + (float(i) + jitter - float(${samples}) * 0.5) * step_t;
    acc += shot(uv, clamp(t, 0.0, 1.0)).rgb;
  }
  return vec4(acc / float(${samples}), 1.0);
}
`;

/** Pixels moved per sample, from the change of a position function of t. */
const travel = (position: string, samples: number, shutter: number, scale: string) =>
  `abs(${position}(min(progress + ${(shutter / samples).toFixed(5)}, 1.0)) - ${position}(progress)) * ${scale}`;

const SHADERS: Record<string, string> = {
  "weiche-blende": `
vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress);
  vec3 a = toLinear(getFromColor(uv).rgb);
  vec3 b = toLinear(getToColor(uv).rgb);
  return vec4(toSrgb(mix(a, b, t)), 1.0);
}`,
  "abtauchen": `
vec4 transition(vec2 uv) {
  float t = progress * 2.0;
  vec3 c = t < 1.0
    ? getFromColor(uv).rgb * (1.0 - smoothstep(0.0, 1.0, t))
    : getToColor(uv).rgb * smoothstep(0.0, 1.0, t - 1.0);
  return vec4(c, 1.0);
}`,
  "weicher-wisch": `
vec4 transition(vec2 uv) {
  float t = easeInOutCubic(progress);
  vec2 dir = normalize(vec2(1.0, 0.22));
  float d = dot(uv, dir) / (dir.x + dir.y);
  float edge = 0.14;
  float m = smoothstep(d - edge, d + edge, mix(-edge, 1.0 + edge, t));
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  "unschaerfe-blende": `
vec4 transition(vec2 uv) {
  float radius = sin(progress * PI) * 0.035;
  float m = smoothstep(0.3, 0.7, progress);
  blurLod = max(0.0, log2(radius * resolution.x / 6.0));
  vec3 acc = vec3(0.0);
  float a0 = hash(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < 24; i++) {
    float r = sqrt((float(i) + 0.5) / 24.0) * radius;
    float a = a0 + float(i) * 2.39996323;
    vec2 p = uv + vec2(cos(a), sin(a) * ratio) * r;
    acc += mix(getFromColor(p).rgb, getToColor(p).rgb, m);
  }
  return vec4(acc / 24.0, 1.0);
}`,
  "schieben": `
float move(float t) { return easeInOutQuart(t); }
vec4 shot(vec2 uv, float t) {
  vec2 p = uv + vec2(move(t), 0.0);
  return p.x < 1.0 ? getFromColor(p) : getToColor(p - vec2(1.0, 0.0));
}
${motionBlur(20, 0.035, travel("move", 20, 0.035, "resolution.x"))}`,
  "sanfter-zoom": `
vec4 transition(vec2 uv) {
  float e = easeInOutCubic(progress);
  vec2 a = (uv - 0.5) / (1.0 + 0.16 * e) + 0.5;
  vec2 b = (uv - 0.5) / (1.0 + 0.16 * (1.0 - e)) + 0.5;
  return mix(getFromColor(a), getToColor(b), smoothstep(0.15, 0.85, progress));
}`,
  "reissschwenk": `
float move(float t) { return easeInOutQuint(t) * 2.0; }
vec4 shot(vec2 uv, float t) {
  float x = move(t);
  return x < 1.0 ? getFromColor(uv + vec2(x, 0.0)) : getToColor(uv + vec2(x - 2.0, 0.0));
}
${motionBlur(32, 0.075, travel("move", 32, 0.075, "resolution.x"))}`,
  "zoom-punch": `
float zoomAt(float t) {
  if (t < 0.5) return 1.0 + pow(t * 2.0, 3.0) * 1.8;
  return mix(0.45, 1.0, easeOutBack(t * 2.0 - 1.0));
}
vec4 shot(vec2 uv, float t) {
  float s = zoomAt(t);
  float aberration = sin(t * PI) * 0.014;
  vec2 c = uv - 0.5;
  vec2 pr = c / (s * (1.0 + aberration)) + 0.5;
  vec2 pg = c / s + 0.5;
  vec2 pb = c / (s * (1.0 - aberration)) + 0.5;
  if (t < 0.5) return vec4(getFromColor(pr).r, getFromColor(pg).g, getFromColor(pb).b, 1.0);
  return vec4(getToColor(pr).r, getToColor(pg).g, getToColor(pb).b, 1.0);
}
${motionBlur(28, 0.07, travel("zoomAt", 28, 0.07, "length((uv - 0.5) * resolution)"))}`,
  "dreh-zoom": `
float angleAt(float t) {
  if (t < 0.5) return pow(t * 2.0, 3.0) * PI * 0.5;
  return -pow(1.0 - (t * 2.0 - 1.0), 3.0) * PI * 0.5;
}
vec4 shot(vec2 uv, float t) {
  float a = angleAt(t);
  float s = 1.0 + abs(a) / (PI * 0.5) * 0.9;
  vec2 p = (uv - 0.5) * vec2(ratio, 1.0);
  p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p / s;
  vec2 q = p / vec2(ratio, 1.0) + 0.5;
  return t < 0.5 ? getFromColor(q) : getToColor(q);
}
${motionBlur(28, 0.07, travel("angleAt", 28, 0.07, "length((uv - 0.5) * resolution)"))}`,
  "glitch": `
vec4 transition(vec2 uv) {
  float amount = sin(progress * PI);
  float tick = floor(progress * 14.0);
  float rows = floor(mix(7.0, 26.0, hash(vec2(tick, 3.0))));
  float row = floor(uv.y * rows);
  float jump = step(0.55, hash(vec2(row, tick + 7.0)));
  vec2 p = uv + vec2((hash(vec2(row, tick)) - 0.5) * 0.3 * amount * jump, 0.0);
  float useTo = step(hash(vec2(row * 1.7, tick + 0.5)), smoothstep(0.25, 0.75, progress));
  if (progress <= 0.02) useTo = 0.0;
  if (progress >= 0.98) useTo = 1.0;
  float split = 0.018 * amount * (0.4 + hash(vec2(tick, 11.0)));
  vec3 a = vec3(getFromColor(p + vec2(split, 0.0)).r, getFromColor(p).g, getFromColor(p - vec2(split, 0.0)).b);
  vec3 b = vec3(getToColor(p + vec2(split, 0.0)).r, getToColor(p).g, getToColor(p - vec2(split, 0.0)).b);
  vec3 c = mix(a, b, useTo);
  c *= 1.0 - 0.18 * amount * step(0.5, fract(gl_FragCoord.y / 4.0));
  float invert = step(0.93, hash(vec2(row * 3.1, tick + 19.0))) * step(0.35, amount);
  c = mix(c, 1.0 - c.gbr, invert);
  return vec4(c, 1.0);
}`,
  "shake-cut": `
float power(float t) {
  float k = t < 0.5 ? t * 2.0 : (1.0 - t) * 2.0;
  return k * k;
}
vec4 shot(vec2 uv, float t) {
  float amp = power(t);
  vec2 offset = vec2(sin(t * 97.0) + 0.6 * sin(t * 41.0), cos(t * 83.0) + 0.6 * sin(t * 57.0)) * 0.018 * amp;
  float a = sin(t * 61.0) * 0.045 * amp;
  vec2 p = (uv - 0.5) * vec2(ratio, 1.0);
  p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p / (1.0 + 0.16 * amp);
  vec2 q = p / vec2(ratio, 1.0) + 0.5 + offset;
  return t < 0.5 ? getFromColor(q) : getToColor(q);
}
vec4 transition(vec2 uv) {
  float jitter = hash(gl_FragCoord.xy);
  blurLod = power(progress) * 1.5;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float t = progress + (float(i) + jitter - 7.0) * 0.0016;
    acc += shot(uv, clamp(t, 0.0, 1.0)).rgb;
  }
  float flash = 1.0 - smoothstep(0.0, 0.11, abs(progress - 0.5));
  return vec4(acc / 14.0 * (1.0 + flash * 0.7) + flash * 0.12, 1.0);
}`,
  "blitz": `
vec4 transition(vec2 uv) {
  float k = 1.0 - abs(progress * 2.0 - 1.0);
  float burn = pow(k, 2.4);
  vec2 p = (uv - 0.5) / (1.0 + 0.12 * burn) + 0.5;
  bool second = progress >= 0.5;
  blurLod = 0.0;
  vec3 base = second ? getToColor(p).rgb : getFromColor(p).rgb;
  vec3 glow = vec3(0.0);
  blurLod = 4.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.39996323;
    vec2 q = p + vec2(cos(a), sin(a) * ratio) * sqrt(float(i) / 12.0) * 0.06;
    vec3 s = second ? getToColor(q).rgb : getFromColor(q).rgb;
    glow += s * s;
  }
  glow /= 12.0;
  vec3 warm = vec3(1.0, 0.95, 0.86);
  vec3 c = base * (1.0 + burn * 0.7) + glow * burn * 0.9 + warm * pow(burn, 3.0) * 0.8;
  return vec4(min(c, 1.0), 1.0);
}`,

  "dip-weiss": `
vec4 transition(vec2 uv) {
  float t = progress * 2.0;
  vec3 white = vec3(1.0);
  vec3 c = t < 1.0
    ? mix(getFromColor(uv).rgb, white, smoothstep(0.0, 1.0, t))
    : mix(white, getToColor(uv).rgb, smoothstep(0.0, 1.0, t - 1.0));
  return vec4(c, 1.0);
}`,
  "film-blende": `
vec4 transition(vec2 uv) {
  float e = easeInOutCubic(progress);
  float glow = sin(progress * PI);
  vec2 a = (uv - 0.5) / (1.0 + 0.05 * e) + 0.5;
  vec2 b = (uv - 0.5) / (1.0 + 0.05 * (1.0 - e)) + 0.5;
  vec3 c = mix(toLinear(getFromColor(a).rgb), toLinear(getToColor(b).rgb), smoothstep(0.0, 1.0, progress));
  c *= 1.0 + 0.35 * glow * vec3(1.0, 0.85, 0.65);
  return vec4(toSrgb(min(c, vec3(1.0))), 1.0);
}`,
  "fliessen": `
vec4 transition(vec2 uv) {
  float amount = sin(progress * PI);
  vec2 w = vec2(sin(uv.y * 14.0 + progress * 9.0), cos(uv.x * 11.0 + progress * 7.0)) * 0.018 * amount;
  return mix(getFromColor(uv + w), getToColor(uv - w), smoothstep(0.25, 0.75, progress));
}`,
  "aufloesen": `
float tnNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float tnFbm(vec2 p) {
  return (0.5 * tnNoise(p) + 0.25 * tnNoise(p * 2.0) + 0.125 * tnNoise(p * 4.0) + 0.0625 * tnNoise(p * 8.0)) / 0.9375;
}
vec4 transition(vec2 uv) {
  float n = tnFbm(uv * vec2(ratio, 1.0) * 4.0);
  float edge = 0.12;
  float r = mix(-edge, 1.0 + edge, easeInOutCubic(progress));
  float m = 1.0 - smoothstep(r - edge, r + edge, n);
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  "hoch-schieben": `
float move(float t) { return easeInOutQuart(t); }
vec4 shot(vec2 uv, float t) {
  vec2 p = uv + vec2(0.0, move(t));
  return p.y < 1.0 ? getFromColor(p) : getToColor(p - vec2(0.0, 1.0));
}
${motionBlur(20, 0.035, travel("move", 20, 0.035, "resolution.y"))}`,
  "rgb-schub": `
vec4 pick(vec2 p) { return p.x < 1.0 ? getFromColor(p) : getToColor(p - vec2(1.0, 0.0)); }
vec4 transition(vec2 uv) {
  float m = easeInOutQuart(progress);
  float s = 0.03 * sin(progress * PI);
  blurLod = sin(progress * PI) * 1.5;
  return vec4(pick(uv + vec2(m - s, 0.0)).r, pick(uv + vec2(m, 0.0)).g, pick(uv + vec2(m + s, 0.0)).b, 1.0);
}`,
  "strudel": `
vec4 transition(vec2 uv) {
  float amount = sin(progress * PI);
  vec2 p = (uv - 0.5) * vec2(ratio, 1.0);
  float a = amount * 3.2 * (1.0 - smoothstep(0.0, 0.9, length(p)));
  p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
  vec2 q = p / vec2(ratio, 1.0) + 0.5;
  return mix(getFromColor(q), getToColor(q), smoothstep(0.3, 0.7, progress));
}`,
  "verpixeln": `
vec4 transition(vec2 uv) {
  float amount = sin(progress * PI);
  float cells = mix(2400.0, 14.0, pow(amount, 0.5));
  vec2 g = vec2(cells, cells / ratio);
  vec2 p = (floor(uv * g) + 0.5) / g;
  return mix(getFromColor(p), getToColor(p), step(0.5, progress));
}`,
  "durchflug": `
vec4 transition(vec2 uv) {
  float e = easeInOutCubic(progress);
  float strength = sin(progress * PI) * 0.35;
  float jitter = hash(gl_FragCoord.xy);
  blurLod = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    float t = (float(i) + jitter) / 24.0;
    vec2 p = (uv - 0.5) * (1.0 - strength * t) + 0.5;
    vec3 a = getFromColor((p - 0.5) / (1.0 + 1.6 * e) + 0.5).rgb;
    vec3 b = getToColor((p - 0.5) / (0.55 + 0.45 * e) + 0.5).rgb;
    acc += mix(a, b, smoothstep(0.35, 0.65, progress));
  }
  return vec4(acc / 24.0, 1.0);
}`,
  "bildroehre": `
vec4 transition(vec2 uv) {
  bool first = progress < 0.5;
  float k = first ? progress * 2.0 : 2.0 - progress * 2.0;
  float h = 1.0 - easeInOutCubic(min(k / 0.7, 1.0));
  float w = 1.0 - smoothstep(0.7, 1.0, k);
  vec2 c = uv - 0.5;
  vec2 p = vec2(c.x / max(w, 0.004), c.y / max(h, 0.004)) + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec3 col = first ? getFromColor(p).rgb : getToColor(p).rgb;
  col *= 1.0 + (1.0 - h) * 1.6;
  return vec4(min(col, vec3(1.0)), 1.0);
}`,
  "hoch-schwenk": `
float move(float t) { return easeInOutQuint(t) * 2.0; }
vec4 shot(vec2 uv, float t) {
  float y = move(t);
  return y < 1.0 ? getFromColor(uv + vec2(0.0, y)) : getToColor(uv + vec2(0.0, y - 2.0));
}
${motionBlur(32, 0.075, travel("move", 32, 0.075, "resolution.y"))}`,
  "stroboskop": `
vec4 transition(vec2 uv) {
  float tick = floor(progress * 10.0);
  float useTo = progress < 0.3 ? 0.0 : (progress > 0.7 ? 1.0 : step(0.5, hash(vec2(tick, 5.0))));
  float amount = sin(progress * PI);
  float on = step(0.5, fract(progress * 8.0));
  vec3 c = mix(getFromColor(uv).rgb, getToColor(uv).rgb, useTo);
  c = mix(c, vec3(1.0), on * amount * 0.85);
  return vec4(c, 1.0);
}`,
  "lichtleck": `
vec4 transition(vec2 uv) {
  float d = uv.x + uv.y * 0.35 - mix(-0.4, 1.6, progress);
  float band = exp(-d * d * 6.0);
  float global = sin(progress * PI);
  vec3 base = mix(getFromColor(uv).rgb, getToColor(uv).rgb, smoothstep(0.42, 0.58, progress));
  vec3 leak = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.85, 0.55), band) * (band * 0.9 + global * 0.35);
  return vec4(1.0 - (1.0 - base) * (1.0 - leak), 1.0);
}`,
  "filmbrand": `
float tnNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec4 transition(vec2 uv) {
  float g = sin(progress * PI);
  float n = 0.6 * tnNoise(uv * 3.0 + vec2(0.0, progress * 2.0)) + 0.4 * tnNoise(uv * 8.0 - progress * 3.0);
  float f = pow(g, 1.6) * (0.5 + n) * 1.6;
  vec3 base = mix(getFromColor(uv).rgb, getToColor(uv).rgb, smoothstep(0.45, 0.55, progress));
  vec3 burn = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.95, 0.8), clamp(f - 0.6, 0.0, 1.0));
  vec3 c = base * (1.0 - 0.3 * g) + burn * f;
  c += (hash(gl_FragCoord.xy + progress * 100.0) - 0.5) * 0.12 * g;
  return vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
  "kino-schwarz": `
vec4 transition(vec2 uv) {
  float t = progress * 2.0;
  bool first = t < 1.0;
  float k = first ? t : t - 1.0;
  float dark = first ? smoothstep(0.0, 1.0, k) : 1.0 - smoothstep(0.0, 1.0, k);
  float scale = 1.0 + 0.06 * (first ? k : 1.0 - k);
  vec2 p = (uv - 0.5) / scale + 0.5;
  vec3 c = first ? getFromColor(p).rgb : getToColor(p).rgb;
  return vec4(c * (1.0 - dark), 1.0);
}`,
  "rauch": `
float tnNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float tnFbm(vec2 p) {
  return (0.5 * tnNoise(p) + 0.25 * tnNoise(p * 2.0) + 0.125 * tnNoise(p * 4.0) + 0.0625 * tnNoise(p * 8.0)) / 0.9375;
}
vec4 transition(vec2 uv) {
  float n = tnFbm(uv * vec2(ratio, 1.0) * 2.5 + vec2(0.0, progress * 0.6));
  float edge = 0.22;
  float r = mix(-edge, 1.0 + edge, progress);
  float m = 1.0 - smoothstep(r - edge, r + edge, n);
  float band = smoothstep(r - edge * 1.5, r, n) * (1.0 - smoothstep(r, r + edge * 1.5, n));
  vec3 c = mix(getFromColor(uv).rgb, getToColor(uv).rgb, m);
  c *= 1.0 - 0.55 * band;
  return vec4(c, 1.0);
}`,
  "leuchtkante": `
vec4 transition(vec2 uv) {
  float d = uv.x + uv.y * 0.5;
  float pos = mix(-0.1, 1.6, easeInOutCubic(progress));
  float edge = exp(-(d - pos) * (d - pos) * 900.0);
  float live = min(1.0, progress * 8.0) * min(1.0, (1.0 - progress) * 8.0);
  vec3 c = mix(getFromColor(uv).rgb, getToColor(uv).rgb, step(d, pos));
  c += vec3(0.5, 0.8, 1.0) * edge * 1.2 * live;
  return vec4(min(c, vec3(1.0)), 1.0);
}`,
  "vorhang": `
vec4 transition(vec2 uv) {
  float edge = 0.06;
  float r = mix(-edge, 1.0 + edge, easeInOutCubic(progress));
  float m = 1.0 - smoothstep(r - edge, r + edge, abs(uv.x - 0.5) * 2.0);
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  "kreis-oeffnen": `
vec4 transition(vec2 uv) {
  float edge = 0.05;
  float far = length(vec2(ratio, 1.0) * 0.5);
  float r = mix(-edge, far + edge, easeInOutCubic(progress));
  float m = 1.0 - smoothstep(r - edge, r + edge, length((uv - 0.5) * vec2(ratio, 1.0)));
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  "streifen": `
vec4 transition(vec2 uv) {
  float e = easeInOutCubic(progress);
  float i = floor(uv.y * 8.0);
  float dir = mod(i, 2.0) * 2.0 - 1.0;
  float k = clamp(e * 1.6 - hash(vec2(i, 1.0)) * 0.6, 0.0, 1.0);
  vec2 p = vec2(uv.x - dir * k, uv.y);
  bool gone = p.x < 0.0 || p.x > 1.0;
  return gone ? getToColor(uv) : getFromColor(p);
}`,
  "kacheln": `
vec4 transition(vec2 uv) {
  vec2 grid = vec2(12.0, 12.0 / ratio);
  vec2 cell = floor(uv * grid);
  float local = clamp((progress - hash(cell) * 0.5) / 0.5, 0.0, 1.0);
  float e = easeInOutCubic(local);
  float w = abs(cos(e * PI));
  vec2 c = fract(uv * grid) - 0.5;
  if (abs(c.x) > 0.5 * max(w, 0.001)) return vec4(0.03, 0.03, 0.04, 1.0);
  return e < 0.5 ? getFromColor(uv) : getToColor(uv);
}`,
};

export const TRANSITIONS: Transition[] = catalog.map((entry) => ({
  ...entry,
  group: entry.group as TransitionGroup,
  glsl: SHADERS[entry.id]!,
}));

export const byId = (id: string): Transition => {
  const found = TRANSITIONS.find((t) => t.id === id);
  if (!found) throw new Error(`Unbekannter Übergang: ${id}`);
  return found;
};
