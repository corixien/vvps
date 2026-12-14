graphic({
  name: "Markierung",
  description: "Kreist eine Stelle ein (x, y von 0 bis 1) und beschriftet sie",
  params: { text: "Schau hier", x: 0.5, y: 0.5, radius: 170, akzent: "#ffd166" },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    ctx.globalAlpha = 1 - outro(t, duration, 0.35);
    const x = W * p.x;
    const y = H * p.y;
    const drawn = ease.inOut(progress(t, 0.05, 0.7));

    // A hand drawn loop: slightly more than one round, never a perfect circle.
    ctx.beginPath();
    const turns = 1.15 * drawn;
    for (let i = 0; i <= 120 * turns; i++) {
      const a = -2.3 + (i / 120) * Math.PI * 2;
      const wobble = 1 + 0.035 * Math.sin(a * 2.7) + (i / 120) * 0.045;
      const px = x + Math.cos(a) * p.radius * 1.15 * wobble;
      const py = y + Math.sin(a) * p.radius * 0.88 * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = p.akzent;
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
    ctx.shadowBlur = 14;
    ctx.stroke();

    if (!p.text) return;
    const k = ease.back(progress(t, 0.6, 0.45));
    if (k <= 0) return;
    ctx.font = font(52, 700);
    const width = ctx.measureText(p.text).width + 56;
    const below = y < H * 0.3;
    const labelY = below ? y + p.radius + 70 : y - p.radius - 130;
    const labelX = clamp(x - width / 2, 40, W - width - 40);
    ctx.translate(labelX + width / 2, labelY + 40);
    ctx.scale(k, k);
    box(ctx, -width / 2, -44, width, 88, 22, p.akzent);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0f1620";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(p.text, 0, 2);
  },
});
