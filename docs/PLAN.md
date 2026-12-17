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

## Runde 3 (15.12.2026)

Mit dem Nutzer abgestimmt:

- **Übergänge**: Eigenschaft des Schnitts, als Block auf dem Schnitt; Kanten ziehen die Länge,
  Klick öffnet die Einstellungen, „+“ an Schnitten ohne Übergang. Verschiebt nie Clips.
- **Video Design**: ein Design je Projekt (`set_design`, rückgängig machbar), zehn mitgelieferte,
  eigene Designs im Browserspeicher der App. Komplett frei: Farben, Schriften, Formen, Bewegung,
  Teile im Bild ziehen, hinzufügen, löschen. Zeichnen übernimmt `designCore.js` (Fenster und
  Worker, dieselbe Datei). Schriften: zehn freie (OFL) aus google/fonts, Lizenz je Ordner.
- **Kurven-Editor** unter der Vorschau, Bézier-Griffe je Keyframe (`bezier`).
- Zusätze: Spurhöhe, helles Design, Pegel und Solo, Verlauf und Sicherungen.
- Noch offen: eigene Designs als Dateien in `%USERPROFILE%\.vvps` (jetzt im Browserspeicher).

## Runde 4 (15.12.2026)

- **Übergänge** neu (mit dem Nutzer abgestimmt): Eingang und Ausgang je Clip, ein Übergang je
  Schnitt für beide Clips, Lage -1 bis 1 vor/hinter dem Schnitt (Regler und Ziehen), beim
  Wegschieben behält jeder Clip seine Hälfte und blendet gegen Schwarz bzw. das Bild darunter.
- Menü Titel heißt **Grafik** und hat Formen; eigene Grafiken getrennt, löschbar (`delete_graphic`).
- Video-Design für Claude: `design` und `notes` in `get_project`, Skill `video-design`, `set_design`
  mit `preset`, Hinweis `design_geaendert` einmal nach einer Änderung (Zustand in
  `.vvps/design-told.txt`). Die zehn Designs liegen in `src/engine/designs.json`.
- Clipfarben und Namen (`set_label`), Spurregler im Spurkopf, Spurhöhe je Spur (`set_track height`),
  Spurkopfbreite ziehbar, Tonwellen mit Durchschnitt und feinerem Zoom, Bilder je 0,5 s.

## Runde 5 (15.12.2026)

- Handles im Bild umschließen den sichtbaren Inhalt einer Grafik (`engine/bounds.ts` misst ihn aus drei
  Bildern), Skalieren und Drehen um die Mitte der Box.
- Formen: Randecken wirken (rund, spitz, abgeschrägt, Größe = Eckengröße); `graphics/v1/form.js` ist die erste
  Fassung, die ersetzt wird, wenn der Nutzer sie nicht verändert hat.
- Grafiken bringen Ein- und Ausblendung mit; ein Übergang ersetzt sie (`_ein`/`_aus` = 0 in den params, vom Kern
  gesetzt), `transition: null` bringt sie zurück.
- Übergangsblöcke hell mit dunklem Rand, damit sie auch auf blauen Grafikclips auffallen.
- Tonwelle `.peaks4`: kleinster und größter Wert je 2 ms, in dB (−60 bis 0) mit Vorzeichen kodiert.
- Spurhöhe wird an der oberen und unteren Kante des Spurkopfs gezogen (oben schiebt die Spuren darüber weg, unten die darunter); Tastenkürzel-Knopf in der Kopfzeile.
- Im Vorschaubild gewinnt der oberste Clip an der Klickstelle, auch gegenüber dem gewählten (z. B. Hintergrund unter einer Form).
- Tastenkürzel-Suche unscharf (`src/fuzzy.ts`: Umlaute, Tippfehler, Wortteile, Aliase); Mausgesten mit Taste stehen in `GESTURES` und im Dialog. Alt+Mausrad ändert die Spurgröße.
- Nach dem Loslassen eines Zugs bleibt der Entwurf stehen, bis der neue Stand im Fenster ist (`run` wartet auf `state`); Züge werden vom Anfangswert aus gezeichnet. Kein Zurückspringen mehr.

## Testrunde mit fünf Testern (16.12.2026)

Berichte in `docs/reviews/`. Behoben: lange Menüs ragten aus dem Fenster, Vorschau 0 px bei kleinem
Fenster, Ducking ab Clip-Anfang, Stummel nach „Pausen schneiden“, lange Titelwörter abgeschnitten,
kein Einrasten beim Ablegen aus der Medienliste, Spurhintergründe und Lineal beim Zoomen,
Lautstärkeregler unter dem Höhen-Griff, `add_clip` in Claudes Anleitung als Werkzeug beschrieben.
Wünsche aus den Berichten sind noch zu entscheiden.

## Festgelegt nach der Testrunde (16.12.2026)

Gebaut wird in Etappen, je ein Commit; danach Bibliothek (Sounds, Musik, Vorlagen), mehr Animationen und
Übergänge, dann das Gespräch übers Training an Videos.

