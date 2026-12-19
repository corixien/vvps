# VVPS – Visual Video Production Suite

Ein Windows-Videoeditor, in dem [Claude Code](https://claude.com/claude-code) das Video schneidet,
während man live zuschaut und jederzeit selbst eingreifen kann.

## Titel und Grafiken

Im Menü **Grafik** liegen animierte Vorlagen (Titel, Bauchbinde, Untertitel Wort für Wort,
Stichpunkte, Balkendiagramm, Zahl, Markierung, Kapitel) und Formen (Rechteck, Kreis, Dreieck, Raute,
Stern, Pfeil, Linie) mit Füll- und Randfarbe, Randdicke, Randart und Ecken (rund, spitz, abgeschrägt). Eigene Grafiken aus dem Projekt
stehen getrennt darunter und lassen sich dort löschen. Texte ändert man beim ausgewählten Clip
unter **Inhalt**. Das Aussehen aller Vorlagen zusammen (Farben, Schriften, Formen, Bewegung) steht
im Menü **Video Design**: elf fertige Designs (darunter ein schwarz-weißer Hollywood-Trailer), jedes mit eigenen Animationen für Titel, Bauchbinde und Zahl (aufsteigen, scharfstellen, flackern, tippen, einschwingen), dazu ein Editor, in dem man Teile im Bild
verschiebt, vergrößert, ergänzt und entfernt und eigene Designs speichert. Die mitgelieferten
Schriften sind frei lizenziert (`src/assets/fonts/README.md`). Claude benutzt für alles, was er zeichnet, das gewählte Design und fragt nach, wenn du es geändert hast und eigene Motion Graphics im Projekt liegen (Skill `video-design` mit Vorlagen je Design). Claude kann eigene Grafiken schreiben. Jede ist eine kleine
JavaScript-Datei in `grafiken/` im Projektordner und läuft abgeschottet, ohne Zugriff auf App
oder Netz.

## Starten

Voraussetzungen: Windows 10/11 mit WebView2, [Rust](https://rustup.rs) mit den MSVC-Build-Tools,
Node.js 22 oder neuer, FFmpeg und `claude` im `PATH`.

```powershell
npm install
npm run app
```

Beim ersten Start fragt Claude Code im Terminal rechts einmal, ob du dem Projektordner vertraust.
Projekte liegen unter `Videos\VVPS`, Exporte im Unterordner `exports` des Projekts.

### Im Chat statt im Terminal

VVPS läuft auch ohne eigenes Fenster (`vvps.exe --headless`). Die Oberfläche ist dann eine Seite im
Browser-Bereich von Claude Desktop, Claude arbeitet im normalen Chat und bedient den Editor über
dieselben MCP-Werkzeuge; Terminal und Claude-Panel fehlen in der Seite. Eine Instanz kann beides
gleichzeitig bedienen: läuft das Fenster, öffnet man dieselbe Adresse (Werkzeug `ui_url`) im Browser.

```powershell
npx tauri build --no-bundle          # baut das Programm mit eingebetteter Oberfläche
powershell -File scripts\install.ps1  # installiert es, den Dateityp .vvps und den Skill "vvps" für Claude
```

Danach genügt im Chat „schneide mit VVPS …“: der Skill startet den Kern, verbindet die Werkzeuge
(einmalig, mit Rückfrage) und öffnet die Seite. Bild und Export
zeichnet ein unsichtbares Fenster des Kerns, der Tab darf im Hintergrund liegen. Ein Projekt gehört immer nur einem Editor (zweites Öffnen wird abgelehnt).

## Was geht

**Schneiden**
- Beliebig viele Video- und Tonspuren (benennen, verschieben, sperren, stumm, solo, ausblenden),
  Spurhöhe klein, mittel oder groß; Bilder (zwei je Sekunde) und Tonwellen (Spitzen und Durchschnitt,
  Mono oder Stereo, bis auf 2 ms genau, beim tiefen Zoom weich gezeichnet) in den Clips
- Werkzeugleiste links der Timeline; Magnet an oder aus (Alt dreht ihn beim Ziehen um)
- Gruppen: Clips gemeinsam wählen, verschieben und kopieren
- In- und Out-Punkt in der Timeline ziehen und wieder entfernen; Marker verschieben und ändern
- Übergänge: jeder Clip hat Eingang und Ausgang; am Schnitt ist es derselbe Block für beide Clips.
  Kanten ziehen für die Länge, der Block lässt sich vor oder hinter den Schnitt schieben; schiebt man
  einen Clip weg, behält jeder seine Hälfte
- Clipfarben und eigene Namen (Rechtsklick oder Clip-Eigenschaften)
- Spurköpfe: Lautstärke-Regler, Höhe je Spur (obere Kante nach oben, untere nach unten ziehen; die Nachbarspuren rücken weg) und Breite ziehbar
- Grafiken haben im Bild einen Rahmen um das, was sie wirklich zeichnen (nicht um das ganze Bild); sie bringen ihre
  eigene Animation mit, ein Übergang ersetzt sie (im Clip-Panel unter „Übergänge“ wählbar)
- Tastenkürzel: Tastatur-Symbol oben rechts neben „Exportieren“ (auch Ansicht → Tastenkürzel); die Suche findet auch ungefähre Wörter („zomen“, „schneiden“) und listet Mausgesten mit Taste (Strg/Umschalt/Alt + Ziehen, Mausrad)
- Klick in die Timeline setzt die Abspielposition
- Verlauf im Menü Bearbeiten (beliebig weit zurückspringen), automatische Sicherungen in
  `.vvps/backups`
- Auswahl mehrerer Clips, Klinge, Kopieren und Einfügen, Trimmen mit oder ohne Nachrücken,
  Schnitt verschieben, Standbild, rückwärts
- Untere Leiste zum Scrollen; an ihren Enden ziehen ändert den Zoom
- Mit `Q`/`W` Anfang oder Ende bis zur Abspielposition kürzen und nachrücken; den mit I/O markierten
  Bereich mit `X` herausschneiden oder mit `Alt+X` leeren
- Bild und abgetrennter Ton bleiben verknüpft (zusammen wählen, schieben, trimmen, löschen); mit Alt
  nur eine Seite, für J- und L-Cuts

**Bild und Animation**
- Keyframes für Position, Größe, Drehung, Deckkraft, Zuschneiden, Farbe, Lautstärke und Tempo,
  mit Kurven-Editor unter der Vorschau (Bézier-Griffe, Vorgaben); Größe und Position auch mit
  der Maus im Vorschaubild
- Fertige Bewegungen (Zoom rein/raus, Schwenk, Punch-in, Hereinfliegen) und Tempo-Rampen
- Effekte: Weichzeichnen, Schärfen, Vignette, Glühen, Verpixeln, Wackeln, Greenscreen, Masken,
  Farbräder, Kurven, Farb-Looks (`.cube`) und mehr, dazu Mischmodi
- 12 eigene Übergänge, animierte Titel und Grafiken
- Einstellungsebene (Menü Grafik): ihre Farbe und Effekte gelten für alles, was darunter liegt

**Ton und Sprache**
- Rauschen entfernen, Equalizer, Kompressor, Echo, Lautheit; Musik bei Sprache automatisch leiser
- Untertitel mit [whisper.cpp](https://github.com/ggml-org/whisper.cpp), in vielen Sprachen,
  alles auf dem eigenen Rechner (einmaliger Download in der App, etwa 500 MB)
- Sprechpausen finden, in der Timeline ansehen, dann schneiden
- Takt einer Musik erkennen (Rechtsklick auf den Clip): Striche auf den Schlägen, Schnitte rasten ein,
  Tempo halbieren oder verdoppeln, Raster an die Abspielposition legen
- Untertitel durchsuchen und ersetzen; Spracherkennung lässt sich abbrechen
- **Bibliothek (Tab „Sounds“)**: sortierte Sounds und Musik in `%USERPROFILE%\.vvps\library`
  (`sfx/<Art>/`, `musik/<Stimmung>/`, `eigene/`), jede Datei so benannt, dass man sie erkennt, gemessen
  (Lautstärke, Übersteuerung, Stille) und mit Lizenz im Index. Suche auf Deutsch und Englisch, Anhören,
  Daumen hoch/runter, Ziehen auf die Timeline, „Im Netz suchen“ (Openverse, nur CC0 und CC BY).
  „Grundstock laden“ holt rund 180 geprüfte Dateien (CC0-Effekte von Freesound, Musik von Kevin MacLeod,
  CC BY) von den Seiten ihrer Urheber, etwa 210 MB. Die Dateien liegen nie im Repo. Eigene Dateien (auch
  von Pixabay) einfach in `eigene/` legen. CC-BY-Stücke schreiben beim Export eine `<Video>-Quellen.txt`.
  Claude nutzt `search_library`, `use_library`, `find_online_sounds`, `fetch_online_sound`, `get_credits`.
- Übergänge mit Sound: Im Menü Übergänge legt „Passenden Sound mitlegen“ den passenden Effekt dazu

**Vorschau und Export**
- Vorschau in wählbarer Auflösung, Hilfslinien, Social-Media-Ränder, Ausschnitte, Vollbild
  (mit Beenden-Knopf, ohne Anfasser), Pegelanzeige links und rechts
- App hell, dunkel oder wie Windows
- Export mit Vorlagen: MP4 (H.264/H.265), WebM, ProRes, GIF, MP3, WAV; ganzes Video, Bereich oder
  Auswahl; anderes Seitenverhältnis zugeschnitten, mit Balken oder unscharfem Rand; Untertitel im
  Bild oder als `.srt`

**Claude**
- Steuert alles über MCP und sieht Bilder des Materials und der fertigen Timeline
- Das Gespräch gehört zum Projekt und wird beim Öffnen fortgesetzt
- Statuszeile mit Stopp; Vorschläge, ausgewählte Clips und das aktuelle Bild landen im Eingabefeld,
  ohne gesendet zu werden; Bilder aus der Zwischenablage mit Strg+V; Panel auf halbe Breite stellbar
- Startseite (Klick aufs Logo): Video beschreiben, Dateien dazugeben, Claude richtet das Projekt ein

## Projekte

Ein Projekt ist ein Ordner mit der Datei `<Name>.vvps` (lesbarer Text). Beim Import bleiben
Dateien am Ursprungsort oder werden in `medien/` kopiert oder verschoben. Klick auf den
Namen oben benennt Projekt, Datei und Ordner um.

## Noch nicht

Ins Bild zeichnen, Zeitleisten ineinander verschachteln, Bildstabilisierung und
Bewegungsverfolgung.

## Tasten

| Taste | Wirkung |
|---|---|
| Leertaste, J / K / L | Abspielen, rückwärts / Halt / vorwärts |
| Pfeile links, rechts (mit Umschalt) | Ein Bild (eine Sekunde) |
| Pfeile hoch, runter | Voriger / nächster Schnitt |
| I / O | Bereich setzen |
| S, C, V | Teilen, Klinge, Auswahl |
| Entf / Umschalt+Entf | Löschen / Löschen und Lücke schließen |
| Strg+C, X, V, D | Kopieren, Ausschneiden, Einfügen, Duplizieren |
| M | Anmerkung für Claude |
| Strg+Z / Strg+Y | Rückgängig / Wiederholen |
| Strg+Mausrad, Umschalt+Z | Timeline zoomen, alles zeigen |
| Alt+Mausrad | Spuren höher oder niedriger (Höhe zoomen) |

Alle Tasten stehen in der App unter **Ansicht › Tastenkürzel**. Dort lässt sich fast jede Aktion
belegen (auch mehrfach), mit Suche nach Name oder Taste und einer Warnung bei Doppelbelegung.

## Entwickeln

```powershell
npm run check
```

## Lizenz

[Apache 2.0](LICENSE). Videos, Musik und gekaufte Effekt-Packs gehören nicht in dieses Repository.
