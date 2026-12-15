// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Große Zahl",
  description: "Eine Zahl zählt hoch, darunter steht, was sie bedeutet",
  params: { zahl: 87, einheit: " %", text: "finden kurze Videos besser" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "zahl");
  },
});
