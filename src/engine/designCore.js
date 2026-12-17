// The look of titles, lower thirds and other graphics. A design is a few tokens
// (colours, fonts, shape, motion) and, for every kind of graphic, a list of
// elements (shapes and texts) that can be edited freely.
//
// Plain script without imports: it runs in the graphics worker (before the code of
// the graphic, which cannot reach the app) and, as a module with side effects, in
// the window, where the design editor draws the same pictures.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const prog = (t, start, length) => clamp((t - start) / Math.max(1e-6, length));
  const E = {
    linear: (k) => k,
    in: (k) => k * k * k,
    out: (k) => 1 - (1 - k) ** 3,
    inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
    expo: (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k)),
    back: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
  };
  const MOTION = { weich: E.out, schnell: E.expo, federnd: E.back, linear: E.linear };

  const DEFAULT = {
    id: "klar",
    name: "Klar",
    style: "balken",
    colors: { bg: "#0f1620", panel: "#17202c", text: "#f3f6f9", muted: "#aac3e1", accent: "#5b8fce", accent2: "#ffd166", onPanel: "#f3f6f9", onAccent: "#0f1620" },
    fonts: { heading: "Segoe UI Variable Display", body: "Segoe UI Variable Display" },
    radius: 20,
    weight: 700,
    upper: false,
    motion: { style: "schnell", speed: 1 },
    layouts: {},
  };

  /** A design with every token present. */
  function tokens(design) {
    const d = design || {};
    return {
      ...DEFAULT,
      ...d,
      colors: { ...DEFAULT.colors, ...(d.colors || {}) },
      fonts: { ...DEFAULT.fonts, ...(d.fonts || {}) },
      motion: { ...DEFAULT.motion, ...(d.motion || {}) },
      layouts: d.layouts || {},
    };
  }

  const colorOf = (tk, c) => (typeof c === "string" && c.startsWith("@") ? (tk.colors[c.slice(1)] ?? "#ff00ff") : c);
  const familyOf = (tk, el) => (el.font === "body" ? tk.fonts.body : el.font && el.font !== "heading" ? el.font : tk.fonts.heading);
  const fontOf = (tk, el, size, weight) => `${weight} ${size}px "${familyOf(tk, el)}", "Segoe UI Variable Display", "Segoe UI", sans-serif`;

  // ---------------------------------------------------------------- layouts

  const base = { ax: 0, ay: 0, dx: 0, dy: 0, px: 0, py: 0, w: 0, h: 0, alpha: 1 };
  let counter = 0;
  const make = (type, o) => ({ ...base, id: `${type}${++counter}`, type, ...o });
  const rect = (o) => make("rect", { fill: "@bg", radius: 0, ...o });
  const text = (o) => make("text", { text: "", font: "heading", size: 60, color: "@text", align: "left", ...o });

  /** Looks of a panel behind the texts, by shape language of the design. */
  function look(tk) {
    switch (tk.style) {
      case "karte": return { fill: "@panel", alpha: 0.96, stroke: "@accent", text: "@onPanel", sub: "@onPanel", subAlpha: 0.7, mark: "dot", shadow: false };
      case "kasten": return { fill: "@accent", alpha: 1, text: "@onAccent", sub: "@onAccent", subAlpha: 0.78, mark: "none", shadow: false };
      case "linie": return { fill: null, alpha: 1, text: "@text", sub: "@muted", subAlpha: 1, mark: "underline", shadow: true };
      case "minimal": return { fill: null, alpha: 1, text: "@text", sub: "@muted", subAlpha: 1, mark: "tick", shadow: true };
      default: return { fill: "@bg", alpha: 0.92, text: "@text", sub: "@muted", subAlpha: 1, mark: "bar", shadow: false };
    }
  }

  /** A solid plate for short texts: the accent block in most designs, the card where the design uses cards. */
  function plate(tk) {
    const L = look(tk);
    const fill = tk.style === "karte" ? "@panel" : "@accent";
    return { fill, text: fill === "@accent" ? "@onAccent" : L.text };
  }

  const GENERATORS = {
    bauchbinde(tk) {
      const L = look(tk);
      const out = [];
      const panel = rect({
        id: "panel", name: "Fläche", ax: 0, ay: 1, dx: 138, dy: -96, py: 1,
        fitW: { to: ["name", "zusatz"], pad: 76 }, fitH: { to: ["name", "zusatz"], pad: 46 },
        fill: L.fill, alpha: L.alpha, stroke: L.stroke, strokeW: 3, radius: tk.radius, anim: { kind: "wipe", delay: 0.18, dur: 0.7 },
        portrait: { dx: 98, dy: -380 },
      });
      out.push(panel);
      out.push(text({ id: "name", name: "Name", parent: "panel", text: "{name}", size: 62, weight: 700, color: L.text, dx: 38, dy: 20, w: 0, fit: true, maxWr: 0.7, shadow: L.shadow, anim: { kind: "left", delay: 0.34, dur: 0.5, dist: 50 }, portrait: { size: 76 } }));
      out.push(text({ id: "zusatz", name: "Zusatz", parent: "name", text: "{zusatz}", font: "body", size: 38, weight: 450, color: L.sub, alpha: L.subAlpha, ay: 1, dy: 6, shadow: L.shadow, showIf: "zusatz", anim: { kind: "left", delay: 0.44, dur: 0.5, dist: 50 }, portrait: { size: 50 } }));
      if (L.mark === "bar") out.push(rect({ id: "mark", name: "Balken", parent: "panel", ax: 0, ay: 0.5, dx: -14, px: 0, py: 0.5, w: 14, fitH: { to: ["panel"], pad: 0 }, fill: "@accent", radius: 7, anim: { kind: "growY", delay: 0, dur: 0.3 } }));
      if (L.mark === "dot") out.push(make("ellipse", { id: "mark", name: "Punkt", parent: "panel", ax: 0, ay: 0, dx: -10, dy: -10, w: 24, h: 24, fill: "@accent", anim: { kind: "pop", delay: 0.3, dur: 0.4 } }));
      if (L.mark === "underline") out.push(rect({ id: "mark", name: "Linie", parent: "name", ax: 0, ay: 1, dy: 74, w: 160, h: 8, fill: "@accent", radius: tk.radius > 10 ? 4 : 0, anim: { kind: "wipe", delay: 0.3, dur: 0.6 } }));
      if (L.mark === "tick") out.push(rect({ id: "mark", name: "Strich", parent: "name", ax: 0, ay: 0, dx: -26, w: 8, h: 62, fill: "@accent", radius: 4, anim: { kind: "growY", delay: 0.2, dur: 0.4 } }));
      return out;
    },

    titel(tk) {
      const L = look(tk);
      const out = [];
      // Only the ground behind the words is darkened: the title keeps its own size and can be moved.
      out.push(make("shade", { id: "dim", name: "Schatten hinter dem Text", around: ["titel", "untertitel"], pad: 90, alpha: 0.62, anim: { kind: "fade", delay: 0, dur: 0.5 } }));
      out.push(text({ id: "titel", name: "Titel", text: "{titel}", ax: 0.5, ay: 0.5, px: 0.5, py: 1, dy: -10, wr: 0.84, size: 150, weight: 750, color: "@text", align: "center", shadow: true, reveal: "words", stagger: 0.09, lineH: 1.1, anim: { kind: "none", delay: 0.1, dur: 0.7 }, portrait: { size: 118, wr: 0.86 } }));
      if (L.mark !== "none") out.push(rect({ id: "mark", name: "Balken", ax: 0.5, ay: 0.5, px: 0.5, dy: 30, w: 180, h: 14, fill: "@accent", radius: Math.min(7, tk.radius), anim: { kind: "wipe", delay: 0.35, dur: 0.8 } }));
      out.push(text({ id: "untertitel", name: "Untertitel", text: "{untertitel}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, dy: 70, wr: 0.82, size: 58, weight: 450, color: "@muted", align: "center", fit: true, shadow: true, showIf: "untertitel", anim: { kind: "up", delay: 0.55, dur: 0.5, dist: 24 } }));
      return out;
    },

    kapitel(tk) {
      const out = [];
      out.push(rect({ id: "lead", name: "Farbfläche", wr: 1, hr: 1, fill: "@accent", anim: { kind: "slideIn", delay: 0, dur: 0.55 }, leaveKind: "slideOut" }));
      out.push(rect({ id: "panel", name: "Tafel", wr: 1, hr: 1, fill: "@bg", anim: { kind: "slideIn", delay: 0, dur: 0.7 }, leaveKind: "slideOut", leaveDur: 0.45 }));
      out.push(rect({ id: "badge", name: "Nummernfeld", parent: "panel", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dy: -120, w: 160, h: 160, fill: "@accent", radius: Math.min(80, tk.radius * 2), anim: { kind: "pop", delay: 0.3, dur: 0.5 } }));
      out.push(text({ id: "nummer", name: "Nummer", parent: "badge", text: "{nummer}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dy: 6, w: 130, size: 100, weight: 800, color: "@onAccent", align: "center", fit: true, anim: { kind: "pop", delay: 0.3, dur: 0.5 } }));
      out.push(text({ id: "titel", name: "Titel", parent: "panel", text: "{titel}", ax: 0.5, ay: 0.5, px: 0.5, dy: 30, wr: 0.82, size: 96, weight: 750, color: "@text", align: "center", lineH: 1.17, anim: { kind: "up", delay: 0.45, dur: 0.5, dist: 40 } }));
      return out;
    },

    stichpunkte(tk) {
      const L = look(tk);
      const out = [];
      out.push(rect({
        id: "panel", name: "Fläche", ax: 0, ay: 0.5, py: 0.5, dx: 110, w: 980, fitH: { to: ["titel", "punkte"], pad: 120 },
        fill: L.fill, alpha: L.alpha, stroke: L.stroke, strokeW: 3, radius: Math.min(tk.radius * 1.6, 60),
        anim: { kind: "left", delay: 0, dur: 0.7, dist: 1100 }, portrait: { dx: 60, wr: 0.89, w: 0 },
      }));
      out.push(text({ id: "titel", name: "Überschrift", parent: "panel", text: "{ueberschrift}", ax: 0, ay: 0, dx: 56, dy: 36, wr: 0.45, size: 68, weight: 750, color: L.text, fit: true, shadow: L.shadow, anim: { kind: "none" }, portrait: { wr: 0.75 } }));
      if (L.mark === "underline" || L.mark === "bar" || L.mark === "dot" || L.mark === "none")
        out.push(rect({ id: "mark", name: "Linie", parent: "titel", ay: 1, dy: 12, w: 110, h: 10, fill: L.mark === "none" ? "@onAccent" : "@accent", radius: 5, anim: { kind: "wipe", delay: 0.3, dur: 0.5 } }));
      out.push(make("bullets", { id: "punkte", name: "Punkte", parent: "panel", src: "punkte", ax: 0, ay: 0, dx: 56, dy: 168, w: 860, size: 46, weight: 500, color: L.sub === "@muted" ? "@text" : L.sub, dot: "@accent", dotR: 13, lineH: 60, gap: 30, indent: 52, font: "body", shadow: L.shadow, portrait: { w: 0, wr: 0.7 } }));
      return out;
    },

    zahl(tk) {
      const out = [];
      out.push(make("shade", { id: "dim", name: "Schatten hinter dem Text", around: ["zahl", "text"], pad: 90, alpha: 0.7, anim: { kind: "fade", delay: 0, dur: 0.4 } }));
      out.push(text({ id: "zahl", name: "Zahl", text: "{zahl}{einheit}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dy: -50, wr: 0.8, size: 360, weight: 800, color: "@accent", align: "center", fit: true, count: true, shadow: true, anim: { kind: "pop", delay: 0.15, dur: 0.6 } }));
      out.push(text({ id: "text", name: "Beschriftung", text: "{text}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, dy: 130, wr: 0.8, size: 62, weight: 550, color: "@text", align: "center", lineH: 1.29, shadow: true, anim: { kind: "up", delay: 0.7, dur: 0.5, dist: 30 } }));
      return out;
    },

    diagramm(tk) {
      const L = look(tk);
      const out = [];
      out.push(rect({
        id: "panel", name: "Fläche", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, w: 1400, h: 760, fill: L.fill ?? "@bg", alpha: L.fill ? 0.94 : 0.8, stroke: L.stroke, strokeW: 3,
        radius: Math.min(tk.radius * 1.8, 60), anim: { kind: "up", delay: 0, dur: 0.6, dist: 60 }, portrait: { wr: 0.9, w: 0 },
      }));
      const onPanel = tk.style === "kasten" ? "@onAccent" : tk.style === "karte" ? "@onPanel" : "@text";
      out.push(text({ id: "titel", name: "Titel", parent: "panel", text: "{titel}", ax: 0.5, ay: 0, px: 0.5, dy: 44, wr: 0.8, size: 64, weight: 750, color: onPanel, align: "center", fit: true, anim: { kind: "none" } }));
      out.push(make("chart", { id: "balken", name: "Balken", parent: "panel", src: "werte", unitSrc: "einheit", ax: 0, ay: 0, dx: 60, dy: 150, wr: 0, w: 1280, h: 560, barColor: "@muted", barAlpha: 0.55, topColor: "@accent", labelColor: onPanel, nameColor: onPanel, nameAlpha: 0.7, radius: Math.min(tk.radius, 28), portrait: { w: 0, wr: 0.78 } }));
      return out;
    },

    markierung() {
      return [
        make("ring", { id: "ring", name: "Kreis", color: "@accent2", width: 14 }),
        make("tag", { id: "tag", name: "Beschriftung", src: "text", fill: "@accent2", color: "@onAccent", size: 52, radius: 22 }),
      ];
    },

    "wort-fuer-wort"(tk) {
      return [make("spoken", { id: "worte", name: "Wörter", highlight: "@accent", color: "#ffffff", outline: "#0b1018", radius: Math.min(tk.radius + 4, 40) })];
    },

    // ---- Kurzvideo

    hook(tk) {
      const P = plate(tk);
      return [
        rect({ id: "panel", name: "Fläche", ax: 0.5, ay: 0.24, px: 0.5, py: 0.5, fitW: { to: ["text"], pad: 110 }, fitH: { to: ["text"], pad: 70 }, fill: P.fill, radius: Math.min(tk.radius * 1.4, 52), anim: { kind: "pop", delay: 0, dur: 0.45 }, portrait: { ay: 0.2 } }),
        text({ id: "text", name: "Text", parent: "panel", text: "{text}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, maxWr: 0.74, size: 120, weight: 800, color: P.text, align: "center", lineH: 1.1, anim: { kind: "pop", delay: 0.05, dur: 0.45 }, portrait: { size: 100, maxWr: 0.78 } }),
      ];
    },

    fortschritt() {
      return [
        make("rect", { id: "spur", name: "Spur", ax: 0, ay: 0, dx: 60, dy: 46, wr: 0.88, h: 14, fill: "@text", alpha: 0.28, radius: 7, anim: { kind: "none" }, leave: false, portrait: { dy: 150 } }),
        make("progress", { id: "balken", name: "Balken", ax: 0, ay: 0, dx: 60, dy: 46, wr: 0.88, h: 14, fill: "@accent", radius: 7, anim: { kind: "none" }, leave: false, portrait: { dy: 150 } }),
      ];
    },

    folgen() {
      return [
        rect({ id: "pille", name: "Knopf", ax: 0.5, ay: 0.84, px: 0.5, py: 0.5, fitW: { to: ["text"], pad: 150 }, h: 130, fill: "@accent", radius: 65, anim: { kind: "pop", delay: 0, dur: 0.5 }, portrait: { ay: 0.78 } }),
        text({ id: "text", name: "Text", parent: "pille", text: "{text}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, size: 64, weight: 750, color: "@onAccent", align: "center", anim: { kind: "pop", delay: 0.05, dur: 0.5 } }),
      ];
    },

    sticker() {
      return [text({ id: "emoji", name: "Emoji", text: "{emoji}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, wr: 0.5, size: 420, weight: 400, align: "center", rot: -8, wobble: 5, shadow: true, anim: { kind: "pop", delay: 0, dur: 0.55 }, portrait: { wr: 0.7, size: 460 } })];
    },

    // ---- Erklärvideo

    sprechblase(tk) {
      const fill = tk.style === "kasten" ? "@accent" : "@panel";
      const color = fill === "@accent" ? "@onAccent" : "@onPanel";
      return [
        rect({ id: "panel", name: "Blase", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dy: -160, fitW: { to: ["text"], pad: 120 }, fitH: { to: ["text"], pad: 80 }, fill, radius: 54, anim: { kind: "pop", delay: 0, dur: 0.45 } }),
        rect({ id: "spitze", name: "Spitze", parent: "panel", ax: 0.2, ay: 1, px: 0.5, py: 0.5, dy: -6, w: 60, h: 60, fill, radius: 10, rot: 45, anim: { kind: "pop", delay: 0, dur: 0.45 } }),
        text({ id: "text", name: "Text", parent: "panel", text: "{text}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, maxWr: 0.62, size: 76, weight: 650, color, align: "center", lineH: 1.2, anim: { kind: "pop", delay: 0.05, dur: 0.45 }, portrait: { maxWr: 0.74, size: 70 } }),
      ];
    },

    zitat() {
      return [
        make("shade", { id: "dim", name: "Schatten hinter dem Text", around: ["zitat", "autor"], pad: 120, alpha: 0.66, anim: { kind: "fade", delay: 0, dur: 0.5 } }),
        text({ id: "zeichen", name: "Anführungszeichen", text: "„", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dy: -300, wr: 0.2, size: 340, weight: 800, color: "@accent", align: "center", shadow: true, anim: { kind: "pop", delay: 0, dur: 0.5 }, portrait: { dy: -400 } }),
        text({ id: "zitat", name: "Zitat", text: "{zitat}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, py: 0, dy: -150, maxWr: 0.7, size: 78, weight: 600, color: "@text", align: "center", lineH: 1.25, shadow: true, anim: { kind: "up", delay: 0.25, dur: 0.6, dist: 40 }, portrait: { maxWr: 0.82, size: 70 } }),
        text({ id: "autor", name: "Urheber", parent: "zitat", text: "– {autor}", ax: 0.5, ay: 1, px: 0.5, dy: 46, size: 50, weight: 650, color: "@accent", shadow: true, showIf: "autor", anim: { kind: "up", delay: 0.6, dur: 0.5, dist: 24 } }),
      ];
    },

    vergleich(tk) {
      const out = [];
      for (const [side, x, dir] of [["links", 0.27, "left"], ["rechts", 0.73, "right"]]) {
        out.push(rect({ id: side, name: side === "links" ? "Links" : "Rechts", ax: x, ay: 0.5, px: 0.5, py: 0.5, w: 700, h: 340, fill: "@panel", alpha: 0.96, stroke: "@accent", strokeW: 4, radius: Math.min(tk.radius * 1.6, 60), anim: { kind: dir, delay: side === "links" ? 0 : 0.12, dur: 0.6, dist: 700 }, portrait: { ax: 0.5, ay: side === "links" ? 0.29 : 0.71, w: 900, h: 330, anim: { kind: dir === "left" ? "down" : "up", delay: side === "links" ? 0 : 0.12, dur: 0.6, dist: 500 } } }));
        out.push(text({ id: `${side}-text`, name: side === "links" ? "Text links" : "Text rechts", parent: side, text: `{${side}}`, ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, w: 620, size: 88, weight: 750, color: "@onPanel", align: "center", fit: true, anim: { kind: "fade", delay: 0.25, dur: 0.4 }, portrait: { w: 800 } }));
      }
      out.push(make("ellipse", { id: "vs", name: "VS", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, w: 160, h: 160, fill: "@accent", anim: { kind: "pop", delay: 0.4, dur: 0.5 } }));
      out.push(text({ id: "vs-text", name: "VS-Text", parent: "vs", text: "VS", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, size: 70, weight: 800, color: "@onAccent", align: "center", anim: { kind: "pop", delay: 0.4, dur: 0.5 } }));
      return out;
    },

    // ---- Doku

    ortsmarke(tk) {
      const P = plate(tk);
      return [
        rect({ id: "panel", name: "Fläche", ax: 0, ay: 0, dx: 80, dy: 80, fitW: { to: ["ort", "datum"], pad: 130 }, fitH: { to: ["ort", "datum"], pad: 40 }, fill: P.fill, alpha: 0.96, radius: Math.min(tk.radius, 28), anim: { kind: "wipe", delay: 0, dur: 0.6 }, portrait: { dy: 160 } }),
        make("ellipse", { id: "punkt", name: "Punkt", parent: "panel", ax: 0, ay: 0.5, px: 0.5, py: 0.5, dx: 48, w: 24, h: 24, fill: "@accent2", anim: { kind: "pop", delay: 0.3, dur: 0.4 } }),
        text({ id: "ort", name: "Ort", parent: "panel", text: "{ort}", ax: 0, ay: 0, dx: 88, dy: 20, size: 54, weight: 700, color: P.text, anim: { kind: "left", delay: 0.25, dur: 0.5, dist: 40 } }),
        text({ id: "datum", name: "Datum", parent: "ort", text: "{datum}", font: "body", ay: 1, dy: 4, size: 34, weight: 450, color: P.text, alpha: 0.7, showIf: "datum", anim: { kind: "left", delay: 0.35, dur: 0.5, dist: 40 } }),
      ];
    },

    // ---- Trailer

    kinobalken() {
      return [
        rect({ id: "oben", name: "Balken oben", ax: 0, ay: 0, wr: 1, hr: 0.128, fill: "#000000", anim: { kind: "down", delay: 0, dur: 0.9, dist: 400 } }),
        rect({ id: "unten", name: "Balken unten", ax: 0, ay: 1, py: 1, wr: 1, hr: 0.128, fill: "#000000", anim: { kind: "up", delay: 0, dur: 0.9, dist: 400 } }),
      ];
    },

    abspann() {
      return [text({ id: "text", name: "Abspann", text: "{text}", ax: 0.5, ay: 0, px: 0.5, py: 0, maxWr: 0.8, size: 58, weight: 500, color: "@text", align: "center", lineH: 1.6, shadow: true, leave: false, anim: { kind: "scroll", delay: 0, dur: 0.01 } })];
    },

    "glitch-titel"() {
      return [
        make("shade", { id: "dim", name: "Schatten hinter dem Text", around: ["titel", "untertitel"], pad: 100, alpha: 0.6, anim: { kind: "fade", delay: 0, dur: 0.3 } }),
        text({ id: "titel", name: "Titel", text: "{titel}", ax: 0.5, ay: 0.5, px: 0.5, py: 1, dy: 10, maxWr: 0.88, size: 200, weight: 850, color: "@text", align: "center", upper: true, spacing: 4, glitch: true, shadow: true, lineH: 1.05, anim: { kind: "fade", delay: 0.05, dur: 0.25 }, portrait: { size: 150 } }),
        text({ id: "untertitel", name: "Untertitel", text: "{untertitel}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, py: 0, dy: 40, wr: 0.8, size: 56, weight: 500, color: "@accent", align: "center", spacing: 12, upper: true, fit: true, showIf: "untertitel", anim: { kind: "fade", delay: 0.4, dur: 0.5 } }),
      ];
    },

    vorspann() {
      return [
        make("shade", { id: "dim", name: "Schatten hinter dem Text", around: ["vorspann", "titel", "datum"], pad: 110, alpha: 0.62, anim: { kind: "fade", delay: 0, dur: 0.8 } }),
        text({ id: "vorspann", name: "Vorspann", text: "{vorspann}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, py: 1, dy: -110, wr: 0.8, size: 44, weight: 500, color: "@muted", align: "center", spacing: 14, upper: true, fit: true, shadow: true, showIf: "vorspann", anim: { kind: "fade", delay: 0.2, dur: 0.9 } }),
        text({ id: "titel", name: "Titel", text: "{titel}", ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, maxWr: 0.9, size: 190, weight: 800, color: "@text", align: "center", upper: true, spacing: 8, shadow: true, lineH: 1.05, anim: { kind: "fade", delay: 0.6, dur: 1.2 }, portrait: { size: 140 } }),
        text({ id: "datum", name: "Datum", text: "{datum}", font: "body", ax: 0.5, ay: 0.5, px: 0.5, py: 0, dy: 120, wr: 0.8, size: 52, weight: 600, color: "@accent", align: "center", spacing: 10, upper: true, fit: true, shadow: true, showIf: "datum", anim: { kind: "fade", delay: 1.4, dur: 0.8 } }),
      ];
    },
  };

  function generate(kind, design) {
    const tk = tokens(design);
    counter = 0;
    const gen = GENERATORS[kind];
    return gen ? withMotion(kind, gen(tk), tk) : [];
  }

  /**
   * The animations a design brings of its own: `motion.anims` maps "kind.element" to changes of that
   * element (its `anim`, and anything else such as `spacing` or `reveal`).
   */
  function withMotion(kind, elements, tk) {
    const own = tk.motion && tk.motion.anims;
    if (!own) return elements;
    return elements.map((el) => {
      const change = own[`${kind}.${el.id}`];
      if (!change) return el;
      const { anim, ...rest } = change;
      return { ...el, ...rest, anim: anim ? { ...(el.anim || {}), ...anim } : el.anim };
    });
  }

  /** The elements of a kind: the edited ones of the design, or the ones its tokens give. */
  const layoutFor = (kind, design) => {
    const tk = tokens(design);
    return tk.layouts[kind] && tk.layouts[kind].length ? tk.layouts[kind] : generate(kind, design);
  };

  // ---------------------------------------------------------------- measuring

  const tpl = (s, p) => String(s ?? "").replace(/\{(\w+)\}/g, (_, key) => (p[key] === undefined || p[key] === null ? "" : String(p[key])));

  function wrapLines(ctx, s, width) {
    const lines = [];
    for (const paragraph of String(s).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (line && width > 0 && ctx.measureText(next).width > width) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    return lines;
  }

  /** A steady pseudo-random number from 0 to 1 for a whole number. */
  const noise = (n) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  const number = (value, digits) => Number(value).toFixed(digits).replace(".", ",");

  function listOf(p, key) {
    return String(p[key] ?? "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  function barsOf(p, key) {
    return listOf(p, key)
      .map((entry) => {
        const [name, value] = entry.split(":");
        return { name: (name ?? "").trim(), value: Number(String(value).replace(",", ".")) };
      })
      .filter((b) => Number.isFinite(b.value))
      .slice(0, 8);
  }

  /** What an element with its own measuring knows about itself. */
  function intrinsic(ctx, el, p, info, tk, t, duration) {
    const W = info.width;
    const H = info.height;
    const maxW = el.maxWr ? el.maxWr * W : 0;
    const width = el.wr ? el.wr * W : el.w;
    if (el.type === "text") {
      let s = tpl(el.text, p);
      if (el.upper ?? (tk.upper && el.font !== "body")) s = s.toUpperCase();
      if (!s) return { w: 0, h: 0, lines: [], size: el.size, s };
      const weight = el.weight ?? tk.weight;
      let size = el.size;
      ctx.font = fontOf(tk, el, size, weight);
      ctx.letterSpacing = `${el.spacing || 0}px`;
      const limit = width || maxW;
      let lines;
      if (el.fit && limit) {
        const measured = ctx.measureText(s.replace(/\n/g, " ")).width;
        if (measured > limit) {
          size = (size * limit) / measured;
          ctx.font = fontOf(tk, el, size, weight);
        }
        lines = s.split("\n");
      } else {
        // A single word that is wider than its place makes the text smaller instead of running out of the picture.
        const widest = Math.max(...s.split(/\s+/).filter(Boolean).map((word) => ctx.measureText(word).width), 0);
        if (limit > 0 && widest > limit) {
          size = (size * limit) / widest;
          ctx.font = fontOf(tk, el, size, weight);
          ctx.letterSpacing = `${el.spacing || 0}px`;
        }
        lines = wrapLines(ctx, s, limit);
      }
      const longest = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
      const w = width || Math.min(longest, maxW || longest);
      const h = lines.length * size * (el.lineH || 1.18);
      ctx.letterSpacing = "0px";
      return { w: width || longest, h, lines, size, s, weight, box: w, ink: longest };
    }
    if (el.type === "bullets") {
      const items = listOf(p, el.src);
      ctx.font = fontOf(tk, el, el.size, el.weight);
      const room = (width || W * 0.5) - el.indent;
      const rows = items.map((item) => wrapLines(ctx, item, room));
      const h = rows.reduce((sum, r) => sum + r.length * el.lineH + el.gap, 0) - (rows.length ? el.gap : 0);
      return { w: width || W * 0.5, h, rows, items };
    }
    if (el.type === "chart") return { w: width || Math.min(1280, W - 200), h: el.hr ? el.hr * H : el.h || 500 };
    if (el.type === "line") return { w: width, h: el.h || 8 };
    return { w: width, h: el.hr ? el.hr * H : el.h };
  }

  /**
   * Places every element: sizes first (they may depend on each other), then positions
   * (relative to the frame or to a parent). Returns `{ el, rect, ... }` by id, in list order.
   */
  function layout(ctx, elements, p, info, design, duration = info.duration) {
    const tk = tokens(design);
    const W = info.width;
    const H = info.height;
    const items = new Map();
    for (const raw of elements) {
      const el = info.portrait && raw.portrait ? { ...raw, ...raw.portrait } : raw;
      const hidden = el.showIf && !String(p[el.showIf] ?? "").trim();
      items.set(el.id, { el, hidden, size: null, rect: null });
    }
    const sizeOf = (item) => {
      if (item.size) return item.size;
      const { el } = item;
      const own = intrinsic(ctx, el, p, info, tk, 0, duration);
      let { w, h } = own;
      if (el.fitW) w = Math.max(...el.fitW.to.map((id) => (items.has(id) && !items.get(id).hidden ? (sizeOf(items.get(id)).box ?? sizeOf(items.get(id)).w) : 0)), 0) + el.fitW.pad;
      if (el.fitH) {
        const targets = el.fitH.to.filter((id) => items.has(id) && !items.get(id).hidden);
        h = targets.reduce((sum, id) => sum + sizeOf(items.get(id)).h, 0) + el.fitH.pad;
        // Several lines of text next to each other would be too tall for a panel; their gap is the padding.
        if (el.fitH.to.length === 1 && items.get(el.fitH.to[0])?.el.type === "rect") h = sizeOf(items.get(el.fitH.to[0])).h + el.fitH.pad;
      }
      item.size = { ...own, w, h, box: own.box ?? w };
      return item.size;
    };
    const place = (item) => {
      if (item.rect) return item.rect;
      const { el } = item;
      if (el.around) {
        // Around what the named texts really cover, not around their whole boxes.
        const boxes = el.around
          .map((id) => items.get(id))
          .filter((other) => other && !other.hidden && sizeOf(other).h > 0)
          .map((other) => {
            const at = place(other);
            const ink = Math.min(sizeOf(other).ink ?? at.w, at.w);
            const shift = other.el.align === "center" ? (at.w - ink) / 2 : other.el.align === "right" ? at.w - ink : 0;
            return { x: at.x + shift, y: at.y, x2: at.x + shift + ink, y2: at.y + at.h };
          });
        const pad = el.pad || 0;
        const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
        const [x2, y2] = [Math.max(...boxes.map((b) => b.x2)), Math.max(...boxes.map((b) => b.y2))];
        item.rect = boxes.length ? { x: x - pad, y: y - pad, w: x2 - x + 2 * pad, h: y2 - y + 2 * pad } : { x: 0, y: 0, w: 0, h: 0 };
        return item.rect;
      }
      const s = sizeOf(item);
      const parent = el.parent && items.get(el.parent);
      const frame = parent ? place(parent) : { x: 0, y: 0, w: W, h: H };
      const w = s.box ?? s.w;
      const h = s.h;
      item.rect = { x: frame.x + el.ax * frame.w + (el.dx || 0) - (el.px || 0) * w, y: frame.y + el.ay * frame.h + (el.dy || 0) - (el.py || 0) * h, w, h };
      return item.rect;
    };
    for (const item of items.values()) place(item);
    return items;
  }

  // ---------------------------------------------------------------- drawing

  const visibility = (el, tk, t, duration) => {
    const ease = MOTION[tk.motion.style] || E.out;
    const speed = Math.max(0.2, tk.motion.speed || 1);
    const a = el.anim || { kind: "fade", delay: 0, dur: 0.5 };
    const kind = a.kind || "fade";
    let enter = kind === "none" ? 1 : (kind === "pop" ? E.back : ease)(prog(t, (a.delay || 0) / speed, (a.dur || 0.5) / speed));
    if (kind === "slideIn") enter = E.expo(prog(t, (a.delay || 0) / speed, (a.dur || 0.6) / speed));
    const leaveLength = (el.leaveDur || 0.4) / speed;
    const leave = el.leave === false ? 0 : (kind === "slideIn" ? E.inOut : E.in)(prog(t, duration - leaveLength, leaveLength));
    return { v: enter * (1 - leave), enter, leave, kind, dist: a.dist ?? 80 };
  };

  function fillStyle(tk, el) {
    return colorOf(tk, el.fill);
  }

  /** Draws one element at the time `t`. */
  function drawElement(ctx, item, items, t, p, info, tk, duration) {
    const { el, size } = item;
    if (item.hidden) return;
    const r = item.rect;
    const W = info.width;
    const H = info.height;
    const { v, enter, leave, kind, dist } = visibility(el, tk, t, duration);
    if (v <= 0.001 && kind !== "slideIn") return;
    ctx.save();
    let alpha = (el.alpha ?? 1) * (kind === "none" ? 1 - leave : kind === "pop" || kind === "rise" || kind.startsWith("slide") ? (kind === "rise" ? 1 - leave : 1) : clamp(v * 1.6));
    // Flickering on: the light stutters until it stays.
    if (kind === "flicker" && enter < 0.999) alpha *= noise(Math.floor(t * 30)) > 0.35 ? 1 : 0.2;
    if (kind === "pop") alpha = (el.alpha ?? 1) * clamp(v * 2.2) * (1 - leave);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (el.rot || el.wobble) {
      ctx.translate(cx, cy);
      ctx.rotate((((el.rot || 0) + (el.wobble || 0) * Math.sin(t * 5)) * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }
    switch (kind) {
      case "focus": {
        // Out of focus into focus, with a little push in.
        const zoom = 1 + 0.06 * (1 - v);
        ctx.translate(cx, cy);
        ctx.scale(zoom, zoom);
        ctx.translate(-cx, -cy);
        ctx.filter = `blur(${(1 - v) * 26 * (Math.min(W, H) / 1080)}px)`;
        break;
      }
      case "rise":
        // Comes up from behind an invisible line.
        ctx.beginPath();
        ctx.rect(r.x - 60, r.y - 30, r.w + 120, r.h + 60);
        ctx.clip();
        ctx.translate(0, (1 - enter) * (r.h + 40));
        break;
      case "swing":
        ctx.translate(r.x, r.y + r.h);
        ctx.rotate((1 - v) * -0.2);
        ctx.translate(-r.x, -(r.y + r.h) + (1 - v) * 40);
        break;
      case "scroll": {
        const k = clamp(t / Math.max(0.01, duration));
        ctx.translate(0, H * (1 - k) - r.h * k);
        break;
      }
      case "up": ctx.translate(0, (1 - v) * dist); break;
      case "down": ctx.translate(0, -(1 - v) * dist); break;
      case "left": ctx.translate(-(1 - v) * dist, 0); break;
      case "right": ctx.translate((1 - v) * dist, 0); break;
      case "scale": ctx.translate(cx, cy); ctx.scale(0.7 + 0.3 * v, 0.7 + 0.3 * v); ctx.translate(-cx, -cy); break;
      case "pop": ctx.translate(cx, cy); ctx.scale(Math.max(0.001, v), Math.max(0.001, v)); ctx.translate(-cx, -cy); break;
      case "growY": ctx.translate(cx, cy); ctx.scale(1, Math.max(0.001, v)); ctx.translate(-cx, -cy); break;
      case "growX": ctx.translate(r.x, cy); ctx.scale(Math.max(0.001, v), 1); ctx.translate(-r.x, -cy); break;
      case "slideIn": ctx.translate(-W + W * enter + W * leave, 0); break;
      case "wipe": ctx.beginPath(); ctx.rect(r.x - 40, r.y - 40, (r.w + 80) * v + 0.01, r.h + 80); ctx.clip(); break;
      default: break;
    }
    ctx.globalAlpha = clamp(alpha);

    if (el.type === "shade") {
      if (r.w > 0 && r.h > 0) {
        // A soft dark patch without an edge: full in the middle, gone at the rim.
        ctx.translate(cx, cy);
        ctx.scale(r.w * 0.66, r.h * 0.72);
        const soft = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        soft.addColorStop(0, "rgba(8, 12, 20, 1)");
        soft.addColorStop(0.55, "rgba(8, 12, 20, 0.8)");
        soft.addColorStop(1, "rgba(8, 12, 20, 0)");
        ctx.fillStyle = soft;
        ctx.fillRect(-1, -1, 2, 2);
      }
    } else if (el.type === "rect" || el.type === "ellipse") {
      const color = el.fill ? fillStyle(tk, el) : null;
      ctx.beginPath();
      if (el.type === "ellipse") ctx.ellipse(cx, cy, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      else ctx.roundRect(r.x, r.y, Math.max(0, r.w), Math.max(0, r.h), Math.min(el.radius || 0, Math.abs(r.w) / 2, Math.abs(r.h) / 2));
      if (color) {
        ctx.fillStyle = color;
        ctx.fill();
      }
      if (el.stroke) {
        ctx.lineWidth = el.strokeW || 2;
        ctx.strokeStyle = colorOf(tk, el.stroke);
        ctx.stroke();
      }
    } else if (el.type === "line") {
      ctx.beginPath();
      ctx.moveTo(r.x, cy);
      ctx.lineTo(r.x + r.w, cy);
      ctx.strokeStyle = colorOf(tk, el.fill || el.color || "@accent");
      ctx.lineWidth = el.h || 8;
      ctx.lineCap = "round";
      ctx.stroke();
    } else if (el.type === "progress") {
      const k = clamp(t / Math.max(0.01, duration));
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, Math.max(0, r.w * k), Math.max(0, r.h), Math.min(el.radius || 0, r.h / 2));
      ctx.fillStyle = colorOf(tk, el.fill || "@accent");
      ctx.fill();
    } else if (el.type === "text") drawText(ctx, item, tk, t, p, v, duration);
    else if (el.type === "bullets") drawBullets(ctx, item, tk, t, duration);
    else if (el.type === "chart") drawChart(ctx, item, tk, t, p, info, duration);
    else if (el.type === "spoken") drawSpoken(ctx, el, tk, t, p, info, duration);
    else if (el.type === "ring") drawRing(ctx, el, tk, t, p, info, duration);
    else if (el.type === "tag") drawTag(ctx, el, tk, t, p, info, duration);
    ctx.restore();
  }

  function drawText(ctx, item, tk, t, p, v, duration) {
    const { el, size: s, rect: r } = item;
    if (!s || !s.lines.length) return;
    ctx.font = fontOf(tk, el, s.size, s.weight);
    // The letters start far apart and draw together.
    const spread = el.anim && el.anim.kind === "spread" ? (1 - v) * s.size * 0.45 : 0;
    ctx.letterSpacing = `${(el.spacing || 0) + spread}px`;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = colorOf(tk, el.color);
    if (el.shadow) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
      ctx.shadowBlur = 22;
    }
    const step = s.size * (el.lineH || 1.18);
    let shown = s.lines;
    let numberText = null;
    if (el.count) {
      // Numbers in the text count up to their value.
      const k = E.expo(prog(t, ((el.anim && el.anim.delay) || 0), 1.6));
      numberText = tpl(el.text, p).replace(/\d+(?:[.,]\d+)?/g, (m) => {
        const value = Number(m.replace(",", "."));
        return number(value * k, Number.isInteger(value) && !m.includes(",") ? 0 : 1);
      });
      shown = [numberText];
    }
    const box = s.box || r.w;
    shown.forEach((line, row) => {
      const y = r.y + row * step;
      const width = ctx.measureText(line).width;
      let x = r.x;
      if (el.align === "center") x = r.x + box / 2 - width / 2;
      else if (el.align === "right") x = r.x + box - width;
      if (el.reveal === "words") {
        let cursor = x;
        const space = ctx.measureText(" ").width;
        let index = 0;
        for (const wd of line.split(" ")) {
          const wdW = ctx.measureText(wd).width;
          const k = E.expo(prog(t, ((el.anim && el.anim.delay) || 0) + (row * 3 + index++) * (el.stagger || 0.09), 0.7));
          ctx.save();
          ctx.beginPath();
          ctx.rect(cursor - 30, y - 6, wdW + 60, step + 12);
          ctx.clip();
          ctx.fillText(wd, cursor, y + (1 - k) * s.size * 1.3);
          ctx.restore();
          cursor += wdW + space;
        }
      } else {
        if (el.glitch) {
          // Colour fringes that jump now and then, and a slice of the line that slips sideways.
          const tick = Math.floor(t * 14);
          const hit = noise(tick) > 0.7;
          const fringe = (hit ? 14 : 3) * (s.size / 150);
          ctx.save();
          ctx.globalAlpha *= 0.85;
          ctx.fillStyle = "#ff2d55";
          ctx.fillText(line, x - fringe, y);
          ctx.fillStyle = "#22e5ff";
          ctx.fillText(line, x + fringe, y);
          ctx.restore();
          ctx.fillStyle = colorOf(tk, el.color);
          if (hit) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(x - 60, y + noise(tick + 9) * step * 0.7, width + 120, step * 0.18);
            ctx.clip();
            ctx.fillText(line, x + (noise(tick + 4) - 0.5) * 70, y);
            ctx.restore();
          }
        }
        let written = line;
        if (el.reveal === "chars") {
          // Typed letter by letter.
          const total = s.lines.join("").length;
          const done = Math.floor(total * prog(t, (el.anim && el.anim.delay) || 0, Math.max(0.3, total * 0.045)));
          const before = s.lines.slice(0, row).join("").length;
          written = line.slice(0, Math.max(0, Math.min(line.length, done - before)));
        }
        if (el.strokeW) {
          ctx.lineWidth = el.strokeW;
          ctx.strokeStyle = colorOf(tk, el.strokeColor || "@bg");
          ctx.lineJoin = "round";
          ctx.strokeText(written, x, y);
        }
        ctx.fillText(written, x, y);
      }
    });
    ctx.letterSpacing = "0px";
  }

  function drawBullets(ctx, item, tk, t, duration) {
    const { el, size: s, rect: r } = item;
    if (!s.rows.length) return;
    ctx.font = fontOf(tk, el, el.size, el.weight);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    if (el.shadow) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
      ctx.shadowBlur = 18;
    }
    const gap = Math.min(1.6, (duration * 0.66) / Math.max(1, s.rows.length));
    const speed = Math.max(0.2, tk.motion.speed || 1);
    let y = r.y + el.lineH * 0.72;
    s.rows.forEach((lines, i) => {
      const k = E.out(prog(t, (0.55 + i * gap) / speed, 0.45 / speed));
      ctx.save();
      ctx.globalAlpha *= k;
      ctx.beginPath();
      ctx.arc(r.x + 14, y - el.size * 0.3, (el.dotR || 12) * E.back(k), 0, Math.PI * 2);
      ctx.fillStyle = colorOf(tk, el.dot || "@accent");
      ctx.fill();
      ctx.fillStyle = colorOf(tk, el.color);
      lines.forEach((line, row) => ctx.fillText(line, r.x + el.indent + (1 - k) * 40, y + row * el.lineH));
      ctx.restore();
      y += lines.length * el.lineH + el.gap;
    });
  }

  function drawChart(ctx, item, tk, t, p, info, duration) {
    const { el, rect: r } = item;
    const bars = barsOf(p, el.src);
    if (!bars.length) return;
    const unit = el.unitSrc ? String(p[el.unitSrc] ?? "") : "";
    const most = Math.max(...bars.map((b) => Math.abs(b.value)), 1);
    const highest = bars.findIndex((b) => Math.abs(b.value) === most);
    const slot = r.w / bars.length;
    const bar = Math.min(180, slot * 0.62);
    const base = r.y + r.h - 70;
    const room = r.h - 150;
    const speed = Math.max(0.2, tk.motion.speed || 1);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    bars.forEach((b, i) => {
      const k = E.out(prog(t, (0.35 + i * 0.14) / speed, 0.9 / speed));
      const x = r.x + slot * i + (slot - bar) / 2;
      const tall = (Math.abs(b.value) / most) * room * k;
      ctx.save();
      ctx.globalAlpha *= i === highest ? 1 : el.barAlpha ?? 1;
      ctx.beginPath();
      ctx.roundRect(x, base - tall, bar, Math.max(0, tall), Math.min(el.radius || 0, bar / 2, Math.max(0, tall) / 2));
      ctx.fillStyle = colorOf(tk, i === highest ? el.topColor : el.barColor);
      ctx.fill();
      ctx.restore();
      const digits = Number.isInteger(b.value) ? 0 : 1;
      const label = number(b.value * k, digits) + unit;
      ctx.save();
      ctx.globalAlpha *= k;
      ctx.fillStyle = colorOf(tk, el.labelColor);
      let size = 46;
      ctx.font = fontOf(tk, { font: "heading" }, size, 700);
      const width = ctx.measureText(label).width;
      if (width > slot - 16) {
        size = (size * (slot - 16)) / width;
        ctx.font = fontOf(tk, { font: "heading" }, size, 700);
      }
      ctx.fillText(label, x + bar / 2, base - tall - 22);
      ctx.globalAlpha *= el.nameAlpha ?? 1;
      ctx.fillStyle = colorOf(tk, el.nameColor);
      size = 38;
      ctx.font = fontOf(tk, { font: "body" }, size, 500);
      const nameWidth = ctx.measureText(b.name).width;
      if (nameWidth > slot - 16) ctx.font = fontOf(tk, { font: "body" }, (size * (slot - 16)) / nameWidth, 500);
      ctx.fillText(b.name, x + bar / 2, base + 52);
      ctx.restore();
    });
  }

  function drawSpoken(ctx, el, tk, t, p, info, duration) {
    const W = info.width;
    const H = info.height;
    const words = String(p.text ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const sizePx = Number(p.groesse) || 112;
    const weights = words.map((w) => w.length + 3);
    const total = weights.reduce((a, b) => a + b, 0);
    let start = 0;
    let current = 0;
    for (let i = 0; i < words.length; i++) {
      const length = (weights[i] / total) * duration;
      current = i;
      if (t < start + length) break;
      start += length;
    }
    const group = Math.floor(current / 3) * 3;
    const shown = words.slice(group, group + 3);
    ctx.font = fontOf(tk, { font: "heading" }, sizePx, 800);
    const lines = wrapLines(ctx, shown.join(" "), W * 0.86);
    const step = sizePx * 1.25;
    const space = ctx.measureText(" ").width;
    let index = group;
    ctx.lineJoin = "round";
    ctx.textBaseline = "alphabetic";
    const height = Number.isFinite(Number(p.hoehe)) ? Number(p.hoehe) : 0.68;
    lines.forEach((line, row) => {
      let x = W / 2 - ctx.measureText(line).width / 2;
      const y = H * height + (row - (lines.length - 1) / 2) * step + (el.dy || 0);
      for (const word of line.split(" ")) {
        const width = ctx.measureText(word).width;
        const active = index++ === current;
        const pop = active ? E.back(prog(t, start, 0.22)) : 1;
        ctx.save();
        ctx.translate(x + width / 2, y);
        ctx.scale(0.86 + 0.14 * pop, 0.86 + 0.14 * pop);
        if (active) {
          ctx.beginPath();
          ctx.roundRect(-width / 2 - 22, -sizePx * 0.88, width + 44, sizePx * 1.16, Math.min(el.radius || 24, 40));
          ctx.fillStyle = colorOf(tk, el.highlight);
          ctx.fill();
        }
        ctx.textAlign = "center";
        ctx.lineWidth = sizePx * 0.14;
        ctx.strokeStyle = colorOf(tk, el.outline);
        if (!active) ctx.strokeText(word, 0, 0);
        ctx.fillStyle = colorOf(tk, el.color);
        ctx.fillText(word, 0, 0);
        ctx.restore();
        x += width + space;
      }
    });
  }

  function drawRing(ctx, el, tk, t, p, info) {
    const W = info.width;
    const H = info.height;
    const x = W * (Number(p.x) || 0.5);
    const y = H * (Number(p.y) || 0.5);
    const radius = Number(p.radius) || 170;
    const drawn = E.inOut(prog(t, 0.05, 0.7));
    ctx.beginPath();
    const turns = 1.15 * drawn;
    for (let i = 0; i <= 120 * turns; i++) {
      const a = -2.3 + (i / 120) * Math.PI * 2;
      const wobble = 1 + 0.035 * Math.sin(a * 2.7) + (i / 120) * 0.045;
      const px = x + Math.cos(a) * radius * 1.15 * wobble;
      const py = y + Math.sin(a) * radius * 0.88 * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = colorOf(tk, el.color);
    ctx.lineWidth = el.width || 14;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
    ctx.shadowBlur = 14;
    ctx.stroke();
  }

  function drawTag(ctx, el, tk, t, p, info) {
    const W = info.width;
    const H = info.height;
    const label = String(p[el.src] ?? "");
    if (!label) return;
    const x = W * (Number(p.x) || 0.5);
    const y = H * (Number(p.y) || 0.5);
    const radius = Number(p.radius) || 170;
    const k = E.back(prog(t, 0.6, 0.45));
    if (k <= 0) return;
    ctx.font = fontOf(tk, { font: "heading" }, el.size || 52, 700);
    const width = ctx.measureText(label).width + 56;
    const below = y < H * 0.3;
    const labelY = below ? y + radius + 70 : y - radius - 130;
    const labelX = clamp(x - width / 2, 40, W - width - 40);
    ctx.translate(labelX + width / 2, labelY + 40);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.roundRect(-width / 2, -44, width, 88, Math.min(el.radius || 22, 44));
    ctx.fillStyle = colorOf(tk, el.fill);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = colorOf(tk, el.color);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 2);
  }

  /** Draws the graphic `kind` with the design at time `t` of a clip `duration` long. */
  function draw(ctx, t, p, info, kind, design) {
    // A colour chosen for one clip with the old parameter stays what it was.
    let chosen = design;
    if (typeof p.akzent === "string" && /^#[0-9a-f]{6}$/i.test(p.akzent) && !["#5b8fce", "#ffd166"].includes(p.akzent.toLowerCase())) {
      chosen = { ...(design || {}), colors: { ...((design && design.colors) || {}), [kind === "markierung" ? "accent2" : "accent"]: p.akzent } };
    }
    design = chosen;
    const tk = tokens(design);
    const duration = info.duration;
    const elements = layoutFor(kind, design);
    const items = layout(ctx, elements, p, info, design, duration);
    for (const item of items.values()) drawElement(ctx, item, items, t, p, info, tk, duration);
  }

  globalThis.DesignCore = { DEFAULT, tokens, generate, layoutFor, layout, draw, drawElement, colorOf, KINDS: Object.keys(GENERATORS) };
})();
