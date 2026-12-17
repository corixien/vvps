---
name: video-design
description: Das Video-Design des Projekts (Farben, Schriften, Formen, Bewegung) benutzen und eigene Motion Graphics im selben Stil bauen. Immer lesen, bevor du Titel, Grafiken, Untertitel oder Motion Graphics erstellst oder änderst.
---

# Video-Design

Der Mensch wählt unter **Video Design** ein Design für das ganze Video. `get_project` zeigt es unter
`design` (mit `notes`: Charakter, Bewegung, Ideen) und die anderen unter `verfuegbare_designs`.

## Eigene Animationen je Design

Jedes Design bringt eigene Standard-Animationen für Bauchbinde, Titel, Zahl und mehr mit (`motion.anims`,
je „Vorlage.Element“, z. B. `titel.titel`): Zeitung und Magazin lassen Text hinter einer Linie aufsteigen,
Neon flackert an, Terminal tippt, Kino und Trailer ziehen Buchstaben zusammen und stellen scharf, Sport
schlägt von der Seite ein, Mango und Handschrift schwingen ein, Pastell wächst sanft. Eigene Grafiken
sollen dieselben Bewegungen benutzen (`focus`, `spread`, `flicker`, `rise`, `swing`).

## Regeln

- **Benutze immer das gewählte Design**: Farben aus `design.colors`, Schriften aus `design.fonts`,
  Rundung `design.radius`, Bewegung `design.motion`. Keine eigenen Farben oder Schriften erfinden.
- Mitgelieferte Vorlagen (`g:titel`, `g:bauchbinde`, `g:zahl`, …) folgen dem Design von selbst. Bei
  `g:form` Füll- und Randfarbe aus dem Design nehmen (z. B. `fuellung` = `colors.accent`).
- Untertitel (`set_caption_style`): `accent` auf `design.colors.accent` setzen.
- Ein anderes Design nimmst du nur, wenn der Mensch es will: `set_design {preset: "neon"}`. Eigene
  Werte: `set_design {design: {...}}`.
- Steht in `get_project` das Feld `design_geaendert`, hat der Mensch das Design verändert. Frage ihn
  dann **zuerst** kurz, ob du die eigenen Motion Graphics im Projekt anpassen sollst, und warte auf die
  Antwort.

## Eigene Motion Graphics im Stil des Designs

In `save_graphic` hat `info.design` immer das ganze Design. Hilfen für Grafiken:

- `dcolor(info, "accent")` – Farbe (`bg`, `panel`, `text`, `muted`, `accent`, `accent2`, `onPanel`, `onAccent`)
- `dfont(info, "heading" | "body", größe, gewicht?)` – Schrift fürs Canvas
- `deased(info)` – Einblendkurve des Designs (weich, schnell, federnd, linear); `dspeed(info)` – Tempo
- `dpanel(ctx, info, x, y, w, h)` – Fläche im Stil des Designs (Balken, Karte, Kasten, Linie, Minimal)
- Rundung `info.design.radius`, Überschriften in Großbuchstaben, wenn `info.design.upper`

```js
graphic({
  name: "Hinweis",
  description: "Kurzer Hinweis in einer Fläche des Designs",
  params: { text: "Wichtig" },
  draw(ctx, t, p, info) {
    const go = deased(info), s = dspeed(info);
    const k = go(progress(t, 0, 0.6 / s));
    ctx.globalAlpha = k * (1 - outro(t, info.duration));
    ctx.translate(0, (1 - k) * 40);
    ctx.font = dfont(info, "heading", 64);
    const text = info.design.upper ? p.text.toUpperCase() : p.text;
    const w = ctx.measureText(text).width + 100;
    dpanel(ctx, info, info.width / 2 - w / 2, info.height - 300, w, 120);
    ctx.fillStyle = dcolor(info, info.design.style === "kasten" ? "onAccent" : "text");
    ctx.textAlign = "center";
    ctx.fillText(text, info.width / 2, info.height - 300 + 82);
  },
});
```

Danach mit `view_frames` über dem Video prüfen: Text gut lesbar, Rand mindestens 80, hochkant unten 400
frei.

## Die zehn Designs und was dazu passt

### Klar (`klar`)

Sachlich und ruhig: dunkle Fläche mit Farbbalken, Segoe UI.

