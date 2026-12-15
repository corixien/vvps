// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Wort für Wort",
  description: "Große Untertitel für Shorts, das gesprochene Wort ist hervorgehoben",
  params: { text: "Das musst du unbedingt gesehen haben", groesse: 112, hoehe: 0.68 },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "wort-fuer-wort");
  },
});
