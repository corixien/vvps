// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Stichpunkte",
  description: "Überschrift und Punkte, die nacheinander erscheinen (mit | trennen)",
  params: { ueberschrift: "Darum geht's", punkte: "Erster Punkt|Zweiter Punkt|Dritter Punkt" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "stichpunkte");
  },
});
