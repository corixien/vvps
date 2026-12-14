/** WebGL2 compositor: stacks video tracks and blends cuts with transition shaders. */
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
  alpha: number;
}

export interface Source {
  picture: Picture;
  look: Look;
}

export type DrawLayer =
  | { kind: "clip"; source: Source }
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
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 p = (vUv - 0.5) * outSize - offset;
  p = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * p;
  vec2 q = p / drawSize + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) { outColor = vec4(0.0); return; }
  vec4 t = texture(uImage, vec2(q.x, 1.0 - q.y));
  vec3 c = t.rgb / max(t.a, 0.0001);
  c = (c - 0.5) * grade.y + 0.5 + grade.x;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, grade.z);
  float a = t.a * alpha;
  outColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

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
  private layers: { texture: WebGLTexture; buffer: WebGLFramebuffer }[] = [];
  private layerSize = "";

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

  private clipProgram() {
    return this.program("clip", () => CLIP, ["uImage", "outSize", "drawSize", "offset", "angle", "alpha", "grade"]);
  }

  private transitionProgram(id: string) {
    return this.program(
      id,
      () => HEADER + byId(id).glsl + FOOTER,
      ["uFrom", "uTo", "progress", "ratio", "resolution"],
    );
  }

  private drawSource({ picture, look }: Source) {
    const gl = this.gl;
    const { program, uniform } = this.clipProgram();
    const { width, height } = this.canvas;
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.image);
    const [w, h] = fitSize(look.fit, picture.width, picture.height, width, height);
    gl.uniform1i(uniform.uImage, 0);
    gl.uniform2f(uniform.outSize, width, height);
    gl.uniform2f(uniform.drawSize, w * look.scale, h * look.scale);
    gl.uniform2f(uniform.offset, look.x * width, -look.y * height);
    gl.uniform1f(uniform.angle, (look.rotation * Math.PI) / 180);
    gl.uniform1f(uniform.alpha, look.alpha);
    gl.uniform3f(uniform.grade, look.brightness, look.contrast, look.saturation);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Two frame sized buffers for the two sides of a transition. */
  private buffers() {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const size = `${width}x${height}`;
    if (size !== this.layerSize) {
      for (const layer of this.layers) {
        gl.deleteTexture(layer.texture);
        gl.deleteFramebuffer(layer.buffer);
      }
      this.layers = [0, 1].map(() => {
        const texture = this.createTexture(gl.LINEAR_MIPMAP_LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        const buffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        return { texture, buffer };
      });
      this.layerSize = size;
    }
    return this.layers;
  }

  private drawTransition(layer: Extract<DrawLayer, { kind: "transition" }>) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const buffers = this.buffers();
    gl.disable(gl.BLEND);
    [layer.from, layer.to].forEach((source, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffers[i]!.buffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (source) this.drawSource(source);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.BLEND);
    const { program, uniform } = this.transitionProgram(layer.id);
    gl.useProgram(program);
    buffers.forEach((buffer, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, buffer.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
    gl.uniform1i(uniform.uFrom, 1);
    gl.uniform1i(uniform.uTo, 2);
    gl.uniform1f(uniform.progress, Math.min(1, Math.max(0, layer.progress)));
    gl.uniform1f(uniform.ratio, width / height);
    gl.uniform2f(uniform.resolution, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Unbind, or the next pass would read the texture it writes to.
    buffers.forEach((_, i) => {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    });
  }

  /** Draws the layers bottom to top over black. */
  render(layers: DrawLayer[]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const layer of layers) {
      if (layer.kind === "clip") this.drawSource(layer.source);
      else this.drawTransition(layer);
    }
  }
}
