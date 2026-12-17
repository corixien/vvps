// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Zitat",
  description: "Zitat mit Anführungszeichen und Urheber",
  params: { zitat: "Wer aufhört, besser zu werden, hört auf, gut zu sein.", autor: "Unbekannt" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "zitat");
  },
});
