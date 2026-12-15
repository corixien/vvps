// Zeichnet nach dem Video-Design (Menü „Video Design“). Farben, Schriften und Formen
// ändert man dort für alle Grafiken zugleich. Eigene Grafiken schreibt man wie früher
// mit draw(ctx, t, p, info) und eigenem Canvas-Code.
graphic({
  name: "Titel",
  description: "Große Titelkarte, die Wörter steigen nacheinander auf",
  params: { titel: "Mein Video", untertitel: "Kurz erklärt" },
  draw(ctx, t, p, info) {
    designed(ctx, t, p, info, "titel");
  },
});
