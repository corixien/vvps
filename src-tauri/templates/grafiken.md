---
name: grafiken
description: Titel, Bauchbinden, Untertitel, Diagramme und Erklärgrafiken in VVPS erstellen oder eigene animierte Grafiken programmieren.
---

# Titel und Grafiken

Erst schauen, ob eine Vorlage passt (`list_graphics`): einsetzen mit
`add_clip {media: "g:titel", at, duration, params}`, ändern mit `set_clip {clip, params}`.
Die mitgelieferten Vorlagen (`grafiken/*.js`) zeichnen nach dem **Video-Design** des Projekts: Farben,
Schriften und Formen für alle zugleich ändert man mit `set_design` (Menü „Video Design“), nicht in den
Dateien. Eigene Grafiken schreibst du wie unten; wer das Design benutzen will, ruft in `draw`
`designed(ctx, t, p, info, "bauchbinde")` auf (Arten: bauchbinde, titel, kapitel, stichpunkte, zahl,
diagramm, markierung, wort-fuer-wort) und liest Farben aus `info.design.colors`.

## Eigene Grafik (`save_graphic`)

Immer mit `save_graphic` speichern, die Dateien nicht direkt bearbeiten: nur so lädt der Editor
sie neu und prüft sie.

```js
graphic({
  name: "Pfeil",
  description: "Pfeil, der auf eine Stelle zeigt",
  params: { text: "Hier", akzent: "#5b8fce", x: 0.5 },   // Text oder Zahl; "#rrggbb" wird Farbwähler
  draw(ctx, t, p, info) {
    // t: Sekunden seit Clipbeginn. info: width, height, duration, portrait.
    // Die kurze Bildseite ist 1080 Einheiten (quer 1920×1080, hochkant 1080×1920).
    const k = ease.out(progress(t, 0, 0.5));              // Auftritt
    ctx.globalAlpha = 1 - outro(t, info.duration);        // Abgang
    box(ctx, info.width * p.x - 100, info.height / 2 + (1 - k) * 60, 200, 90, 20, p.akzent);
  },
});
```

Hilfen: `clamp`, `lerp`, `progress(t, start, dauer)`, `ease.in/out/inOut/expo/back`,
`outro(t, duration, dauer)`, `font(größe, gewicht)`, `fitFont(ctx, text, breite, größe, gewicht)`,
`wrap(ctx, text, breite)`, `box(ctx, x, y, w, h, radius, farbe)`.

`draw` muss bei gleichem `t` immer dasselbe zeichnen: kein `Math.random`, kein `Date`. Es gibt
keine Bilder, Dateien und kein Netz.

## Gut aussehen

- Ein Gedanke je Grafik, große Schrift (Titel 130 bis 180, Text mindestens 40).
- Rand mindestens 80. Hochkant unten 400 frei lassen (Bedienelemente der Apps).
- Nacheinander auftreten lassen (0,08 bis 0,15 s Versatz), mit `ease.out` oder `ease.expo`,
  und vor dem Ende wieder gehen.
- Flach, abgerundet, ein Akzent. Auf unruhigem Bild eine dunkle Fläche hinter den Text.
- Danach mit `view_frames` über dem Video prüfen.
