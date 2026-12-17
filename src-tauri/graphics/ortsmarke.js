// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Ortsmarke",
  description: "Kleine Marke oben links mit Ort und Datum, für Doku und Reise",
  params: { ort: "Berlin", datum: "März 2026" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "ortsmarke");
  },
});
