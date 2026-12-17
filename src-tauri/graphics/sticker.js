// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Sticker",
  description: "Ein großes Emoji, das aufpoppt und leicht wackelt",
  params: { emoji: "🔥" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "sticker");
  },
});
