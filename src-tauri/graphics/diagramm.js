// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Balkendiagramm",
  description: "Balken, die wachsen. Werte als Name:Zahl, mit | getrennt",
  params: { titel: "Unser Ergebnis", werte: "2024:12|2025:19|2026:31", einheit: "" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "diagramm");
  },
});