- Stil: balken; Schriften Segoe UI Variable Display / Segoe UI Variable Display; Hauptfarbe #5b8fce, zweite #ffd166
- **Bewegung:** Einblenden von links oder unten mit schnellem Auslaufen (expo, 0,5–0,7 s), nacheinander mit 0,1 s Versatz; wenig Bewegung, viel Luft; Balken zuerst, Text danach.
- **Vorlagen für Motion Graphics:**
  - Pfeil oder Kreis auf eine Stelle: Linie in Hauptfarbe zieht sich auf, Beschriftung poppt dahinter ein.
  - Daten-Callout: dunkle Karte mit Zahl in Hauptfarbe, die hochzählt.

### Zeitung (`zeitung`)

Redaktionell: Serifenüberschriften (Playfair), keine Flächen, nur Text mit Unterstreichung.

- Stil: linie; Schriften Playfair Display / Inter; Hauptfarbe #d1344a, zweite #f2c14e
- **Bewegung:** Weiche, langsame Einblendungen (Tempo 0,9), Wörter steigen einzeln aus einer Linie auf; Unterstreichung zieht sich auf; keine Federn, keine Sprünge.
- **Vorlagen für Motion Graphics:**
  - Zitat: große Serifenzeile mit roter Linie davor, Quelle klein darunter.
  - Schlagzeilen-Einblendung: Wort für Wort aufsteigen, danach Linie.

### Neon Nacht (`neon`)

Nachts, Technik: dunkle Karten mit Neon-Rand in Cyan und Magenta, Space Grotesk.

- Stil: karte; Schriften Space Grotesk / Space Grotesk; Hauptfarbe #00e5ff, zweite #ff3df2
- **Bewegung:** Federnd (Tempo 1,1): Karten poppen auf, Ränder leuchten (Schatten in Randfarbe), Zahlen zählen schnell; Glühen nur auf Akzenten.
- **Vorlagen für Motion Graphics:**
  - HUD-Rahmen um einen Bildteil: vier Ecken ziehen sich auf, Label oben links.
  - Zähler mit Leuchtspur: Zahl in Cyan, dünne Magenta-Linie wächst darunter.

### Mango (`mango`)

Laut und fröhlich: kräftige Kästen in Gelb-Orange, Montserrat, keine Rundung.

- Stil: kasten; Schriften Montserrat / Montserrat; Hauptfarbe #ffb100, zweite #ff5d73
- **Bewegung:** Schnell (Tempo 1,15): Kästen schieben von der Seite herein, Text kommt 0,1 s später; harte Kanten, wenig Weichheit; Ausgang schnell zur Seite.
- **Vorlagen für Motion Graphics:**
  - Sticker: schräg gedrehter Kasten (−4°) mit kurzem Text, poppt auf.
  - Preis-/Zahl-Badge: Kasten in Hauptfarbe, Zahl in dunkel, wippt kurz.

### Terminal (`terminal`)

Hacker-Look: grüne Schrift auf fast schwarzem Grün, JetBrains Mono, eckige Karten.

- Stil: karte; Schriften JetBrains Mono / JetBrains Mono; Hauptfarbe #39ff88, zweite #ffd84a
- **Bewegung:** Linear und schnell (Tempo 1,2): Text tippt Zeichen für Zeichen, Cursor-Block blinkt; harte Schnitte statt Weichzeichnen.
- **Vorlagen für Motion Graphics:**
  - Terminal-Zeile: '$ befehl' tippt sich, danach Ausgabe-Zeilen nacheinander.
  - Fortschrittsbalken aus Blockzeichen, der sich füllt.

### Kino (`kino`)

Filmisch: Großbuchstaben (Bebas Neue / Oswald), Gold auf Schwarz, nur Linien.

- Stil: linie, Großbuchstaben; Schriften Bebas Neue / Oswald; Hauptfarbe #d4af37, zweite #f2f2f2
- **Bewegung:** Sehr ruhig (Tempo 0,75): lange Einblendungen (0,9–1,2 s), Buchstabenabstand wächst leicht beim Einblenden, Goldlinie zieht von der Mitte nach außen; kein Poppen.
- **Vorlagen für Motion Graphics:**
  - Abspann-/Titelkarte: Name groß, Rolle klein darunter, Goldlinie dazwischen.
  - Letterbox-Balken, die für einen Titel ein- und wieder ausfahren.

