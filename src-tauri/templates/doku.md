---
name: doku
description: Ruhige Dokus, Reise- und Reportagevideos mit Sprecher, Atmo und Musik. Nutzen bei Doku, Reise, Reportage, Porträt, Erzählstimme.
---

# Doku / Reise

Ruhe und Klarheit. Der Schnitt dient der Erzählung, nicht dem Effekt.

## Schnitt

- Sprache zuerst: `transcribe`, `cut_pauses` nur für lange Pausen (über 0,8 s), Atem und kleine Pausen bleiben.
- Danach das Bild darüber (B-Roll auf V2 über dem Sprecher). Einstellungen 4 bis 10 s, Wechsel aus
  Totale, halbnah und Detail. Kein Bild wiederholen.
- Ton vor Bild: der Ton der nächsten Szene beginnt 0,5 bis 1 s vor dem Bildschnitt (Bild und Ton lösen,
  `detach_audio`, dann den Ton früher legen).
- Kapitel mit Markern kennzeichnen.

## Grafiken

- Neuer Ort: `g:ortsmarke` in den ersten 3 s der Szene, 4 s lang.
- Erste Nennung einer Person: `g:bauchbinde`. Zahlen: `g:zahl`, Vergleiche: `g:vergleich` oder `g:diagramm`,
  Aussagen: `g:zitat`. Immer im Video-Design des Projekts, sparsam.

## Ton

- **Atmo** (`search_library` category `atmo`) leise (0.15 bis 0.3) unter ganzen Szenen, damit es nie
  „hohl“ klingt. Zwischen Szenen die Atmo überblenden (`fade_in`/`fade_out` 1 s).
- **Musik** `ruhig` oder `melancholisch`, unter Sprache 0.15 bis 0.25 (`duck_music`), ohne Sprache bis 0.6.
  Am Ende ausblenden.
- Keine Effekt-Sounds für Übergänge, höchstens ein leises `whoosh` bei Zeitraffern.

## Look und Übergänge

- `temperature` leicht, `cinelook` höchstens 0.4, `vignette` 0.3. Gleiche Werte für alle Clips über eine
  Einstellungsebene.
- Standbilder und lange Einstellungen: langsamer Zoom (`set_keys` scale 1.0 → 1.06) oder Schwenk.
- Übergänge: meist harter Schnitt. `weiche-blende`, `film-blende` oder `abtauchen` nur zwischen Orten und
  Kapiteln, Länge 1 bis 1,5 s.

## Prüfen

Ohne Ton klingt nichts falsch, aber prüfe `view_frames` an Kapitelwechseln und dass Sprache und Atmo
nicht gleichzeitig laut sind (Pegel in `get_project`).
