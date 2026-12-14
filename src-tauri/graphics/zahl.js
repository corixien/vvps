graphic({
  name: "Große Zahl",
  description: "Eine Zahl zählt hoch, darunter steht, was sie bedeutet",
  params: { zahl: 87, einheit: " %", text: "finden kurze Videos besser", akzent: "#5b8fce", abdunkeln: 0.55 },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const leave = outro(t, duration, 0.4);
    ctx.globalAlpha = 1 - leave;
    ctx.fillStyle = `rgba(8, 12, 20, ${clamp(p.abdunkeln) * ease.out(progress(t, 0, 0.4))})`;
    ctx.fillRect(0, 0, W, H);
    const k = ease.expo(progress(t, 0.15, 1.6));
    const digits = Number.isInteger(p.zahl) ? 0 : 1;
    const value = (p.zahl * k).toFixed(digits).replace(".", ",") + p.einheit;
    const final = p.zahl.toFixed(digits).replace(".", ",") + p.einheit;
    ctx.textAlign = "center";
    // Sized for the final value so it does not jump while counting.
    fitFont(ctx, final, W * 0.8, 360, 800);
    const pop = 0.9 + 0.1 * ease.back(progress(t, 0.15, 0.6));
    ctx.save();
    ctx.translate(W / 2, H / 2 + 40);
    ctx.scale(pop, pop);
    ctx.fillStyle = p.akzent;
    ctx.fillText(value, 0, 0);
    ctx.restore();
    const show = ease.out(progress(t, 0.7, 0.5));
    ctx.globalAlpha = (1 - leave) * show;
    ctx.fillStyle = "#f3f6f9";
    ctx.font = font(62, 550);
    wrap(ctx, p.text, W * 0.8).forEach((line, i) => {
      ctx.fillText(line, W / 2, H / 2 + 170 + i * 80 + (1 - show) * 30);
    });
  },
});
