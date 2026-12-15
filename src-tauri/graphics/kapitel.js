// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Kapitel",
  description: "Vollbild-Zwischentafel, die hereinwischt und wieder geht",
  params: { nummer: "1", titel: "So fängt alles an" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "kapitel");
  },
});