### Trailer (`trailer`)

Hollywood-Trailer: Schwarz und Weiß, hoher Kontrast, Playfair in Großbuchstaben mit weitem Abstand, Oswald fürs Kleingedruckte.

- Stil: linie, Großbuchstaben; Schriften Playfair Display / Oswald; Hauptfarbe #ffffff, zweite #8c8c8c
- **Bewegung:** Schwer und langsam (Tempo 0,6): Titel stehen weit gesperrt und ziehen sich in 2 s zusammen, Untertitel und Zahlen werden aus der Unschärfe scharf, Namen steigen hinter einer Linie auf; Fläche hinter dem Text bis 85 %. Kein Poppen.
- **Für das Video selbst:** Effekt `mono` 1.0, dazu Kontrast und leichte `vignette`, `grain` 0.15, `g:kinobalken` über die ganze Länge.
- **Vorlagen für Motion Graphics:**
  - Titelkarten nacheinander: `g:vorspann`, große Zahl („3 Tage“), dann der Filmtitel mit `g:titel`; dazwischen 0,5 s Schwarz.
  - Sound: `riser` vor jedem Titel, `impact` beim Zusammenziehen, sonst Stille.

### Sport (`sport`)

Energie: rote Kästen, Großbuchstaben Oswald, harte Kanten.

- Stil: kasten, Großbuchstaben; Schriften Oswald / Oswald; Hauptfarbe #e63946, zweite #ffd60a
- **Bewegung:** Sehr schnell (Tempo 1,4): Kästen schlagen von der Seite ein, leichte Überschwinger, Zahlen zählen in 0,6 s; kurze Verweildauer (2–3 s).
- **Vorlagen für Motion Graphics:**
  - Score-/Statistik-Leiste: roter Kasten mit Name links, Zahl rechts, schlägt von links ein.
  - Highlight-Streifen: diagonaler Balken wischt über das Bild, Text darin.

### Magazin (`magazin`)

Redaktionelle Karten: helle Karte (Creme) mit dunkler Schrift, DM Serif Display und Montserrat.

- Stil: karte; Schriften DM Serif Display / Montserrat; Hauptfarbe #b5542f, zweite #2f6f73
- **Bewegung:** Weich (Tempo 1): Karten gleiten 40 px hoch und blenden ein, Text 0,15 s später; Akzentlinie in Terracotta zieht sich auf.
- **Vorlagen für Motion Graphics:**
  - Info-Karte: helle Karte mit Serifenüberschrift und zwei Zeilen Montserrat.
  - Fußnote/Quelle: kleine Karte unten links mit Pfeil nach oben.

### Handschrift (`handschrift`)

Persönlich: Handschrift (Caveat) in Gelb und Rosa, ohne Flächen, runde Formen.

- Stil: minimal; Schriften Caveat / Lora; Hauptfarbe #ffd166, zweite #ff8fab
- **Bewegung:** Federnd (Tempo 1): Text wippt leicht auf (Rotation ±2°), Linien werden von Hand gezeichnet (wackelige Kreise, Unterstreichungen); Pfeile zeichnen sich Stück für Stück.
- **Vorlagen für Motion Graphics:**
  - Kritzel-Kreis mit Beschriftung und Pfeil: Linie zeichnet sich mit leichtem Zittern.
  - Sprechblase aus Handschrift: runde Fläche, Text springt Wort für Wort auf.

### Pastell (`pastell`)

Freundlich: helle Pastellkarten mit sehr großer Rundung (40), Montserrat und Lora.

- Stil: karte; Schriften Montserrat / Lora; Hauptfarbe #9b7bff, zweite #5fdcb5
- **Bewegung:** Federnd und sanft (Tempo 0,95): Karten poppen mit weichem Überschwingen auf, Zahlen blenden ein; Farben Lila und Mint abwechseln.
- **Vorlagen für Motion Graphics:**
  - Tipp-Karte: Pastellkarte mit Icon-Kreis, Überschrift und einer Zeile.
  - Schritt-Anzeige: drei Kreise, die nacheinander aufpoppen und sich mit Linien verbinden.
