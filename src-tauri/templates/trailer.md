---
name: trailer
description: Trailer, Teaser und Cinematic-Videos mit Aufbau und Drop. Nutzen bei Trailer, Teaser, Cinematic, Filmlook, Ankündigung.
---

# Trailer / Cinematic

Ein Trailer erzählt keine Geschichte, er baut Spannung auf und löst sie auf. Länge: Teaser 20 bis 30 s,
Trailer 60 bis 90 s.

## Aufbau (an der Musik ausrichten)

1. **Auftakt (10 bis 20 %)**: ruhig, wenige Bilder, Atmo (`search_library` category `atmo`), Titelkarte
   `g:vorspann` („Ein Film von …“). Einstellungen 3 bis 5 s.
2. **Aufbau (50 bis 60 %)**: Einstellungen werden kürzer (4 s → 0,5 s). Ein `riser` aus der Bibliothek läuft
   auf den Drop zu und endet genau darauf. Dialog oder Sprache nur als kurze Schnipsel.
3. **Drop (ein Moment)**: 0,3 s Stille (Musik kurz raus), dann ein `impact` auf dem Titel oder dem stärksten
   Bild. Ab hier jeder Schnitt auf dem Takt, kurze Einstellungen, Tempo steigt.
4. **Abschluss**: Titelkarte (`g:vorspann` mit Titel und Datum, oder `g:glitch-titel` bei Thriller/Sci-Fi),
   Musik klingt aus, `fade_out` 2 bis 3 s.

## Musik und Takt

- Stimmungen `episch`, `spannend`, `duester`. Lautstärke 0.8 bis 1, weil keine Sprache darüberliegt.
- `detect_beats` auf dem Musikclip, dann an den Marken schneiden. Vor dem Drop auf jeden zweiten oder
  vierten Schlag, nach dem Drop auf jeden Schlag.

## Look

- Farbe: `cinelook` (0.6 bis 0.9), leichte `vignette`, `grain` 0.12 bis 0.2. Gilt für alles auf einmal mit
  einer Einstellungsebene (`add_clip` mit `media: "adjust"` über allen Spuren).
- Kinobalken: `g:kinobalken` über die ganze Länge (2,39:1). Titel dann zwischen die Balken setzen.
- Langsame Bewegung in langen Einstellungen: `set_keys` scale 1.0 → 1.08 über den Clip.

## Übergänge und Ton

- Meist harter Schnitt. Übergänge aus `list_transitions` Gruppe `kino` (`lichtleck`, `filmbrand`, `kino-schwarz`)
  nur an Szenenwechseln, höchstens alle 6 bis 8 Schnitte. `zoom-punch` oder `shake-cut` auf Treffern.
- Sound-Design: `whoosh` kurz vor Schnitten mit Bewegung, `impact` auf Treffern und dem Drop, `riser` vor
  dem Drop. Nicht jeden Schnitt vertonen.
- Quellenangaben nach dem Export nennen (`get_credits`).

## Prüfen

`view_frames` am Drop, an der Titelkarte und am Ende. Der Drop muss der größte Kontrast im Video sein.
