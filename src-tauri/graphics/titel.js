graphic({
  name: "Titel",
  description: "Große Titelkarte, die Wörter steigen nacheinander auf",
  params: { titel: "Mein Video", untertitel: "Kurz erklärt", akzent: "#5b8fce", abdunkeln: 0.45 },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const leave = outro(t, duration, 0.45);
    ctx.globalAlpha = 1 - leave;
    ctx.fillStyle = `rgba(8, 12, 20, ${clamp(p.abdunkeln) * ease.out(progress(t, 0, 0.5))})`;
    ctx.fillRect(0, 0, W, H);

    const size = 150;
    ctx.font = font(size, 750);
    const lines = wrap(ctx, p.titel, W * 0.84);
    const step = size * 1.1;
    const first = H / 2 - ((lines.length - 1) * step) / 2 + size * 0.2 - (p.untertitel ? 50 : 0);
    ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
    ctx.shadowBlur = 24;
    let index = 0;
    lines.forEach((line, i) => {
      const y = first + i * step;
      let x = W / 2 - ctx.measureText(line).width / 2;
      for (const word of line.split(" ")) {
        const k = ease.expo(progress(t, 0.1 + index++ * 0.09, 0.7));
        const width = ctx.measureText(word).width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x - 30, y - size, width + 60, size * 1.32);
        ctx.clip();
        ctx.fillStyle = "#f3f6f9";
        ctx.fillText(word, x, y + (1 - k) * size * 1.3);
        ctx.restore();
        x += width + ctx.measureText(" ").width;
      }
    });

    const under = first + (lines.length - 1) * step + 64;
    const bar = ease.expo(progress(t, 0.35, 0.8)) * 180;
    box(ctx, W / 2 - bar / 2, under, bar, 14, 7, p.akzent);
    if (p.untertitel) {
      const k = ease.out(progress(t, 0.55, 0.5));
      ctx.globalAlpha = (1 - leave) * k;
      ctx.textAlign = "center";
      fitFont(ctx, p.untertitel, W * 0.82, 58, 450);
      ctx.fillStyle = "#dbe4f0";
      ctx.fillText(p.untertitel, W / 2, under + 100 + (1 - k) * 24);
    }
  },
});
