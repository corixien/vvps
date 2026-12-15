graphic({
  name: "Balkendiagramm",
  description: "Balken, die wachsen. Werte als Name:Zahl, mit | getrennt",
  params: { titel: "Unser Ergebnis", werte: "2024:12|2025:19|2026:31", einheit: "", akzent: "#5b8fce" },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const leave = outro(t, duration, 0.4);
    const bars = String(p.werte)
      .split("|")
      .map((entry) => {
        const [name, value] = entry.split(":");
        return { name: (name ?? "").trim(), value: Number(String(value).replace(",", ".")) };
      })
      .filter((b) => Number.isFinite(b.value))
      .slice(0, 8);
    if (!bars.length) return;
    const width = Math.min(1400, W - 140);
    const height = Math.min(760, H - 200);
    const left = (W - width) / 2;
    const top = (H - height) / 2;
    const most = Math.max(...bars.map((b) => Math.abs(b.value)), 1);
    const highest = bars.findIndex((b) => Math.abs(b.value) === most);

    const come = ease.expo(progress(t, 0, 0.6));
    ctx.globalAlpha = come * (1 - leave);
    ctx.translate(0, (1 - come) * 60);
    box(ctx, left, top, width, height, 36, "rgba(15, 22, 32, 0.93)");
    ctx.textAlign = "center";
    ctx.fillStyle = "#f3f6f9";
    fitFont(ctx, p.titel, width - 120, 64, 750);
    ctx.fillText(p.titel, W / 2, top + 104);

    const slot = (width - 120) / bars.length;
    const bar = Math.min(180, slot * 0.62);
    const base = top + height - 108;
    const room = height - 330;
    bars.forEach((b, i) => {
      const k = ease.out(progress(t, 0.35 + i * 0.14, 0.9));
      const x = left + 60 + slot * i + (slot - bar) / 2;
      const tall = (Math.abs(b.value) / most) * room * k;
      box(ctx, x, base - tall, bar, tall, 18, i === highest ? p.akzent : "#46566e");
      ctx.fillStyle = "#f3f6f9";
      const digits = Number.isInteger(b.value) ? 0 : 1;
      const label = (b.value * k).toFixed(digits).replace(".", ",") + p.einheit;
      fitFont(ctx, label, slot - 16, 46, 700);
      ctx.globalAlpha = k * (1 - leave);
      ctx.fillText(label, x + bar / 2, base - tall - 22);
      ctx.fillStyle = "#aab4c2";
      fitFont(ctx, b.name, slot - 16, 38, 500);
      ctx.fillText(b.name, x + bar / 2, base + 58);
      ctx.globalAlpha = come * (1 - leave);
    });
  },
});
