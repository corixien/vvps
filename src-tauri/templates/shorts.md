---
name: shorts
description: Hochkant-Videos für Shorts, Reels und TikTok. Nutzen bei 9:16, "Short", "Reel" oder "TikTok".
---

# Hochkant

- Format zuerst: `set_project` mit width 1080, height 1920.
- Querformat-Material füllt das Bild (`fit: cover`). Sitzt das Wichtige nicht in der Mitte, mit `x`
  verschieben und mit `view_frames` prüfen.
- Länge 15 bis 45 Sekunden. Kein Vorspann, der erste Schnitt spätestens nach zwei Sekunden.
- Einstellungen 1 bis 3 Sekunden. Zur Abwechslung bei längeren Stellen teilen und jeden zweiten Teil
  mit `scale` 1.15 heranholen.
- Übergänge aus der Gruppe `edit` (`zoom-punch`, `reissschwenk`, `rgb-schub`, `verpixeln`), höchstens an
  zwei bis drei Höhepunkten.

## Hook und Aufbau

- Sekunde 0 bis 2 entscheidet: stärkstes Bild zuerst, dazu `g:hook` (ein Satz, der neugierig macht).
  Nichts erklären, was man gleich sieht.
- Ende: `g:folgen` in den letzten 3 Sekunden. Ein Ende, das zum Anfang zurückführt, lässt das Video
  im Kreis laufen.
- Untertitel immer: `g:wort-fuer-wort` oder Menü Untertitel, innerhalb der Sicherheitsränder
  (unten 20 %, oben 12 % bleiben frei: dort liegen die Knöpfe der Apps).

## Takt und Ton

- Musik `energisch` oder `froehlich`, unter Sprache 0.2 bis 0.3 (`duck_music`). `detect_beats`, dann auf den
  Takt schneiden. Der Effekt `pulse` (Takt-Puls) mit dem BPM der Musik lässt das Bild mitschlagen.
- Einblendungen bekommen einen kurzen Sound (`pop`, `klick`, `whoosh` aus der Bibliothek), leise.
- Quellenangaben (CC BY) in die Beschreibung (`get_credits`).

## Sticker und Zusatz

- `g:sticker` für Emojis, `g:fortschritt` als dünner Balken oben bei längeren Shorts, `g:sprechblase` und
  `g:vergleich` für Aussagen. Höchstens eine Grafik gleichzeitig.
