---
name: planung
description: Ein neues Video von der Beschreibung bis zur Schnittliste planen - Material sichten, festlegen was der Mensch wirklich will (Zweck, Name, Format, Stil), Storyboard, fehlende Aufnahmen, Grafiken und Musik. Nutzen bei jedem neuen Video, bei AUFTRAG.md, "plane", "Storyboard", "Drehbuch", "Konzept", "was fehlt noch".
---

# Planung

Bevor geschnitten wird, sollen der Mensch und du dasselbe Video im Kopf haben. Die Reihenfolge:
**sichten → festlegen → Storyboard → fehlt Material? → Grafiken und Musik → Schnittliste → schneiden.**
An den mit **OK** markierten Stellen wartest du auf die Zustimmung des Menschen. Kleine Wünsche an einem
laufenden Schnitt ("kürz den Anfang") brauchen keine Planung: direkt machen.

Wo es steht, siehst du an den Dateien im Projektordner: `AUFTRAG.md` (was der Mensch will),
`Storyboard.md`, `Aufnahmeskript.md`, `Grafiken.md`, `Schnittliste.md`. Jede trägt oben `Stand: <Datum>`.

## 1. Sichten

Erst ansehen, dann fragen: wer das Material kennt, fragt gezielt.

- Fehlende Dateien mit `import_media` holen (absolute Pfade).
- Jedes Video mit `view_media` an 4 bis 8 Stellen ansehen; Sprache mit `transcribe` und `get_transcript`
  lesen; getrennt aufgenommenen Ton mit `sync_audio` anlegen; Fotos von handschriftlichen Skripten abtippen.
- Materialliste (in `Storyboard.md`, Abschnitt Material): Kürzel | Datei | Länge | was passiert |
  gute Stellen (Sekunden) | Probleme (unscharf, verwackelt, dunkel, laut, kein Ton).
- Dann in drei bis sechs Sätzen sagen, was du gesehen hast und wie es zur Beschreibung passt.

## 2. Festlegen (OK)

