/** The look of the graphics of a project: tokens plus freely editable elements. The drawing is in `designCore.js`. */
import "./designCore.js";
import { SYSTEM_FONT } from "./fonts";

export type Style = "balken" | "karte" | "kasten" | "linie" | "minimal";
export type GraphicKind = "bauchbinde" | "titel" | "kapitel" | "stichpunkte" | "zahl" | "diagramm" | "markierung" | "wort-fuer-wort";

export interface Colors {
  bg: string;
  panel: string;
  text: string;
  muted: string;
  accent: string;
  accent2: string;
  /** Text on a panel (card) and on a block of the accent colour. */
  onPanel: string;
  onAccent: string;
}

export type AnimKind = "none" | "fade" | "up" | "down" | "left" | "right" | "scale" | "pop" | "wipe" | "growX" | "growY" | "slideIn";

/** One shape or text of a graphic. Colours are hex values or tokens like `@accent`. */
export interface DesignElement {
  id: string;
  type: "rect" | "ellipse" | "line" | "text" | "bullets" | "chart" | "spoken" | "ring" | "tag";
  name?: string;
  /** Position inside the frame, or inside the parent element: anchor as a fraction, then an offset in pixels. */
  parent?: string;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  /** Which point of the element sits at the anchor (0 to 1). */
  px: number;
  py: number;
  w: number;
  h: number;
  /** Width and height as a fraction of the frame; they win over `w` and `h`. */
  wr?: number;
  hr?: number;
  maxWr?: number;
  fitW?: { to: string[]; pad: number };
  fitH?: { to: string[]; pad: number };
  showIf?: string;
  alpha: number;
  anim?: { kind: AnimKind; delay?: number; dur?: number; dist?: number };
  leave?: boolean;
  leaveKind?: string;
  leaveDur?: number;
  portrait?: Partial<DesignElement>;
  [key: string]: unknown;
}

export interface Design {
  id: string;
  name: string;
  style: Style;
  colors: Colors;
  fonts: { heading: string; body: string };
  /** Corner radius on a picture whose short side is 1080. */
  radius: number;
  /** Weight of the headings. */
  weight: number;
  /** Headings in capital letters. */
  upper: boolean;
  motion: { style: "weich" | "schnell" | "federnd" | "linear"; speed: number };
  /** Elements the user changed, by kind of graphic; the others follow the tokens. */
  layouts?: Partial<Record<GraphicKind, DesignElement[]>>;
}

interface Core {
  DEFAULT: Design;
  tokens(design: Partial<Design> | null | undefined): Design;
  generate(kind: GraphicKind, design: Partial<Design> | null | undefined): DesignElement[];
  layoutFor(kind: GraphicKind, design: Partial<Design> | null | undefined): DesignElement[];
  layout(
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
    elements: DesignElement[],
    params: Record<string, unknown>,
    info: DrawInfo,
    design: Partial<Design> | null | undefined,
    duration?: number,
  ): Map<string, Placed>;
  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, t: number, params: Record<string, unknown>, info: DrawInfo, kind: GraphicKind, design: Partial<Design> | null | undefined): void;
  colorOf(design: Design, color: string): string;
}

export interface DrawInfo {
  width: number;
  height: number;
  duration: number;
  portrait: boolean;
}

export interface Placed {
  el: DesignElement;
  hidden: boolean;
  rect: { x: number; y: number; w: number; h: number };
}

export const core = () => (globalThis as unknown as { DesignCore: Core }).DesignCore;

/** What the sample picture of each kind shows in the editor. */
export const KINDS: { id: GraphicKind; label: string; params: Record<string, string | number>; at: number }[] = [
  { id: "bauchbinde", label: "Bauchbinde", params: { name: "Alex Beispiel", zusatz: "Klasse 11" }, at: 2 },
  { id: "titel", label: "Titel", params: { titel: "Mein Video", untertitel: "Kurz erklärt" }, at: 2.2 },
  { id: "kapitel", label: "Kapitel", params: { nummer: "1", titel: "So fängt alles an" }, at: 2 },
  { id: "stichpunkte", label: "Stichpunkte", params: { ueberschrift: "Darum geht's", punkte: "Erster Punkt|Zweiter Punkt|Dritter Punkt" }, at: 3.6 },
  { id: "zahl", label: "Große Zahl", params: { zahl: 87, einheit: " %", text: "finden kurze Videos besser" }, at: 2.4 },
  { id: "diagramm", label: "Diagramm", params: { titel: "Unser Ergebnis", werte: "2024:12|2025:19|2026:31", einheit: "" }, at: 3 },
  { id: "markierung", label: "Markierung", params: { text: "Schau hier", x: 0.5, y: 0.5, radius: 170 }, at: 2 },
  { id: "wort-fuer-wort", label: "Wort für Wort", params: { text: "Das musst du unbedingt gesehen haben", groesse: 112, hoehe: 0.68 }, at: 1.6 },
];

export const STYLES: { id: Style; label: string; about: string }[] = [
  { id: "balken", label: "Balken", about: "Dunkle Fläche mit Farbbalken" },
  { id: "karte", label: "Karte", about: "Abgerundete Karte mit Rand" },
  { id: "kasten", label: "Kasten", about: "Fläche in der Hauptfarbe" },
  { id: "linie", label: "Linie", about: "Nur Text mit Unterstreichung" },
  { id: "minimal", label: "Minimal", about: "Text mit kleinem Strich" },
];

