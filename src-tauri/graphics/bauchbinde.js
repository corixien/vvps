// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Bauchbinde",
  description: "Name und Zusatz unten links",
  params: { name: "Alex Beispiel", zusatz: "Klasse 11" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "bauchbinde");
  },
});