Frag nur, was weder in der Beschreibung noch im Material steckt. Höchstens drei bis vier Fragen auf
einmal, jede mit einem Vorschlag, dem man einfach zustimmen kann ("Ich würde 60 Sekunden im Querformat
machen, Design Kino, ruhige Klaviermusik. Passt das?").

| Punkt | Warum es zählt |
|---|---|
| Wofür (Schule, YouTube, Bewerbung, Familie, Verein, Kunde)? | Ton, Länge, Pflichtteile |
| Wer schaut zu, was soll hängen bleiben? | Tempo, Erklärtiefe, die Kernaussage in einem Satz |
| Format und Länge | `set_project` (1920×1080, 1080×1920 …) |
| Name des Videos (schlag einen vor) | `rename_project` |
| Stil, Stimmung, Vorbild, Musikrichtung | Video-Design (`set_design`, Skill `video-design`), Schnitttempo |
| Vorgaben: Termin, Pflichtinhalte, Logo, Bewertungsbogen | was auf keinen Fall fehlen darf |
| Material kopieren oder liegen lassen (wenn es außerhalb liegt) | `import_media` mit `mode: "copy"` |

So fragst du:

- Ungenaue Wünsche übersetzt du in Entscheidungen und sagst sie zurück: "wie bei Netflix" heißt etwa
  dunkler Look, langsame Titel, Musik mit Aufbau.
- Such hinter dem Gesagten den Zweck: ein Schulprojekt hat meist einen Bewertungsbogen, eine Bewerbung
  eine Höchstlänge, ein Geburtstagsvideo Menschen, die vorkommen müssen.
- Namen, Fakten, Daten und Rechte rätst du nie.
- Will der Mensch etwas nicht entscheiden oder sagt "mach einfach", nimm einen guten Standard.

Spiegle das Ergebnis in drei bis fünf Sätzen ("So verstehe ich es: … Stimmt das?"). Nach dem OK:
unter `## Abgemacht` in `AUFTRAG.md` schreiben, dann Name, Format und Design setzen. Im VVPS-Fenster
ändert der Mensch den Namen selbst (oben auf den Projektnamen klicken); `rename_project` lehnt dort ab.

## 3. Storyboard (OK)

`Storyboard.md`. Hat der Mensch schon ein Drehbuch oder Storyboard, arbeitest du seins aus. Lies vorher
den Skill der Videoart (trailer, doku, vlog, shorts, erklaervideo, edit-montage).

1. **Kurzfassung:** drei bis fünf Sätze: Idee, Länge, Format, Stimmung, Video-Design.
2. **Material:** die Liste aus dem Sichten.
3. **Aufbau:** die Abschnitte mit ungefährem Zeitanteil.
4. **Shots** als Tabelle: Nr | Zeit von–bis | Bild | Ton und Sprache | Text und Grafik | Übergang | Quelle
   (Datei und Sekunden) | Zustand (kommt in Schritt 4).
5. **Offen:** was noch entschieden werden muss.

Zeig Kurzfassung und Shot-Tabelle im Chat (nicht die ganze Datei) und passe an, bis es stimmt.

## 4. Fehlt noch Material? (OK)

Gib jedem Shot einen Zustand und trag ihn in die Tabelle:

- **vorhanden:** liegt im Material (mit Datei und Sekunden);
- **aufnehmen:** Bild, Sprechtext, Geräusch oder Raumton muss noch aufgenommen werden;
- **ersetzen:** eine Grafik, ein Foto oder Text auf einer Fläche übernimmt die Stelle (Schritt 5).

Zeig, wie viele Shots in welchem Zustand sind, und lass es bestätigen. Meist ist es eine Mischung.

**Wenn etwas aufgenommen werden muss**, `Aufnahmeskript.md` nur für diese Teile: je Aufnahme was zu
sehen ist, Regieanweisung, genauer Text. Dazu kurz, wie man aufnimmt:

- Bild: Handy quer und ruhig (aufstützen), Licht von vorn, 3 s vorher und nachher laufen lassen,
  jede Einstellung zwei- bis dreimal.
- Sprache: 15 bis 20 cm vom Mikro in einem kleinen, weichen Raum (Jacken, Decke), WAV 48 kHz, je Zeile
  drei Takes mit 2 s Stille davor und danach, einmal 30 s Raumton.
- Feste Dateinamen, damit du sie zuordnen kannst (`03_buzzer_t1.mp4`, `c2_text_t1.wav`).

Bis das Material da ist, machst du mit Schritt 5 und allem weiter, was nicht davon abhängt. Kommen die
Dateien: `import_media`, sichten wie in Schritt 1, Zustände und Storyboard aktualisieren.

## 5. Grafiken, Bilder, Musik (OK)

Immer, unabhängig von Schritt 4. `Grafiken.md` mit allen Grafiken und Motion Graphics: Titel,
Bauchbinden, Erklärgrafiken, Karten, Zahlen, Zitate, Abspann, eigene Animationen, dazu die Shots mit
"ersetzen". Je Grafik: Nr | Zeit | Art | Text | Vorlage (`list_graphics`) oder Eigenbau (Skill `grafiken`) | Hinweis zum Stil.

- Alles im Video-Design des Projekts (Skill `video-design`), nicht jede Grafik eigen gestalten.
- Fotos und Bilder liefert der Mensch. VVPS erzeugt keine KI-Bilder oder -Videos; was gezeichnet
  werden kann (Formen, Diagramme, Symbole, Animationen), baust du als Grafik.
- Musik und Geräusche aus der Bibliothek (Skill `sound-musik`): Stimmung, zwei bis drei Kandidaten, Effekte.

Nach dem OK bauen: jede Grafik mit einem Standbild (`view_frames`) zeigen und abnehmen lassen; fehlende
Fotos beim Menschen anfragen.

## 6. Schnittliste

`Schnittliste.md`: die genaue Fassung des Storyboards. Je Clip: Datei, Quelle von–bis, Timeline von–bis,
Spur, Effekte, Übergang, Grafik mit Text, Ton und Lautstärke. Sie gilt vor dem Storyboard, wenn beide
sich widersprechen. Danach schneidest du nach ihr (Skill `schnitt` und der Skill der Videoart), zeigst
nach der Rohfassung drei bis vier Standbilder ("Stimmt die Richtung?") und hältst sie aktuell.

## Immer

- Ändert der Mensch die Richtung, erst Storyboard und Schnittliste anpassen, dann schneiden.
- Schreib oben in `Schnittliste.md`, was als Nächstes kommt: so weiß jede spätere Sitzung, wo es steht.
