// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Abspann",
  description: "Text, der über die Länge des Clips von unten nach oben durchs Bild läuft (Zeilen mit Zeilenumbruch)",
  params: { text: "Regie\nAlex Beispiel\n\nSchnitt\nClaude" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "abspann");
  },
});
