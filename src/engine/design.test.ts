import { describe, expect, it } from "vitest";
import { core, KINDS, PRESETS } from "./design";

/** A drawing surface that only counts what is painted. */
function surface() {
  const calls: string[] = [];
  const target: Record<string, unknown> = { calls };
  const ctx = new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key];
      if (key === "measureText") return (s: string) => ({ width: String(s).length * 30 });
      if (key === "createRadialGradient") return () => ({ addColorStop: () => {} });
      return (...args: unknown[]) => {
        calls.push(key + ":" + args.length);
      };
    },
    set(t, key: string, value) {
      t[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe("video design", () => {
  it("draws every kind of graphic with every design, at any time", () => {
    for (const design of PRESETS) {
      for (const kind of KINDS) {
        for (const t of [0, 0.4, 1.5, kind.at, 4.9]) {
          const { ctx, calls } = surface();
          const info = { width: 1920, height: 1080, duration: 5, portrait: false };
          expect(() => core().draw(ctx, t, kind.params, info, kind.id, design), `${design.id}/${kind.id}/${t}`).not.toThrow();
          if (t === kind.at) expect(calls.length, `${design.id}/${kind.id} paints something`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("also works on a portrait picture and with edited elements", () => {
    const design = structuredClone(PRESETS[2]!);
    design.layouts = { bauchbinde: core().generate("bauchbinde", design).slice(0, 2) };
    const { ctx } = surface();
    expect(() => core().draw(ctx, 2, KINDS[0]!.params, { width: 1080, height: 1920, duration: 5, portrait: true }, "bauchbinde", design)).not.toThrow();
  });

  it("gives every design eleven distinct names and ids", () => {
    expect(PRESETS).toHaveLength(11);
    expect(new Set(PRESETS.map((d) => d.id)).size).toBe(11);
    expect(new Set(PRESETS.map((d) => d.name)).size).toBe(11);
  });

  it("keeps the layout of the graphics measurable", () => {
    const { ctx } = surface();
    const info = { width: 1920, height: 1080, duration: 5, portrait: false };
    const placed = core().layout(ctx, core().layoutFor("bauchbinde", PRESETS[0]), KINDS[0]!.params, info, PRESETS[0]);
    const panel = placed.get("panel")!;
    expect(panel.rect.w).toBeGreaterThan(100);
    expect(panel.rect.y).toBeGreaterThan(540);
  });
});