const colors = (c: Partial<Colors> & Pick<Colors, "bg" | "accent">): Colors => ({
  panel: c.bg,
  text: "#f3f6f9",
  muted: "#c3cfdd",
  accent2: "#ffd166",
  onPanel: "#f3f6f9",
  onAccent: c.bg,
  ...c,
});

const design = (d: Omit<Design, "layouts" | "upper"> & { upper?: boolean }): Design => ({ upper: false, ...d });

/** The ten designs that come with the app. */
export const PRESETS: Design[] = [
  design({
    id: "klar", name: "Klar", style: "balken",
    colors: colors({ bg: "#0f1620", panel: "#17202c", accent: "#5b8fce", muted: "#aac3e1" }),
    fonts: { heading: SYSTEM_FONT, body: SYSTEM_FONT }, radius: 20, weight: 700, motion: { style: "schnell", speed: 1 },
  }),
  design({
    id: "zeitung", name: "Zeitung", style: "linie",
    colors: colors({ bg: "#14110f", accent: "#d1344a", accent2: "#f2c14e", text: "#faf6ee", muted: "#d8cfbd" }),
    fonts: { heading: "Playfair Display", body: "Inter" }, radius: 2, weight: 800, motion: { style: "weich", speed: 0.9 },
  }),
  design({
    id: "neon", name: "Neon Nacht", style: "karte",
    colors: colors({ bg: "#0b0720", panel: "#170f3a", accent: "#00e5ff", accent2: "#ff3df2", muted: "#b9a8ff", onAccent: "#0b0720" }),
    fonts: { heading: "Space Grotesk", body: "Space Grotesk" }, radius: 14, weight: 700, motion: { style: "federnd", speed: 1.1 },
  }),
  design({
    id: "mango", name: "Mango", style: "kasten",
    colors: colors({ bg: "#1b1405", accent: "#ffb100", accent2: "#ff5d73", onAccent: "#1b1405", text: "#fff8e6" }),
    fonts: { heading: "Montserrat", body: "Montserrat" }, radius: 0, weight: 800, motion: { style: "schnell", speed: 1.15 },
  }),
  design({
    id: "terminal", name: "Terminal", style: "karte",
    colors: colors({ bg: "#06140b", panel: "#0b2415", accent: "#39ff88", accent2: "#ffd84a", text: "#c9ffd8", muted: "#6fcf97", onPanel: "#c9ffd8", onAccent: "#06140b" }),
    fonts: { heading: "JetBrains Mono", body: "JetBrains Mono" }, radius: 4, weight: 700, motion: { style: "linear", speed: 1.2 },
  }),
  design({
    id: "kino", name: "Kino", style: "linie", upper: true,
    colors: colors({ bg: "#000000", accent: "#d4af37", accent2: "#f2f2f2", text: "#f2f2f2", muted: "#bdbdbd" }),
    fonts: { heading: "Bebas Neue", body: "Oswald" }, radius: 0, weight: 400, motion: { style: "weich", speed: 0.75 },
  }),
  design({
    id: "sport", name: "Sport", style: "kasten", upper: true,
    colors: colors({ bg: "#101114", accent: "#e63946", accent2: "#ffd60a", text: "#ffffff", onAccent: "#ffffff", muted: "#d6d8de" }),
    fonts: { heading: "Oswald", body: "Oswald" }, radius: 0, weight: 700, motion: { style: "schnell", speed: 1.4 },
  }),
  design({
    id: "magazin", name: "Magazin", style: "karte",
    colors: colors({ bg: "#1f1a17", panel: "#f6f1ea", accent: "#b5542f", accent2: "#2f6f73", text: "#fbf7f0", muted: "#e3d9ca", onPanel: "#2a211c", onAccent: "#ffffff" }),
    fonts: { heading: "DM Serif Display", body: "Montserrat" }, radius: 10, weight: 400, motion: { style: "weich", speed: 1 },
  }),
  design({
    id: "handschrift", name: "Handschrift", style: "minimal",
    colors: colors({ bg: "#20150f", accent: "#ffd166", accent2: "#ff8fab", text: "#fffaf0", muted: "#f3dcb7", onAccent: "#20150f" }),
    fonts: { heading: "Caveat", body: "Lora" }, radius: 30, weight: 700, motion: { style: "federnd", speed: 1 },
  }),
  design({
    id: "pastell", name: "Pastell", style: "karte",
    colors: colors({ bg: "#2a2d43", panel: "#fdf6ff", accent: "#9b7bff", accent2: "#5fdcb5", text: "#ffffff", muted: "#e5defa", onPanel: "#2a2d43", onAccent: "#ffffff" }),
    fonts: { heading: "Montserrat", body: "Lora" }, radius: 40, weight: 700, motion: { style: "federnd", speed: 0.95 },
  }),
];

/** The design that is in effect: the one of the project, or the first preset. */
export const effective = (d: Design | null | undefined): Design => d ?? PRESETS[0]!;

/** Same design, any texts, shapes and positions? */
export const sameDesign = (a: Design | null | undefined, b: Design) => JSON.stringify(effective(a)) === JSON.stringify(b);

/** The elements of a kind as the design shows them now (edited, or from the tokens). */
export const elementsOf = (d: Design, kind: GraphicKind): DesignElement[] => structuredClone(d.layouts?.[kind]?.length ? d.layouts[kind]! : core().generate(kind, d));
