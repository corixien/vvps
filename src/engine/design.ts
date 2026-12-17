/** The look of the graphics of a project: tokens plus freely editable elements. The drawing is in `designCore.js`. */
import "./designCore.js";
import presets from "./designs.json";

export type Style = "balken" | "karte" | "kasten" | "linie" | "minimal";
export type GraphicKind =
  | "bauchbinde" | "titel" | "kapitel" | "stichpunkte" | "zahl" | "diagramm" | "markierung" | "wort-fuer-wort"
  | "hook" | "fortschritt" | "folgen" | "sticker" | "sprechblase" | "zitat" | "vergleich" | "ortsmarke"
  | "kinobalken" | "abspann" | "glitch-titel" | "vorspann";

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

export type AnimKind = "none" | "fade" | "up" | "down" | "left" | "right" | "scale" | "pop" | "wipe" | "growX" | "growY" | "slideIn" | "scroll" | "focus" | "spread" | "flicker" | "rise" | "swing";

/** One shape or text of a graphic. Colours are hex values or tokens like `@accent`. */
export interface DesignElement {
  id: string;
  type: "rect" | "ellipse" | "line" | "text" | "bullets" | "chart" | "spoken" | "ring" | "tag" | "progress" | "shade";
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
  /** What the design is for and how its motion graphics should move, for Claude. */
  notes?: { about: string; motion: string; ideas: string[] };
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
  { id: "hook", label: "Hook-Text", params: { text: "Das wusste ich nicht!" }, at: 1.2 },
  { id: "fortschritt", label: "Fortschrittsbalken", params: {}, at: 2.5 },
  { id: "folgen", label: "Folgen-Knopf", params: { text: "Folgen" }, at: 1.2 },
  { id: "sticker", label: "Sticker", params: { emoji: "🔥" }, at: 1.2 },
  { id: "sprechblase", label: "Sprechblase", params: { text: "Wirklich?" }, at: 1.2 },
  { id: "zitat", label: "Zitat", params: { zitat: "Wer aufhört, besser zu werden, hört auf, gut zu sein.", autor: "Unbekannt" }, at: 2.4 },
  { id: "vergleich", label: "Vergleich", params: { links: "Vorher", rechts: "Nachher" }, at: 1.8 },
  { id: "ortsmarke", label: "Ortsmarke", params: { ort: "Berlin", datum: "März 2026" }, at: 1.6 },
  { id: "kinobalken", label: "Kinobalken", params: {}, at: 1.5 },
  { id: "abspann", label: "Abspann", params: { text: "Regie\nAlex Beispiel\n\nSchnitt\nClaude" }, at: 2.5 },
  { id: "glitch-titel", label: "Glitch-Titel", params: { titel: "Signal", untertitel: "Ein Kurzfilm" }, at: 1.4 },
  { id: "vorspann", label: "Trailer-Karte", params: { vorspann: "Ein Film von", titel: "Der Anfang", datum: "Ab Herbst im Kino" }, at: 3 },
];

export const STYLES: { id: Style; label: string; about: string }[] = [
  { id: "balken", label: "Balken", about: "Dunkle Fläche mit Farbbalken" },
  { id: "karte", label: "Karte", about: "Abgerundete Karte mit Rand" },
  { id: "kasten", label: "Kasten", about: "Fläche in der Hauptfarbe" },
  { id: "linie", label: "Linie", about: "Nur Text mit Unterstreichung" },
  { id: "minimal", label: "Minimal", about: "Text mit kleinem Strich" },
];

/** The designs that come with the app; the same file is read by the core, see `set_design`. */
export const PRESETS: Design[] = presets as unknown as Design[];

/** The design that is in effect: the one of the project, or the first preset. */
export const effective = (d: Design | null | undefined): Design => d ?? PRESETS[0]!;

/** Same design, any texts, shapes and positions? */
export const sameDesign = (a: Design | null | undefined, b: Design) => JSON.stringify(effective(a)) === JSON.stringify(b);

/** The elements of a kind as the design shows them now (edited, or from the tokens). */
export const elementsOf = (d: Design, kind: GraphicKind): DesignElement[] => structuredClone(d.layouts?.[kind]?.length ? d.layouts[kind]! : core().generate(kind, d));