1. Timeline: Klick auf einen Clip versetzt die Abspielposition nicht mehr; Ton landet auf freier Tonspur an der
   Abspielposition; der Verlauf nennt, was geändert wurde. Titel: weicher Schatten nur hinter der Schrift statt
   Abdunkelung des ganzen Bilds. LUT-Datei auswählen statt tippen; kleine Hochformat-Größen und In/Out im
   Export; Meldungen verschwinden von selbst.
2. Größe skaliert um die Mitte der Grafik; Titel und Bauchbinde passen zu 9:16; Hereinfliegen von rechts und
   oben, Ausfliegen. Ducking mit Stärke und mehreren Sprachspuren; Suchen/Ersetzen in Untertiteln;
   Spracherkennung mit Laufzeit und Abbrechen.
3. In/Out herausschneiden (mit und ohne Nachrücken), Kürzen bis zur Abspielposition mit Q und W, Bild und Ton
   verknüpft wie in Premiere (zusammen verschieben und löschen, mit Alt nur eine Seite).
4. Beat-Erkennung: Striche auf dem Musikclip, Einrasten darauf, Raster-Start verschiebbar, Werkzeug für Claude.
5. Einstellungsebene: ein Clip, dessen Effekte für alles darunter gelten.
6. Claude-Chat: Statuszeile mit Stopp, Schnellaktionen (legen Text ins Feld), „Auswahl“ und „Bild an Claude“,
   Bilder per Strg+V, breiteres Terminal, Änderungen in Klartext.

Stand 16.12.2026: 1 bis 6 sind gebaut. Eine Einstellungsebene ist ein Clip mit dem Medium `adjust`
(`MediaKind::Adjustment`), das Beat-Raster liegt als `beats` je Medium in der Projektdatei.

## Bibliothek, Übergänge, Grafiken (17.12.2026)

Entschieden: freie Quellen mit strenger Qualitätsprüfung, Lizenzen CC0 und CC BY (Namensnennung beim Export),
Stile Kurzvideo, Erklärvideo, Trailer, Doku; Sound zu Übergängen abschaltbar.

- Bibliothek in `%USERPROFILE%\.vvps\library` (`library.rs`): `index.json` mit Art, Stimmung, Dauer, Lautheit,
  Spitze, Lautstärke-Vorschlag, Lizenz, Quelle, Qualität 0 bis 100 und Bewertung. Nennung steht je Datei und am Medium
  im Projekt (`credit`); der Export legt `<Video>-Quellen.txt` daneben.
- Grundstock: `src-tauri/library/manifest.json` (nur Verzeichnis: Download-Adresse, Urheber, Lizenz, Größe). 151
  CC0-Effekte (Freesound über Openverse) und 30 Stücke von Kevin MacLeod (incompetech.com, CC BY 4.0). Von rund 300
  Effekten und 36 Stücken blieben die übrig, die Messung und die Prüfung durch Subagenten (Passung, Marken, Sprache,
  Doppelte, Pausen im Stück) bestanden haben. Gehört wird nichts: die Bewertung des Menschen sortiert nach.
- Nicht aufgenommen: Pixabay (Lizenz erlaubt keine Weitergabe, keine offizielle Audio-Schnittstelle; per Hand in
  `eigene/`), FreePD (geschlossen), VideoEditingSFX (fragwürdige Herkunft).
- 21 neue Übergänge (Gruppen Ruhig, Edit, Kino, Formen), alle selbst geschrieben; `sound` je Übergang nennt die
  passende Sound-Kategorie.
- 12 neue Grafik-Vorlagen: Hook-Text, Fortschrittsbalken, Folgen-Knopf, Sticker, Sprechblase, Zitat, Vergleich,
  Ortsmarke, Kinobalken, Abspann, Glitch-Titel, Trailer-Karte. Neue Zeichenmittel: `progress`, `rot`/`wobble`,
  `glitch`, Animation `scroll`.
- 6 neue Effekte (Lichtleck, Scanlines, Linsenfehler, Takt-Puls, Kinolook, Wellen) und mehr Bewegungen im Menü
  Animation (Zoom-Puls, Handkamera, Hereindrehen, Herunterfallen, Hereinzoomen, Wegdrehen, Hinauszoomen).
- Als Nächstes: das Gespräch übers Training an Videos, Trailern und Filmen.

## Trailer-Design und Animationen je Design (17.12.2026)

- Neues Design `trailer`: Schwarz-Weiß, Playfair Display und Oswald in Großbuchstaben, Tempo 0,6.
- Jedes Design kann eigene Animationen mitbringen: `motion.anims` in `designs.json` ändert Elemente je
  „Vorlage.Element“ (Animation, Buchstabenabstand, `reveal`). Neue Animationsarten: `focus` (aus der
  Unschärfe), `spread` (Buchstaben ziehen zusammen), `flicker`, `rise` (hinter einer Linie aufsteigen),
  `swing`; Text kann mit `reveal: "chars"` getippt werden. Alle zehn älteren Designs haben jetzt eigene.

