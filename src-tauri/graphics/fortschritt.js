// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Fortschrittsbalken",
  description: "Dünner Balken am oberen Rand, der über die Länge des Clips wächst (Kurzvideo)",
  params: {},
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "fortschritt");
  },
});
