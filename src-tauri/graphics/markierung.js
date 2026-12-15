// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Markierung",
  description: "Kreist eine Stelle ein (x, y von 0 bis 1) und beschriftet sie",
  params: { text: "Schau hier", x: 0.5, y: 0.5, radius: 170 },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "markierung");
  },
});
