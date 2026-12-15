import { describe, expect, it } from "vitest";
import type { Clip, Ease, Project } from "../types";
import { shownCaptions } from "./captions";
import { applyDraft, commandsFor } from "./draft";
import { EFFECTS, hasPicture, parseCube, passes, toFx } from "./effects";
import { bezier, ease, frameOfSource, sourceSpan, valueAt } from "./keyframes";

const clip: Clip = {
  id: "c1", media: "v1", start: 30, duration: 60, offset: 0, speed: 1, volume: 1, opacity: 1, scale: 1, x: 0, y: 0,
  rotation: 0, brightness: 0, contrast: 1, saturation: 1, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, pan: 0,
  blend: "normal", fit: "cover", fadeIn: 0, fadeOut: 0, transition: null, params: {}, keys: {}, effects: [],
};

const project = (clips: Clip[]): Project => ({
  name: "t", width: 1920, height: 1080, fps: 30, markers: [], markIn: null, markOut: null, media: [],
  captions: [{ id: "s1", media: "v1", start: 0.5, end: 1.5, text: "Hallo Welt" }],
  captionStyle: { look: "box", size: 54, y: 0.86, accent: "#5b8fce", visible: true },
  tracks: [{ id: "V1", kind: "video", name: "", muted: false, hidden: false, locked: false, volume: 1, clips }],
});

describe("keyframes", () => {
  it("free curves follow their handles like the Rust side", () => {
    expect(bezier([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 3);
    expect(bezier([0.42, 0, 0.58, 1], 0.25)).toBeLessThan(0.25);
    expect(bezier([0.3, 1.8, 0.7, 1], 0.5)).toBeGreaterThan(1);
    const keys = [{ t: 0, v: 0, e: "bezier" as const, b: [0, 1, 1, 1] as [number, number, number, number] }, { t: 10, v: 10, e: "linear" as const }];
    expect(valueAt(keys, 2, 0)).toBeGreaterThan(2);
  });

  it("eases from 0 to 1 and holds", () => {
    for (const kind of ["linear", "smooth", "in", "out", "back", "elastic", "bounce"] as Ease[]) {
      expect(ease(kind, 0)).toBeCloseTo(0);
      expect(ease(kind, 1)).toBeCloseTo(1);
    }
    expect(ease("hold", 0.99)).toBe(0);
  });

  it("interpolates between keys and stays flat outside", () => {
    const keys = [{ t: 10, v: 1, e: "linear" as const }, { t: 20, v: 3, e: "linear" as const }];
    expect([0, 10, 15, 20, 90].map((t) => valueAt(keys, t, 9))).toEqual([1, 1, 2, 3, 3]);
    expect(valueAt(undefined, 5, 9)).toBe(9);
  });

  it("uses up source material along a speed ramp", () => {
    const ramp = { ...clip, keys: { speed: [{ t: 0, v: 1, e: "linear" as const }, { t: 60, v: 3, e: "linear" as const }] } };
    // Two seconds at an average speed of two.
    expect(sourceSpan(ramp, 60, 30)).toBeCloseTo(4, 3);
    expect(frameOfSource(ramp, sourceSpan(ramp, 41, 30), 30)).toBe(41);
  });
});

describe("drafts", () => {
  const animated = { ...clip, keys: { scale: [{ t: 0, v: 1, e: "out" as const }] } };

  it("add a keyframe where a property is animated and set it elsewhere", () => {
    const shown = applyDraft(project([animated]), { clip: "c1", props: { scale: 2, x: 0.5 } }, 45).tracks[0]!.clips[0]!;
    expect(shown.keys.scale).toEqual([{ t: 0, v: 1, e: "out" }, { t: 15, v: 2, e: "out" }]);
    expect(shown.x).toBe(0.5);
    expect(shown.scale).toBe(1);
    expect(commandsFor(animated, { props: { scale: 2, cropLeft: 0.1 } }, 45, 30)).toEqual([
      { cmd: "set_key", clip: "c1", prop: "scale", at: 0.5, value: 2 },
      { cmd: "set_clip", clip: "c1", crop_left: 0.1 },
    ]);
  });
});

describe("captions", () => {
  it("follow the clip that carries the sound", () => {
    expect(shownCaptions(project([clip]))).toMatchObject([{ id: "s1", from: 1.5, to: 2.5 }]);
    expect(shownCaptions(project([{ ...clip, volume: 0 }]))).toEqual([]);
    expect(shownCaptions(project([{ ...clip, speed: 2 }]))).toMatchObject([{ from: 38 / 30, to: 53 / 30 }]);
  });
});

describe("effects", () => {
  it("have a shader for every picture effect", () => {
    for (const e of EFFECTS) {
      expect(hasPicture(e.kind), e.kind).toBe(e.group !== "ton");
      if (e.group !== "ton" && e.kind !== "backdrop") expect(passes(e.kind).length, e.kind).toBeGreaterThan(0);
      // The shader uniforms have room for 8 numbers and 3 colours.
      const fx = toFx(e.kind, {}, (_, v) => v);
      expect(fx.p.length).toBeLessThanOrEqual(8);
      expect(fx.c.length).toBeLessThanOrEqual(3);
    }
  });

  it("read cube files", () => {
    const text = `TITLE "x"\nLUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${(i >> 2) & 1}`).join("\n")}`;
    expect(parseCube(text)).toMatchObject({ size: 2 });
    expect(() => parseCube("nichts")).toThrow();
  });
});
