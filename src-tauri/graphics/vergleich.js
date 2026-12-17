// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Vergleich",
  description: "Zwei Felder mit „VS“ dazwischen (Hochformat: untereinander)",
  params: { links: "Vorher", rechts: "Nachher" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "vergleich");
  },
});
