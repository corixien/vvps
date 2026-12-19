// Abspann wie im Kino: läuft über die Länge des Clips von unten nach oben.
// Eine Zeile im Text ist eine Zeile im Abspann:
//   "Rolle | Name"   zwei Spalten (oder Rolle über dem Namen, wenn Spalten aus sind)
//   "# Abschnitt"    Überschrift in der Akzentfarbe
//   "> Titel"        große Zeile
//   "~ Hinweis"      kleine graue Zeile (Lizenzen, Quellen)
//   "! Zeile"        Zeile in der Akzentfarbe
//   leere Zeile      Abstand
// Wie schnell er läuft, bestimmt die Länge des Clips: länger ziehen = langsamer.
graphic({
  name: "Abspann (Kino)",
  description: "Kino-Abspann: Rolle und Name in zwei Spalten mit Linie, läuft langsam nach oben; Zeilen mit # (Abschnitt), > (Titel), ~ (klein), ! (Akzent), Rolle | Name",
  params: {
    text: "> MEIN FILM\n\n# Besetzung\nHauptrolle | Alex Beispiel\nNebenrolle | Sam Muster\n\n# Team\nKamera | Kim Kamera\nSchnitt | Claude\n\n# Musik\n~ Titel von Urheber (CC BY 4.0)\n\n! Danke fürs Zuschauen",
    spalten: 1,
    linie: 1,
    schrift: "serif",
    groesse: 1,
    abstand: 1,
    vorlauf: 0,
    halt: 0,
    akzent: "#e8801f",
    textfarbe: "#f5f5f5",
    grund: "#000000",
    grundAn: 1,
    staub: 1,
    raender: 1,
  },
  labels: {
    text: "Text",
    spalten: "Zwei Spalten",
    linie: "Linie in der Mitte",
    schrift: "Schrift",
    groesse: "Größe",
    abstand: "Zeilenabstand",
    vorlauf: "Erst nach … loslaufen",
    halt: "Am Ende stehen bleiben",
    akzent: "Akzentfarbe",
    textfarbe: "Textfarbe",
    grund: "Hintergrund",
    grundAn: "Hintergrund zeigen",
    staub: "Leise Staubpartikel",
    raender: "Ränder abdunkeln",
  },
  controls: {
    spalten: { toggle: true },
    linie: { toggle: true },
    schrift: { options: { serif: "Kino (Playfair und Oswald)", klar: "Klar (Inter)", stark: "Stark (Bebas Neue und Oswald)", design: "Wie das Video-Design" } },
    groesse: { min: 0.5, max: 2, step: 0.05, percent: true },
    abstand: { min: 0.6, max: 2, step: 0.05, percent: true },
    vorlauf: { min: 0, max: 10, step: 0.1, unit: " s" },
    halt: { min: 0, max: 20, step: 0.1, unit: " s" },
    grundAn: { toggle: true },
    staub: { toggle: true },
    raender: { toggle: true },
  },
  draw(ctx, t, p, info) {
    const W = info.width;
    const H = info.height;
    const D = Math.max(1, info.duration || 30);
    const S = Number(p.groesse) * (Math.min(W, H) / 1080);
    const G = Number(p.abstand);
    const two = Number(p.spalten) !== 0;
    const rnd = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const fonts = {
      serif: ['"Playfair Display", "DM Serif Display", Georgia, serif', '"Oswald", "Segoe UI", sans-serif'],
      klar: ['"Inter", "Segoe UI", sans-serif', '"Inter", "Segoe UI", sans-serif'],
      stark: ['"Bebas Neue", "Oswald", sans-serif', '"Oswald", "Segoe UI", sans-serif'],
    };
    const chosen = String(p.schrift);
    const design = info.design && info.design.fonts;
    const [headFace, bodyFace] =
      chosen === "design" && design ? [`"${design.heading}", sans-serif`, `"${design.body}", sans-serif`] : (fonts[chosen] || fonts.serif);
    const HEAD = (s, w) => `${w} ${s}px ${headFace}`;
    const BODY = (s, w) => `${w} ${s}px ${bodyFace}`;
    const spacing = (px) => {
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${px * S}px`;
    };

    // Lines and their heights.
    const lines = String(p.text)
      .split("\n")
      .map((raw) => {
        const l = raw.trim();
        if (!l) return { k: "gap", h: 58 * S * G };
        if (l[0] === ">") return { k: "big", s: l.slice(1).trim(), h: 150 * S * G };
        if (l[0] === "#") return { k: "head", s: l.slice(1).trim(), h: 120 * S * G, pre: 60 * S * G };
        if (l[0] === "~") return { k: "small", s: l.slice(1).trim(), h: 56 * S * G };
        if (l[0] === "!") return { k: "acc", s: l.slice(1).trim(), h: 84 * S * G };
        const i = l.indexOf("|");
        if (i > 0) return { k: "row", a: l.slice(0, i).trim(), b: l.slice(i + 1).trim(), h: (two ? 78 : 124) * S * G };
        return { k: "name", s: l, h: 70 * S * G };
      });
    let total = 0;
    for (const l of lines) total += (l.pre || 0) + l.h;

    if (Number(p.grundAn) !== 0) {
      ctx.fillStyle = p.grund;
      ctx.fillRect(0, 0, W, H);
    }
    if (Number(p.staub) !== 0) {
      for (let i = 0; i < 70; i++) {
        const sp = 14 + rnd(i + 1) * 40;
        const y = H + 20 - ((t * sp + rnd(i + 9) * (H + 40)) % (H + 40));
        const a = (0.05 + 0.12 * rnd(i + 5)) * (0.5 + 0.5 * Math.sin(t * 1.5 + i));
        ctx.fillStyle = `rgba(255,255,255,${a})`;
        const sz = (2 + rnd(i + 7) * 3) * S;
        ctx.fillRect(rnd(i + 3) * W, y, sz, sz);
      }
    }
    const gx = W / 2;
    if (two && Number(p.linie) !== 0) {
      const grow = ease.out(progress(t, 0.2, 1.6));
      ctx.fillStyle = p.akzent;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(gx - 1, H * (0.5 - 0.5 * grow), 2, H * grow);
      ctx.globalAlpha = 1;
    }

    // From below the picture to above it; with a hold the last line stops in the middle.
    const lead = Math.min(Number(p.vorlauf), D * 0.5);
    const hold = Math.min(Number(p.halt), Math.max(0, D - lead - 1));
    const run = Math.max(0.5, D - lead - hold);
    const lastH = lines.length ? lines[lines.length - 1].h : 0;
    const y0 = H + 30;
    const y1 = hold > 0 ? H / 2 - total + lastH / 2 : -total - 30;
    const y = lerp(y0, y1, Math.min(1, Math.max(0, (t - lead) / run)));
    const edge = Number(p.raender) !== 0;
    const fade = (yy) => {
      if (!edge) return 1;
      const top = Math.min(1, Math.max(0, (yy - H * 0.04) / (H * 0.2)));
      const bot = Math.min(1, Math.max(0, (H * 0.96 - yy) / (H * 0.2)));
      return Math.min(top, bot);
    };
    ctx.textBaseline = "middle";
    const text = p.textfarbe;
    const grey = "#a6a6a6";
    let cy = y;
    for (const l of lines) {
      cy += l.pre || 0;
      const mid = cy + l.h / 2;
      const a = fade(mid);
      if (a > 0.01 && mid > -200 && mid < H + 200 && l.k !== "gap") {
        ctx.globalAlpha = a;
        ctx.textAlign = "center";
        if (l.k === "big") {
          ctx.font = HEAD(96 * S, 800);
          ctx.fillStyle = text;
          spacing(14);
          ctx.fillText(l.s, gx, mid);
        } else if (l.k === "head") {
          ctx.font = BODY(34 * S, 500);
          ctx.fillStyle = p.akzent;
          spacing(12);
          ctx.fillText(l.s.toUpperCase(), gx, mid);
        } else if (l.k === "small") {
          ctx.font = BODY(28 * S, 300);
          ctx.fillStyle = grey;
          spacing(3);
          ctx.fillText(l.s, gx, mid);
        } else if (l.k === "acc") {
          ctx.font = HEAD(44 * S, 600);
          ctx.fillStyle = p.akzent;
          spacing(3);
          ctx.fillText(l.s, gx, mid);
        } else if (l.k === "name") {
          ctx.font = HEAD(44 * S, 600);
          ctx.fillStyle = text;
          spacing(2);
          ctx.fillText(l.s, gx, mid);
        } else if (two) {
          spacing(3);
          ctx.textAlign = "right";
          ctx.font = BODY(30 * S, 300);
          ctx.fillStyle = grey;
          ctx.fillText(l.a, gx - 44 * S, mid);
          ctx.textAlign = "left";
          ctx.font = HEAD(44 * S, 600);
          ctx.fillStyle = text;
          spacing(2);
          ctx.fillText(l.b, gx + 44 * S, mid);
        } else {
          spacing(4);
          ctx.font = BODY(26 * S, 400);
          ctx.fillStyle = grey;
          ctx.fillText(l.a.toUpperCase(), gx, mid - 24 * S * G);
          ctx.font = HEAD(44 * S, 600);
          ctx.fillStyle = text;
          spacing(2);
          ctx.fillText(l.b, gx, mid + 18 * S * G);
        }
      }
      cy += l.h;
    }
    spacing(0);
    ctx.globalAlpha = 1;
    if (edge && Number(p.grundAn) !== 0) {
      const e = ctx.createLinearGradient(0, 0, 0, H);
      e.addColorStop(0, "rgba(0,0,0,0.9)");
      e.addColorStop(0.09, "rgba(0,0,0,0)");
      e.addColorStop(0.91, "rgba(0,0,0,0)");
      e.addColorStop(1, "rgba(0,0,0,0.9)");
      ctx.fillStyle = e;
      ctx.fillRect(0, 0, W, H);
    }
  },
});
