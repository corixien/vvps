/** WebGL2 compositor: stacks video tracks with their effects and blends cuts with transition shaders. */
import type { Blend } from "../types";
import { lut, passes, type Fx } from "./effects";
import { byId } from "./transitions";

export interface Picture {
  image: TexImageSource;
  width: number;
  height: number;
}

/** How a clip sits in the frame. */
export interface Look {
  fit: "cover" | "contain";
  scale: number;
  x: number;
  y: number;
  rotation: number;
  brightness: number;
  contrast: number;
  saturation: number;
  /** Cut off left, top, right, bottom. */
  crop: [number, number, number, number];
  alpha: number;
}

export interface Source {
  picture: Picture;
  look: Look;
  effects?: Fx[];
  blend?: Blend;
}

export type DrawLayer =
  | { kind: "clip"; source: Source }
  | { kind: "adjust"; look: Look; effects: Fx[]; blend: Blend }
  | { kind: "transition"; id: string; progress: number; from: Source | null; to: Source | null };

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Places one source in the frame; output is premultiplied. */
const CLIP = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 outSize;
uniform vec2 drawSize;
uniform vec2 offset;
uniform float angle;
uniform float alpha;
uniform vec3 grade;
uniform vec4 crop;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 p = (vUv - 0.5) * outSize - offset;
  p = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * p;
  vec2 q = p / drawSize + 0.5;
  if (q.x < crop.x || q.x > 1.0 - crop.z || q.y < crop.w || q.y > 1.0 - crop.y) { outColor = vec4(0.0); return; }
  vec4 t = texture(uImage, vec2(q.x, 1.0 - q.y));
  vec3 c = t.rgb / max(t.a, 0.0001);
  c = (c - 0.5) * grade.y + 0.5 + grade.x;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, grade.z);
  float a = t.a * alpha;
  outColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

/** Lays a finished layer onto what is below, with a blend mode or dimmed. */
const BLEND = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uUnder;
uniform int mode;
uniform float dim;
in vec2 vUv;
out vec4 outColor;
vec3 blend(vec3 u, vec3 s) {
  if (mode == 1) return u * s;
  if (mode == 2) return u + s - u * s;
  if (mode == 3) return min(u + s, vec3(1.0));
  if (mode == 4) return mix(2.0 * u * s, 1.0 - 2.0 * (1.0 - u) * (1.0 - s), step(0.5, u));
  if (mode == 5) return min(u, s);
  if (mode == 6) return max(u, s);
  if (mode == 7) return abs(u - s);
  if (mode == 8) return (1.0 - 2.0 * s) * u * u + 2.0 * s * u;
  return s;
}
void main() {
  vec4 top = texture(uTex, vUv);
  top.rgb *= 1.0 - dim;
  if (mode == 0) { outColor = top; return; }
  vec4 under = texture(uUnder, vUv);
  vec3 s = top.rgb / max(top.a, 0.0001);
  vec3 u = under.rgb / max(under.a, 0.0001);
  vec3 c = (1.0 - top.a) * under.rgb + top.a * ((1.0 - under.a) * s + under.a * blend(u, s));
  outColor = vec4(c, top.a + under.a * (1.0 - top.a));
}`;

/** Brightness, contrast and saturation of what an adjustment layer covers, and how strongly. */
const GRADE = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec3 grade;
uniform float alpha;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 t = textureLod(uTex, vUv, 0.0);
  vec3 c = t.rgb / max(t.a, 0.0001);
  c = (c - 0.5) * grade.y + 0.5 + grade.x;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, grade.z);
  float a = t.a * alpha;
  outColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

const BLENDS: Blend[] = ["normal", "multiply", "screen", "add", "overlay", "darken", "lighten", "difference", "softlight"];

const HEADER = `#version 300 es
precision highp float;
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float progress;
uniform float ratio;
uniform vec2 resolution;
in vec2 vUv;
out vec4 outColor;
const float PI = 3.14159265359;
float blurLod = 0.0;

