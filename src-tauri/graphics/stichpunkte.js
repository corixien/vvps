graphic({
  name: "Stichpunkte",
  description: "Überschrift und Punkte, die nacheinander erscheinen (mit | trennen)",
  params: { ueberschrift: "Darum geht's", punkte: "Erster Punkt|Zweiter Punkt|Dritter Punkt", akzent: "#5b8fce" },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration, portrait } = info;
    const leave = outro(t, duration, 0.4);
    const points = String(p.punkte).split("|").map((s) => s.trim()).filter(Boolean);
    const width = portrait ? W - 120 : Math.min(980, W * 0.52);
    const left = portrait ? 60 : 110;
    const rows = points.map((point) => {
      ctx.font = font(46, 500);
      return wrap(ctx, point, width - 160);
    });
    const height = 170 + rows.reduce((sum, r) => sum + r.length * 60 + 30, 0);
    const top = (H - height) / 2;

    const come = ease.expo(progress(t, 0, 0.7));
    ctx.translate(-(1 - come) * (width + left) - leave * (width + left), 0);
    box(ctx, left, top, width, height, 32, "rgba(15, 22, 32, 0.92)");
    ctx.fillStyle = "#f3f6f9";
    fitFont(ctx, p.ueberschrift, width - 112, 68, 750);
    ctx.fillText(p.ueberschrift, left + 56, top + 102);
    box(ctx, left + 56, top + 128, 110 * ease.out(progress(t, 0.3, 0.5)), 10, 5, p.akzent);

    // Spread the points over the first two thirds of the clip.
    const gap = Math.min(1.6, (duration * 0.66) / Math.max(1, points.length));
    let y = top + 216;
    rows.forEach((lines, i) => {
      const k = ease.out(progress(t, 0.55 + i * gap, 0.45));
      ctx.globalAlpha = k;
      ctx.beginPath();
      ctx.arc(left + 70, y - 15, 13 * ease.back(k), 0, Math.PI * 2);
      ctx.fillStyle = p.akzent;
      ctx.fill();
      ctx.fillStyle = "#dbe4f0";
      ctx.font = font(46, 500);
      lines.forEach((line, row) => ctx.fillText(line, left + 108 + (1 - k) * 40, y + row * 60));
      y += lines.length * 60 + 30;
    });
  },
});
