// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Hook-Text",
  description: "Großer Text auf einer Fläche am oberen Rand, springt auf: der erste Satz eines Kurzvideos",
  params: { text: "Das wusste ich nicht!" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "hook");
  },
});
