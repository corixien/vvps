import { describe, expect, it } from "vitest";
import { coverScale } from "./compositor";
import { byId, TRANSITIONS } from "./transitions";

describe("coverScale", () => {
  it("keeps a matching aspect ratio untouched", () => {
    expect(coverScale(1920, 1080, 960, 540)).toEqual([1, 1]);
  });

  it("crops the sides of a wide source in a tall frame", () => {
    const [x, y] = coverScale(1920, 1080, 1080, 1920);
    expect(x).toBeCloseTo(0.3164, 3);
    expect(y).toBe(1);
  });

  it("crops top and bottom of a tall source in a wide frame", () => {
    const [x, y] = coverScale(1080, 1920, 1920, 1080);
    expect(x).toBe(1);
    expect(y).toBeCloseTo(0.3164, 3);
  });
});

describe("transitions", () => {
  it("have unique ids and a shader entry point", () => {
    expect(new Set(TRANSITIONS.map((t) => t.id)).size).toBe(TRANSITIONS.length);
    for (const t of TRANSITIONS) expect(t.glsl).toContain("vec4 transition(vec2 uv)");
  });

  it("offers calm and edit transitions", () => {
    expect(TRANSITIONS.filter((t) => t.group === "ruhig").length).toBeGreaterThanOrEqual(5);
    expect(TRANSITIONS.filter((t) => t.group === "edit").length).toBeGreaterThanOrEqual(5);
  });

  it("rejects unknown ids", () => {
    expect(() => byId("gibt-es-nicht")).toThrow();
  });
});
