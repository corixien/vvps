# Ausbaustufe 2

Mit dem Nutzer am 14.12.2026 abgestimmt. Grundsatz: lieber nachfragen als etwas falsch einbauen.
Funktionsumfang an Kdenlive messen, aber aufgeräumt bleiben. Keinen Kdenlive-/MLT-Code übernehmen
(GPL, dieses Repo ist Apache 2.0).

## Effekte und Keyframes

- Effekte-Panel rechts neben der Vorschau, je Wert eine Keyframe-Raute; Kurven je Wert in der
  Timeline aufklappbar. Position und Größe auch mit der Maus im Vorschaubild.
- Immer dabei, alles mit Keyframes: Position, Zoom, Drehung, Deckkraft, Zuschneiden, Lautstärke,
  Tempo (Speed-Ramps), Grundfarbe. Keyframe-Arten wie linear, weich, halten, Überschwingen.
- Pakete: Bild-Effekte (Weichzeichnen, Schärfen, Vignette, Schwarzweiß, Glühen, Verpixeln,
  Spiegeln, Wackeln); Greenscreen, Masken mit weicher Kante, Mischmodi; Farbräder/Kurven,
  Temperatur, LUTs (.cube); Ton (Rauschunterdrückung, Equalizer, Kompressor, Musik bei Sprache
  automatisch leiser).

## Whisper

- Offizielles `whisper-cli` (whisper.cpp) und Modelle in `~/.vvps`, in der App ladbar. Der
  FFmpeg-Filter `whisper` war im Test viel zu langsam. Standard ist small (auf dem Laptop etwa so
  lang wie das Material), large-v3-turbo-q5 ist wählbar (genauer, etwa fünfmal langsamer).
- Lange Stille wird vor der Erkennung entfernt und zurückgerechnet, sonst driften die Wortzeiten.
- Eigene Untertitelspur, Text direkt korrigierbar, ein Stil für alle (ruhig oder Wort für Wort),
  beim Export einbrennen oder als .srt.
- Pausen: erst als Vorschau in der Timeline markieren, Mindestlänge und Puffer einstellen,
  einzelne abwählen, dann schneiden (ein Rückgängig-Schritt).

## Bedienung

- Spuren hinzufügen, löschen, umbenennen, verschieben, sperren.
- Abspielleiste: Anfang, voriger Schnitt, Bild zurück, Play, Bild vor, nächster Schnitt, Ende,
  In/Out.
- Vorschau: Auflösung in Prozent der Ausgabe wählbar; Overlays (Drittelraster, Ränder,
  Mitte, Social-Media-Bedienelemente).
- Untere Zoomleiste mit zwei Anfassern wie in Premiere.
- Projektname oben per Doppelklick ändern; benennt Ordner und Datei um.
- Keine Browser-Popups: Eingaben, Rechtsklick-Menüs, Auswahllisten, Farbwähler im VVPS-Stil.
  Dateiauswahl bleibt das Windows-Fenster.

## Export

Dialog mit Vorlagen, Auflösung, Bildrate, Qualität, Format, Abschnitt (alles, In/Out, Auswahl),
Ton und Untertiteln. Heraus kommt, was angezeigt wird.

## Projekt und Start

- Projekt = Ordner mit `<Name>.vvps`, `medien/`, `exports/`, `grafiken/` und gesichertem Chat.
  Alte `project.vvps.json` wird übernommen.
- Import: am Ort lassen, in den Projektordner kopieren oder verschieben (Original löschen).
- Claude-Sitzung gehört fest zum Projekt und wird beim Öffnen fortgesetzt.
- Startseite (Klick aufs Logo): neu, öffnen, zuletzt benutzt, Textfeld „beschreib dein Video“,
  das ein Projekt anlegt und Claude mit dem Text startet.
- Claude in der App antwortet knapp.
