/** WebGL2 compositor: blends two picture sources with a transition shader. */
import type { Transition } from "./transitions";

export interface Picture {
  image: TexImageSource;
  width: number;
  height: number;
}

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEADER = `#version 300 es
precision highp float;
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform vec2 uFromScale;
uniform vec2 uToScale;
uniform float progress;
uniform float ratio;
uniform vec2 resolution;
in vec2 vUv;
out vec4 outColor;
const float PI = 3.14159265359;
float blurLod = 0.0;

vec2 mirrored(vec2 uv) { return 1.0 - abs(mod(uv, 2.0) - 1.0); }
vec4 getFromColor(vec2 uv) { return textureLod(uFrom, (mirrored(uv) - 0.5) * uFromScale + 0.5, blurLod); }
vec4 getToColor(vec2 uv) { return textureLod(uTo, (mirrored(uv) - 0.5) * uToScale + 0.5, blurLod); }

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
void main() { outColor = transition(vUv); }`;

interface Program {
  program: WebGLProgram;
  uniform: Record<string, WebGLUniformLocation | null>;
}

const UNIFORMS = ["uFrom", "uTo", "uFromScale", "uToScale", "progress", "ratio", "resolution"];

/** Scale in texture space so that the source covers the frame without distortion. */
export function coverScale(srcW: number, srcH: number, outW: number, outH: number): [number, number] {
  const src = srcW / srcH;
  const out = outW / outH;
  return src > out ? [out / src, 1] : [1, src / out];
}

export class Compositor {
  private gl: WebGL2RenderingContext;
  private programs = new Map<string, Program>();
  private textures: [WebGLTexture, WebGLTexture];

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL2 ist nicht verfügbar");
    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.textures = [this.createTexture(), this.createTexture()];
  }

  /** Name of the graphics chip that actually renders. */
  gpuName(): string {
    const info = this.gl.getExtension("WEBGL_debug_renderer_info");
    return String(this.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
  }

  private createTexture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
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

  prepare(transition: Transition): Program {
    const cached = this.programs.get(transition.id);
    if (cached) return cached;
    const gl = this.gl;
    const program = gl.createProgram();
    gl.attachShader(program, this.shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, this.shader(gl.FRAGMENT_SHADER, HEADER + transition.glsl + FOOTER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`${transition.name}: ${gl.getProgramInfoLog(program)}`);
    }
    const uniform = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)]));
    const entry = { program, uniform };
    this.programs.set(transition.id, entry);
    return entry;
  }

  private upload(unit: 0 | 1, picture: Picture) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[unit]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.image);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  render(transition: Transition, from: Picture, to: Picture, progress: number) {
    const gl = this.gl;
    const { program, uniform } = this.prepare(transition);
    const { width, height } = this.canvas;
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    this.upload(0, from);
    this.upload(1, to);
    gl.uniform1i(uniform.uFrom, 0);
    gl.uniform1i(uniform.uTo, 1);
    gl.uniform2fv(uniform.uFromScale, coverScale(from.width, from.height, width, height));
    gl.uniform2fv(uniform.uToScale, coverScale(to.width, to.height, width, height));
    gl.uniform1f(uniform.progress, Math.min(1, Math.max(0, progress)));
    gl.uniform1f(uniform.ratio, width / height);
    gl.uniform2f(uniform.resolution, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Blocks until the GPU has finished, for honest timing. */
  finish() {
    const pixel = new Uint8Array(4);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, pixel);
  }
}
