graphic({
  name: "Bauchbinde",
  description: "Name und Zusatz unten links",
  params: { name: "Alex Beispiel", zusatz: "Klasse 11", akzent: "#5b8fce" },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration, portrait } = info;
    const leave = outro(t, duration, 0.4);
    const left = portrait ? 70 : 110;
    const top = H - (portrait ? 520 : 250);
    const height = p.zusatz ? 154 : 108;
    const room = W - left - 130;

    const nameSize = fitFont(ctx, p.name, room, 62, 700);
    let width = ctx.measureText(p.name).width;
    const extraSize = fitFont(ctx, p.zusatz, room, 38, 450);
    width = Math.max(width, ctx.measureText(p.zusatz).width) + 76;

    const bar = ease.out(progress(t, 0, 0.3)) * (1 - ease.in(progress(leave, 0.6, 0.4)));
    const open = ease.expo(progress(t, 0.18, 0.7)) * (1 - leave);
    box(ctx, left, top + (height * (1 - bar)) / 2, 14, height * bar, 7, p.akzent);
    box(ctx, left + 28, top, width * open, height, 20, "rgba(15, 22, 32, 0.92)");

    ctx.save();
    ctx.beginPath();
    ctx.rect(left + 28, top, width * open, height);
    ctx.clip();
    const k = ease.out(progress(t, 0.34, 0.5));
    const x = left + 66 - (1 - k) * 50;
    ctx.globalAlpha = k;
    ctx.fillStyle = "#f3f6f9";
    ctx.font = font(nameSize, 700);
    ctx.fillText(p.name, x, top + (p.zusatz ? 70 : 76));
    ctx.fillStyle = "#aac3e1";
    ctx.font = font(extraSize, 450);
    ctx.fillText(p.zusatz, x, top + 123);
    ctx.restore();
  },
});
