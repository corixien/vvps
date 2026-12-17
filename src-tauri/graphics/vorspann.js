// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Trailer-Karte",
  description: "Vorspann, Titel und Datum in Großbuchstaben, langsam eingeblendet (Trailer)",
  params: { vorspann: "Ein Film von", titel: "Der Anfang", datum: "Ab Herbst im Kino" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "vorspann");
  },
});