vec2 mirrored(vec2 uv) { return 1.0 - abs(mod(uv, 2.0) - 1.0); }
vec4 getFromColor(vec2 uv) { return textureLod(uFrom, mirrored(uv), blurLod); }
vec4 getToColor(vec2 uv) { return textureLod(uTo, mirrored(uv), blurLod); }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(c, vec3(1.0 / 2.2)); }
float easeInOutCubic(float t) { return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0; }
float easeInOutQuart(float t) { return t < 0.5 ? 8.0 * t * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 4.0) / 2.0; }
float easeInOutQuint(float t) { return t < 0.5 ? 16.0 * t * t * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 5.0) / 2.0; }
float easeOutBack(float t) { return 1.0 + 2.7 * pow(t - 1.0, 3.0) + 1.7 * pow(t - 1.0, 2.0); }
`;

const FOOTER = `
void main() {
  vec4 c = transition(vUv);
  float a = mix(textureLod(uFrom, vUv, 0.0).a, textureLod(uTo, vUv, 0.0).a, smoothstep(0.0, 1.0, progress));
  outColor = vec4(c.rgb, a);
}`;

interface Program {
  program: WebGLProgram;
  uniform: Record<string, WebGLUniformLocation | null>;
}

interface Buffer {
  texture: WebGLTexture;
  buffer: WebGLFramebuffer;
}

/** Size in output pixels of a source that covers or fits into the frame. */
export function fitSize(
  fit: Look["fit"],
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
): [number, number] {
  const pick = fit === "cover" ? Math.max : Math.min;
  const factor = pick(outW / srcW, outH / srcH);
  return [srcW * factor, srcH * factor];
}

export class Compositor {
  private gl: WebGL2RenderingContext;
  private programs = new Map<string, Program>();
  private source: WebGLTexture;
  private lutTextures = new Map<string, WebGLTexture>();
  private buffers = new Map<string, Buffer>();
  private bufferSize = "";

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL2 ist nicht verfügbar");
    this.gl = gl;
    this.source = this.createTexture(gl.LINEAR);
  }

  private createTexture(minFilter: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return texture;
  }

  private shader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "Shader-Fehler");
    }
    return shader;
  }

  private program(key: string, fragment: () => string, names: string[]): Program {
    const cached = this.programs.get(key);
    if (cached) return cached;
    const gl = this.gl;
    const program = gl.createProgram();
    gl.attachShader(program, this.shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, this.shader(gl.FRAGMENT_SHADER, fragment()));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`${key}: ${gl.getProgramInfoLog(program)}`);
    }
    const uniform = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)]));
    const entry = { program, uniform };
    this.programs.set(key, entry);
    return entry;
  }

  /** A frame sized texture to render into, made again when the size changes. */
  private target(name: string): Buffer {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const size = `${width}x${height}`;
    if (size !== this.bufferSize) {
      for (const layer of this.buffers.values()) {
        gl.deleteTexture(layer.texture);
        gl.deleteFramebuffer(layer.buffer);
      }
      this.buffers.clear();
      this.bufferSize = size;
    }
    let found = this.buffers.get(name);
    if (!found) {
      const texture = this.createTexture(gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      found = { texture, buffer };
      this.buffers.set(name, found);
    }
    return found;
  }

  private clear(target: WebGLFramebuffer | null, alpha: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.clearColor(0, 0, 0, alpha);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private upload(picture: Picture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.image);
  }

  /** Draws the uploaded picture into the bound target. */
  private place(picture: Picture, look: Look) {
    const gl = this.gl;
    const { program, uniform } = this.program("clip", () => CLIP, [
      "uImage", "outSize", "drawSize", "offset", "angle", "alpha", "grade", "crop",
    ]);
    const { width, height } = this.canvas;
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    const [w, h] = fitSize(look.fit, picture.width, picture.height, width, height);
    gl.uniform1i(uniform.uImage!, 0);
    gl.uniform2f(uniform.outSize!, width, height);
    gl.uniform2f(uniform.drawSize!, w * look.scale, h * look.scale);
    gl.uniform2f(uniform.offset!, look.x * width, -look.y * height);
    gl.uniform1f(uniform.angle!, (look.rotation * Math.PI) / 180);
    gl.uniform1f(uniform.alpha!, look.alpha);
    gl.uniform3f(uniform.grade!, look.brightness, look.contrast, look.saturation);
    gl.uniform4f(uniform.crop!, ...look.crop);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Centre and half size of the visible part of the clip, in pixels with y down. */
  private rectOf(picture: Picture, look: Look): [number, number, number, number] {
    const { width, height } = this.canvas;
    const [w, h] = fitSize(look.fit, picture.width, picture.height, width, height);
    const [dw, dh] = [w * look.scale, h * look.scale];
    const [l, t, r, b] = look.crop;
    const angle = (look.rotation * Math.PI) / 180;
    // Cropping moves the middle of what remains.
    const [mx, my] = [((l - r) / 2) * dw, ((t - b) / 2) * dh];
    const cx = width / 2 + look.x * width + mx * Math.cos(angle) - my * Math.sin(angle);
    const cy = height / 2 + look.y * height + mx * Math.sin(angle) + my * Math.cos(angle);
    return [cx, cy, Math.max(0.5, (dw * (1 - l - r)) / 2), Math.max(0.5, (dh * (1 - t - b)) / 2)];
  }

  private lutTexture(name: string): [WebGLTexture, number] | null {
    const gl = this.gl;
    const data = lut(name);
    if (!data) return null;
    let texture = this.lutTextures.get(name);
    if (!texture) {
      texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_3D, texture);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, data.size, data.size, data.size, 0, gl.RGB, gl.UNSIGNED_BYTE, data.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      this.lutTextures.set(name, texture);
    }
    return [texture, data.size];
  }

  /** Runs the effects over the layer in `from` and returns where the result is. */
  private apply(effects: Fx[], from: Buffer, spare: Buffer, rect: [number, number, number, number], angle: number, time: number): Buffer {
    const gl = this.gl;
    const { width, height } = this.canvas;
    gl.disable(gl.BLEND);
    for (const fx of effects) {
      passes(fx.kind).forEach((shader, i) => {
        const { program, uniform } = this.program(`fx:${fx.kind}:${i}`, () => shader, [
          "uTex", "res", "unit", "time", "p", "c", "rect", "rectAngle", "uLut", "lutSize",
        ]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindFramebuffer(gl.FRAMEBUFFER, spare.buffer);
        gl.useProgram(program);
        gl.uniform1i(uniform.uTex!, 0);
        gl.uniform2f(uniform.res!, width, height);
        gl.uniform1f(uniform.unit!, Math.min(width, height) / 1080);
        gl.uniform1f(uniform.time!, time);
        if (fx.p.length) gl.uniform1fv(uniform.p!, fx.p.slice(0, 8));
        if (fx.c.length) gl.uniform3fv(uniform.c!, fx.c.slice(0, 3).flat());
        gl.uniform4f(uniform.rect!, ...rect);
        gl.uniform1f(uniform.rectAngle!, angle);
        const look = fx.file ? this.lutTexture(fx.file) : null;
        gl.uniform1i(uniform.uLut!, 3);
        gl.uniform1f(uniform.lutSize!, look ? look[1] : 0);
        if (look) {
          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_3D, look[0]);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, null);
        [from, spare] = [spare, from];
      });
    }
    gl.enable(gl.BLEND);
    return from;
  }

  private composite(layer: Buffer, onto: WebGLFramebuffer | null, blend: Blend, dim = 0) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const mode = BLENDS.indexOf(blend);
    const { program, uniform } = this.program("blend", () => BLEND, ["uTex", "uUnder", "mode", "dim"]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
    gl.useProgram(program);
    if (mode > 0) {
      // Blend modes need to read what is below.
      const under = this.target("under");
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, under.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.disable(gl.BLEND);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(uniform.uTex!, 0);
    gl.uniform1i(uniform.uUnder!, 1);
    gl.uniform1i(uniform.mode!, mode);
    gl.uniform1f(uniform.dim!, dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Draws one clip with its effects onto `onto`. */
  private drawSource({ picture, look, effects = [], blend = "normal" }: Source, onto: WebGLFramebuffer | null, time: number) {
    const gl = this.gl;
    this.upload(picture);
    if (!effects.length && blend === "normal") {
      gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
      this.place(picture, look);
      return;
    }
    const layer = this.target("layer");
    const spare = this.target("spare");
    const whole: [number, number, number, number] = [this.canvas.width / 2, this.canvas.height / 2, this.canvas.width / 2, this.canvas.height / 2];
    const backdrop = effects.find((e) => e.kind === "backdrop");
    if (backdrop) {
      // The same picture, filling the frame and blurred, behind the clip.
      this.clear(layer.buffer, 0);
      this.place(picture, { ...look, fit: "cover", scale: 1, x: 0, y: 0, rotation: 0, crop: [0, 0, 0, 0] });
      const soft = this.apply([{ kind: "blur", p: [backdrop.p[0]!], c: [], file: "" }], layer, spare, whole, 0, time);
      this.composite(soft, onto, "normal", backdrop.p[1]);
      this.upload(picture);
    }
    this.clear(layer.buffer, 0);
    this.place(picture, look);
    const done = this.apply(effects, layer, spare, this.rectOf(picture, look), (look.rotation * Math.PI) / 180, time);
    this.composite(done, onto, blend);
  }

  /** Takes what has been drawn so far, runs the layer's effects over it and lays it back. */
  private adjust({ look, effects, blend }: Extract<DrawLayer, { kind: "adjust" }>, time: number) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const layer = this.target("layer");
    const spare = this.target("spare");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const whole: [number, number, number, number] = [width / 2, height / 2, width / 2, height / 2];
    // "backdrop" belongs to a clip that does not fill the picture.
    const done = this.apply(effects.filter((fx) => fx.kind !== "backdrop"), layer, spare, whole, 0, time);
    const out = done === layer ? spare : layer;
    const { program, uniform } = this.program("grade", () => GRADE, ["uTex", "grade", "alpha"]);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.buffer);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, done.texture);
    gl.uniform1i(uniform.uTex!, 0);
    gl.uniform3f(uniform.grade!, look.brightness, look.contrast, look.saturation);
    gl.uniform1f(uniform.alpha!, look.alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.enable(gl.BLEND);
    this.composite(out, null, blend);
  }

  private drawTransition(layer: Extract<DrawLayer, { kind: "transition" }>, time: number) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const sides = [this.target("from"), this.target("to")];
    [layer.from, layer.to].forEach((source, i) => {
      this.clear(sides[i]!.buffer, 0);
      // There is nothing below inside a transition side to blend with.
      if (source) this.drawSource({ ...source, blend: "normal" }, sides[i]!.buffer, time);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const { program, uniform } = this.program(layer.id, () => HEADER + byId(layer.id).glsl + FOOTER, [
      "uFrom", "uTo", "progress", "ratio", "resolution",
    ]);
    gl.useProgram(program);
    sides.forEach((side, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, side.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
    gl.uniform1i(uniform.uFrom!, 1);
    gl.uniform1i(uniform.uTo!, 2);
    gl.uniform1f(uniform.progress!, Math.min(1, Math.max(0, layer.progress)));
    gl.uniform1f(uniform.ratio!, width / height);
    gl.uniform2f(uniform.resolution!, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Unbind, or the next pass would read the texture it writes to.
    sides.forEach((_, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    });
  }

  /** Gives the WebGL context back; browsers only allow a handful of them. */
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  /** Draws the layers bottom to top over black. `time` in seconds drives moving effects. */
  render(layers: DrawLayer[], time = 0) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.clear(null, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const layer of layers) {
      if (layer.kind === "clip") this.drawSource(layer.source, null, time);
      else if (layer.kind === "adjust") this.adjust(layer, time);
      else this.drawTransition(layer, time);
    }
  }
}
