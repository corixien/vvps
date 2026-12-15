// Formen mit Füllung und Rand: Rechteck, Kreis, Dreieck, Raute, Stern, Pfeil und Linie.
// Farben und Randoptionen stellt man beim Clip unter „Inhalt“ ein.
/** Corner points as a closed outline: rounded, cut off or sharp, by the size `r`. */
function outline(ctx, points, mode, r) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n]];
    const d1 = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]);
    const d2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const k = mode === "spitz" ? 0 : Math.min(r, d1 / 2, d2 / 2);
    if (k < 0.01) {
      if (i) ctx.lineTo(p1[0], p1[1]);
      else ctx.moveTo(p1[0], p1[1]);
      continue;
    }
    const a = [p1[0] + ((p0[0] - p1[0]) * k) / d1, p1[1] + ((p0[1] - p1[1]) * k) / d1];
    const b = [p1[0] + ((p2[0] - p1[0]) * k) / d2, p1[1] + ((p2[1] - p1[1]) * k) / d2];
    if (i) ctx.lineTo(a[0], a[1]);
    else ctx.moveTo(a[0], a[1]);
    if (mode === "schraeg") ctx.lineTo(b[0], b[1]);
    else {
      const cos = ((p0[0] - p1[0]) * (p2[0] - p1[0]) + (p0[1] - p1[1]) * (p2[1] - p1[1])) / (d1 * d2);
      ctx.arcTo(p1[0], p1[1], b[0], b[1], k * Math.tan(Math.acos(Math.max(-1, Math.min(1, cos))) / 2));
    }
  }
  ctx.closePath();
}

graphic({
  name: "Form",
  description: "Rechteck, Kreis, Dreieck, Raute, Stern, Pfeil oder Linie mit Füllung, Rand und Einblendung",
  params: {
    form: "rechteck",
    x: 0.5,
    y: 0.5,
    breite: 560,
    hoehe: 320,
    drehung: 0,
    fuellungAn: 1,
    fuellung: "#5b8fce",
    deckkraft: 1,
    randAn: 0,
    rand: "#ffffff",
    randdicke: 8,
    strichart: "durchgezogen",
    ecken: "rund",
    radius: 24,
    schatten: 0,
    animation: "aufpoppen",
  },
  labels: {
    form: "Form",
    x: "Waagerecht",
    y: "Senkrecht",
    breite: "Breite",
    hoehe: "Höhe",
    drehung: "Drehung",
    fuellungAn: "Füllung",
    fuellung: "Füllfarbe",
    deckkraft: "Deckkraft der Füllung",
    randAn: "Rand",
    rand: "Randfarbe",
    randdicke: "Randdicke",
    strichart: "Randart",
    ecken: "Randecken",
    radius: "Eckengröße",
    schatten: "Schatten",
    animation: "Erscheint",
  },
  controls: {
    form: { options: { rechteck: "Rechteck", kreis: "Kreis / Ellipse", dreieck: "Dreieck", raute: "Raute", stern: "Stern", pfeil: "Pfeil", linie: "Linie" } },
    x: { min: 0, max: 1, step: 0.005, percent: true },
    y: { min: 0, max: 1, step: 0.005, percent: true },
    breite: { min: 4, max: 2400, step: 1, unit: " px" },
    hoehe: { min: 4, max: 2400, step: 1, unit: " px" },
    drehung: { min: -180, max: 180, step: 1, unit: "°" },
    fuellungAn: { toggle: true },
    deckkraft: { min: 0, max: 1, step: 0.01, percent: true },
    randAn: { toggle: true },
    randdicke: { min: 1, max: 80, step: 1, unit: " px" },
    strichart: { options: { durchgezogen: "Durchgezogen", gestrichelt: "Gestrichelt", gepunktet: "Gepunktet", strichpunkt: "Strich und Punkt" } },
    ecken: { options: { rund: "Rund", spitz: "Spitz", schraeg: "Abgeschrägt" } },
    radius: { min: 0, max: 300, step: 1, unit: " px" },
    schatten: { toggle: true },
    animation: { options: { aufpoppen: "Aufpoppen", einblenden: "Einblenden", aufziehen: "Aufziehen", keine: "Steht sofort" } },
  },
  draw(ctx, t, p, info) {
    const { width: W, height: H, duration } = info;
    const w = Math.max(1, Number(p.breite));
    const h = Math.max(1, Number(p.hoehe));
    const form = String(p.form);
    const line = form === "linie";

    // Entrance and exit.
    const enter = String(p.animation) === "keine" ? 1 : ease.out(progress(t, 0, 0.5));
    const leave = outro(t, duration, 0.35);
    let alpha = 1 - leave;
    ctx.translate(W * p.x, H * p.y);
    ctx.rotate((Number(p.drehung) * Math.PI) / 180);
    switch (String(p.animation)) {
      case "aufpoppen": {
        const k = ease.back(progress(t, 0, 0.5));
        ctx.scale(Math.max(0.001, k), Math.max(0.001, k));
        alpha *= clamp(k * 2);
        break;
      }
      case "einblenden":
        alpha *= enter;
        break;
      case "aufziehen":
        ctx.beginPath();
        ctx.rect(-w / 2 - 200, -h / 2 - 200, (w + 400) * enter + 0.01, h + 400);
        ctx.clip();
        break;
    }
    ctx.globalAlpha = clamp(alpha);

    // The outline of the shape around the middle point.
    const corner = String(p.ecken);
    const size = Math.max(0, Number(p.radius));
    ctx.beginPath();
    switch (form) {
      case "kreis":
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        break;
      case "dreieck":
        outline(ctx, [[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], corner, size);
        break;
      case "raute":
        outline(ctx, [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]], corner, size);
        break;
      case "stern": {
        const tips = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const r = i % 2 ? 0.42 : 1;
          tips.push([Math.cos(a) * (w / 2) * r, Math.sin(a) * (h / 2) * r]);
        }
        outline(ctx, tips, corner, size);
        break;
      }
      case "pfeil":
        outline(
          ctx,
          [[-w / 2, -h * 0.18], [w * 0.1, -h * 0.18], [w * 0.1, -h / 2], [w / 2, 0], [w * 0.1, h / 2], [w * 0.1, h * 0.18], [-w / 2, h * 0.18]],
          corner,
          size,
        );
        break;
      case "linie":
        ctx.moveTo(-w / 2, 0);
        ctx.lineTo(w / 2, 0);
        break;
      default:
        outline(ctx, [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], corner, size);
    }

    if (p.schatten) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
      ctx.shadowBlur = 36;
      ctx.shadowOffsetY = 10;
    }
    if (!line && p.fuellungAn) {
      ctx.save();
      ctx.globalAlpha *= clamp(Number(p.deckkraft));
      ctx.fillStyle = p.fuellung;
      ctx.fill();
      ctx.restore();
      ctx.shadowColor = "transparent";
    }
    if (line || p.randAn) {
      const d = Math.max(1, Number(p.randdicke));
      ctx.lineWidth = d;
      ctx.strokeStyle = line && !p.randAn ? p.fuellung : p.rand;
      ctx.lineJoin = { rund: "round", spitz: "miter", schraeg: "bevel" }[p.ecken] || "round";
      ctx.lineCap = line || p.strichart === "gepunktet" ? "round" : "butt";
      ctx.setLineDash(
        {
          gestrichelt: [d * 2.6, d * 1.8],
          gepunktet: [0.01, d * 2],
          strichpunkt: [d * 3, d * 1.6, 0.01, d * 1.6],
        }[p.strichart] || [],
      );
      ctx.stroke();
    }
  },
});
