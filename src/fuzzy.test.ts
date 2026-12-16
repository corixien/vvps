import { describe, expect, it } from "vitest";
import { fold, score } from "./fuzzy";

const fields = (label: string, keys = "", alias = ""): [string, number][] => [[label, 1], [keys, 1], [alias, 0.8]];

describe("fuzzy search", () => {
  it("ignores case, umlauts and ß", () => {
    expect(fold("Größe Ärger")).toBe("grosse arger");
    expect(score("GROSSE", fields("Größe ändern"))).toBeGreaterThan(0);
  });
  it("finds the beginning of words and parts of them", () => {
    expect(score("tei", fields("An der Abspielposition teilen"))).toBeGreaterThan(0);
    expect(score("spielpos", fields("An der Abspielposition teilen"))).toBeGreaterThan(0);
  });
  it("forgives a typo and skipped letters", () => {
    expect(score("tielen", fields("An der Abspielposition teilen"))).toBeGreaterThan(0);
    expect(score("abspos", fields("An der Abspielposition teilen"))).toBeGreaterThan(0);
  });
  it("needs every word", () => {
    expect(score("teilen zoom", fields("An der Abspielposition teilen"))).toBe(0);
    expect(score("strg z", fields("Rückgängig", "Strg+Z"))).toBeGreaterThan(0);
  });
  it("finds an action through its alias", () => {
    expect(score("schneiden", fields("An der Abspielposition teilen", "S", "schneiden trennen cut"))).toBeGreaterThan(0);
  });
  it("ranks whole words above scattered letters", () => {
    expect(score("zoom", fields("Zoom ein"))).toBeGreaterThan(score("zoom", fields("Ganze Timeline zeigen", "", "zeitleiste ziehen")));
  });
  it("does not match unrelated text", () => {
    expect(score("export", fields("Rückgängig", "Strg+Z"))).toBe(0);
  });
});
