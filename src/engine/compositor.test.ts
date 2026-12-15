import { describe, expect, it } from "vitest";
import type { Clip, Media, Project } from "../types";
import { fitSize } from "./compositor";
import { layersAt, soundsAt, timecode } from "./timeline";
import { byId, TRANSITIONS } from "./transitions";

const media: Media = {
  id: "v",
  name: "v.mp4",
  path: "v.mp4",
  kind: "video",
  duration: 10,
  width: 1920,
  height: 1080,
  hasAudio: true,
  preview: "p.mp4",
  full: "v.mp4",
  error: null,
  revision: 0,
  peaks: null,
  strip: null,
};

const clip = (id: string, start: number, extra: Partial<Clip> = {}): Clip => ({
  id,
  media: "v",
  start,
  duration: 30,
  offset: 0,
  speed: 1,
  volume: 1,
  opacity: 1,
  scale: 1,
  x: 0,
  y: 0,
  rotation: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  cropLeft: 0,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  pan: 0,
  blend: "normal",
  fit: "cover",
  fadeIn: 0,
  fadeOut: 0,
  transition: null,
  params: {},
  keys: {},
  effects: [],
  ...extra,
});

const project = (v1: Clip[], v2: Clip[] = []): Project => ({
  name: "t",
  width: 1920,
  height: 1080,
  fps: 30,
  markers: [],
  captions: [],
  captionStyle: { look: "box", size: 54, y: 0.86, accent: "#5b8fce", visible: true },
  markIn: null,
  markOut: null,
  media: [media],
  tracks: [
    { id: "V2", kind: "video", name: "", muted: false, hidden: false, locked: false, volume: 1, clips: v2 },
    { id: "V1", kind: "video", name: "", muted: false, hidden: false, locked: false, volume: 1, clips: v1 },
  ],
});

describe("fitSize", () => {
  it("covers or contains a wide source in a tall frame", () => {
    expect(fitSize("cover", 1920, 1080, 1080, 1920)[1]).toBe(1920);
    expect(fitSize("contain", 1920, 1080, 1080, 1920)).toEqual([1080, 607.5]);
  });
});

describe("layersAt", () => {
  it("stacks the lower track first", () => {
    const layers = layersAt(project([clip("a", 0)], [clip("b", 0)]), 5);
    expect(layers.map((l) => l.kind === "clip" && l.view.clip.id)).toEqual(["a", "b"]);
  });

  it("centres a transition on the cut and keeps both sources running", () => {
    const p = project([clip("a", 0), clip("b", 30, { offset: 2, transition: { id: "blitz", duration: 10 } })]);
    const [layer] = layersAt(p, 27);
    expect(layer).toMatchObject({ kind: "transition", id: "blitz", progress: 0.2 });
    if (layer?.kind !== "transition") return;
    expect(layer.from?.time).toBeCloseTo(0.9);
    expect(layer.to?.time).toBeCloseTo(1.9);
    expect(layersAt(p, 35)[0]?.kind).toBe("clip");
  });

  it("moves the transition before or after the cut with the offset", () => {
    const after = project([clip("a", 0), clip("b", 30, { transition: { id: "blitz", duration: 10, offset: 1 } })]);
    expect(layersAt(after, 29)[0]?.kind).toBe("clip");
    expect(layersAt(after, 30)[0]).toMatchObject({ kind: "transition", progress: 0 });
    const before = project([clip("a", 0), clip("b", 30, { transition: { id: "blitz", duration: 10, offset: -1 } })]);
    expect(layersAt(before, 20)[0]).toMatchObject({ kind: "transition", progress: 0 });
    expect(layersAt(before, 30)[0]?.kind).toBe("clip");
  });

  it("takes the transition of the first clip when the second has none, and fades out at a loose end", () => {
    const joined = project([clip("a", 0, { transitionOut: { id: "blitz", duration: 10 } }), clip("b", 30)]);
    expect(layersAt(joined, 27)[0]).toMatchObject({ kind: "transition", id: "blitz" });
    const loose = project([clip("a", 0, { transitionOut: { id: "blitz", duration: 10 } })]);
    const [layer] = layersAt(loose, 25);
    expect(layer).toMatchObject({ kind: "transition", progress: 0.5 });
    if (layer?.kind === "transition") expect(layer.to).toBeNull();
  });

  it("starts from black after a gap", () => {
    const p = project([clip("a", 60, { transition: { id: "blitz", duration: 10 } })]);
    expect(layersAt(p, 59)).toEqual([]);
    expect(layersAt(p, 60)[0]).toMatchObject({ kind: "transition", from: null, progress: 0 });
  });

  it("applies fades to picture and sound", () => {
    const p = project([clip("a", 0, { fadeIn: 10, volume: 0.8 })]);
    const [layer] = layersAt(p, 5);
    expect(layer?.kind === "clip" && layer.view.look.alpha).toBe(0.5);
    expect(soundsAt(p, 5)[0]?.volume).toBeCloseTo(0.4);
  });
});

describe("graphics", () => {
  it("run on their own clock for the whole clip", () => {
    const p = project([], [clip("t", 30, { media: "g", duration: 90, params: { titel: "x" } })]);
    p.media.push({ ...media, id: "g", kind: "graphic", duration: 0, hasAudio: false });
    const [layer] = layersAt(p, 75);
    expect(layer?.kind === "clip" && [layer.view.time, layer.view.duration]).toEqual([1.5, 3]);
  });
});

describe("transitions", () => {
  it("have unique ids and a shader each", () => {
    expect(new Set(TRANSITIONS.map((t) => t.id)).size).toBe(TRANSITIONS.length);
    for (const t of TRANSITIONS) expect(t.glsl).toContain("vec4 transition(vec2 uv)");
  });

  it("rejects unknown ids", () => {
    expect(() => byId("gibt-es-nicht")).toThrow();
  });
});

it("formats timecodes", () => {
  expect(timecode(30 * 83 + 7, 30)).toBe("00:01:23:07");
});
