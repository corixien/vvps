// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Kinobalken",
  description: "Schwarze Balken oben und unten für den Kinolook (2,39:1)",
  params: {},
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "kinobalken");
  },
});
