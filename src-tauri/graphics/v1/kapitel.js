graphic({
  name: "Kapitel",
  description: "Vollbild-Zwischentafel, die hereinwischt und wieder geht",
  params: { nummer: "1", titel: "So fängt alles an", akzent: "#5b8fce" },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const enter = ease.expo(progress(t, 0, 0.7));
    const leave = ease.inOut(progress(t, duration - 0.55, 0.55));
    // The accent panel leads, the dark one follows; both leave to the right.
    ctx.fillStyle = p.akzent;
    ctx.fillRect(-W + W * ease.expo(progress(t, 0, 0.55)) + W * leave, 0, W, H);
    const x = -W + W * enter + W * ease.in(progress(t, duration - 0.45, 0.45));
    ctx.fillStyle = "#0f1620";
    ctx.fillRect(x, 0, W, H);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, 0, W, H);
    ctx.clip();
    ctx.translate(x, 0);
    ctx.textAlign = "center";
    const n = ease.back(progress(t, 0.3, 0.5));
    ctx.save();
    ctx.translate(W / 2, H / 2 - 120);
    ctx.scale(n, n);
    box(ctx, -80, -80, 160, 160, 40, p.akzent);
    ctx.fillStyle = "#0f1620";
    fitFont(ctx, p.nummer, 130, 100, 800);
    ctx.textBaseline = "middle";
    ctx.fillText(p.nummer, 0, 6);
    ctx.restore();
    const k = ease.out(progress(t, 0.45, 0.5));
    ctx.globalAlpha = k;
    ctx.fillStyle = "#f3f6f9";
    ctx.font = font(96, 750);
    wrap(ctx, p.titel, W * 0.82).forEach((line, i) => {
      ctx.fillText(line, W / 2, H / 2 + 100 + i * 112 + (1 - k) * 40);
    });
    ctx.restore();
  },
});
