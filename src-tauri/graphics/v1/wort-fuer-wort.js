graphic({
  name: "Wort für Wort",
  description: "Große Untertitel für Shorts, das gesprochene Wort ist hervorgehoben",
  params: { text: "Das musst du unbedingt gesehen haben", akzent: "#5b8fce", groesse: 112, hoehe: 0.68 },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const words = String(p.text).split(/\s+/).filter(Boolean);
    if (!words.length) return;
    // Longer words stay a little longer.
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

    ctx.font = font(p.groesse, 800);
    const lines = wrap(ctx, shown.join(" "), W * 0.86);
    const step = p.groesse * 1.25;
    const space = ctx.measureText(" ").width;
    let index = group;
    ctx.lineJoin = "round";
    lines.forEach((line, row) => {
      let x = W / 2 - ctx.measureText(line).width / 2;
      const y = H * p.hoehe + (row - (lines.length - 1) / 2) * step;
      for (const word of line.split(" ")) {
        const width = ctx.measureText(word).width;
        const active = index++ === current;
        const pop = active ? ease.back(progress(t, start, 0.22)) : 1;
        ctx.save();
        ctx.translate(x + width / 2, y);
        ctx.scale(0.86 + 0.14 * pop, 0.86 + 0.14 * pop);
        if (active) box(ctx, -width / 2 - 22, -p.groesse * 0.88, width + 44, p.groesse * 1.16, 24, p.akzent);
        ctx.textAlign = "center";
        ctx.lineWidth = p.groesse * 0.14;
        ctx.strokeStyle = "#0b1018";
        if (!active) ctx.strokeText(word, 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(word, 0, 0);
        ctx.restore();
        x += width + space;
      }
    });
  },
});
