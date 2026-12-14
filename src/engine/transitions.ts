/**
 * Original VVPS transitions. The shader interface matches gl-transitions
 * (`transition(uv)`, `getFromColor`, `getToColor`, `progress`, `ratio`), so
 * further transitions can be dropped in the same way.
 */
export type TransitionGroup = "ruhig" | "edit";

export interface Transition {
  id: string;
  name: string;
  group: TransitionGroup;
  /** Default length in seconds. */
  duration: number;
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

export const TRANSITIONS: Transition[] = [
  {
    id: "weiche-blende",
    name: "Weiche Blende",
    group: "ruhig",
    duration: 0.8,
    glsl: `
vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress);
  vec3 a = toLinear(getFromColor(uv).rgb);
  vec3 b = toLinear(getToColor(uv).rgb);
  return vec4(toSrgb(mix(a, b, t)), 1.0);
}`,
  },
  {
    id: "abtauchen",
    name: "Abtauchen (Schwarz)",
    group: "ruhig",
    duration: 1.1,
    glsl: `
vec4 transition(vec2 uv) {
  float t = progress * 2.0;
  vec3 c = t < 1.0
    ? getFromColor(uv).rgb * (1.0 - smoothstep(0.0, 1.0, t))
    : getToColor(uv).rgb * smoothstep(0.0, 1.0, t - 1.0);
  return vec4(c, 1.0);
}`,
  },
  {
    id: "weicher-wisch",
    name: "Weicher Wisch",
    group: "ruhig",
    duration: 0.9,
    glsl: `
vec4 transition(vec2 uv) {
  float t = easeInOutCubic(progress);
  vec2 dir = normalize(vec2(1.0, 0.22));
  float d = dot(uv, dir) / (dir.x + dir.y);
  float edge = 0.14;
  float m = smoothstep(d - edge, d + edge, mix(-edge, 1.0 + edge, t));
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  },
  {
    id: "unschaerfe-blende",
    name: "Unschärfe-Blende",
    group: "ruhig",
    duration: 0.9,
    glsl: `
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
  },
  {
    id: "schieben",
    name: "Schieben",
    group: "ruhig",
    duration: 0.8,
    glsl: `
float move(float t) { return easeInOutQuart(t); }
vec4 shot(vec2 uv, float t) {
  vec2 p = uv + vec2(move(t), 0.0);
  return p.x < 1.0 ? getFromColor(p) : getToColor(p - vec2(1.0, 0.0));
}
${motionBlur(20, 0.035, travel("move", 20, 0.035, "resolution.x"))}`,
  },
  {
    id: "sanfter-zoom",
    name: "Sanfter Zoom",
    group: "ruhig",
    duration: 1.0,
    glsl: `
vec4 transition(vec2 uv) {
  float e = easeInOutCubic(progress);
  vec2 a = (uv - 0.5) / (1.0 + 0.16 * e) + 0.5;
  vec2 b = (uv - 0.5) / (1.0 + 0.16 * (1.0 - e)) + 0.5;
  return mix(getFromColor(a), getToColor(b), smoothstep(0.15, 0.85, progress));
}`,
  },
  {
    id: "reissschwenk",
    name: "Reißschwenk",
    group: "edit",
    duration: 0.55,
    glsl: `
float move(float t) { return easeInOutQuint(t) * 2.0; }
vec4 shot(vec2 uv, float t) {
  float x = move(t);
  return x < 1.0 ? getFromColor(uv + vec2(x, 0.0)) : getToColor(uv + vec2(x - 2.0, 0.0));
}
${motionBlur(32, 0.075, travel("move", 32, 0.075, "resolution.x"))}`,
  },
  {
    id: "zoom-punch",
    name: "Zoom-Punch",
    group: "edit",
    duration: 0.6,
    glsl: `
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
  },
  {
    id: "dreh-zoom",
    name: "Dreh-Zoom",
    group: "edit",
    duration: 0.65,
    glsl: `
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
  },
  {
    id: "glitch",
    name: "Glitch",
    group: "edit",
    duration: 0.55,
    glsl: `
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
  },
  {
    id: "shake-cut",
    name: "Shake-Cut",
    group: "edit",
    duration: 0.55,
    glsl: `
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
  },
  {
    id: "blitz",
    name: "Blitz",
    group: "edit",
    duration: 0.6,
    glsl: `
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
  },
];

export const byId = (id: string): Transition => {
  const found = TRANSITIONS.find((t) => t.id === id);
  if (!found) throw new Error(`Unbekannter Übergang: ${id}`);
  return found;
};
