// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Folgen-Knopf",
  description: "Knopf unten im Bild („Folgen“, „Abonnieren“), springt auf",
  params: { text: "Folgen" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "folgen");
  },
});
