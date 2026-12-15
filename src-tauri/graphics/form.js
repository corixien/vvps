// Formen mit Füllung und Rand: Rechteck, Kreis, Dreieck, Raute, Stern, Pfeil und Linie.
// Farben und Randoptionen stellt man beim Clip unter „Inhalt“ ein.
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
    radius: "Rundung",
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
    ctx.beginPath();
    switch (form) {
      case "kreis":
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        break;
      case "dreieck":
        ctx.moveTo(0, -h / 2);
        ctx.lineTo(w / 2, h / 2);
        ctx.lineTo(-w / 2, h / 2);
        ctx.closePath();
        break;
      case "raute":
        ctx.moveTo(0, -h / 2);
        ctx.lineTo(w / 2, 0);
        ctx.lineTo(0, h / 2);
        ctx.lineTo(-w / 2, 0);
        ctx.closePath();
        break;
      case "stern":
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const r = i % 2 ? 0.42 : 1;
          const px = Math.cos(a) * (w / 2) * r;
          const py = Math.sin(a) * (h / 2) * r;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        break;
      case "pfeil":
        ctx.moveTo(-w / 2, -h * 0.18);
        ctx.lineTo(w * 0.1, -h * 0.18);
        ctx.lineTo(w * 0.1, -h / 2);
        ctx.lineTo(w / 2, 0);
        ctx.lineTo(w * 0.1, h / 2);
        ctx.lineTo(w * 0.1, h * 0.18);
        ctx.lineTo(-w / 2, h * 0.18);
        ctx.closePath();
        break;
      case "linie":
        ctx.moveTo(-w / 2, 0);
        ctx.lineTo(w / 2, 0);
        break;
      default:
        ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(Number(p.radius), w / 2, h / 2));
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
