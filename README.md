# VVPS – Visual Video Production Suite

Ein Windows-Videoeditor, in dem [Claude Code](https://claude.com/claude-code) das Video schneidet,
während man live zuschaut und jederzeit selbst eingreifen kann.

## Titel und Grafiken

Im Menü **Titel** liegen animierte Vorlagen (Titel, Bauchbinde, Untertitel Wort für Wort,
Stichpunkte, Balkendiagramm, Zahl, Markierung, Kapitel). Texte und Farben ändert man beim
ausgewählten Clip unter **Inhalt**. Claude kann eigene Grafiken schreiben. Jede ist eine kleine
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

## Was geht

- Videos, Bilder und Musik importieren (kleine Proxys für die Vorschau)
- Mehrere Spuren: schneiden, trimmen, verschieben, Lücken schließen, Tempo, Anmerkungen
- Größe, Position, Drehung, Deckkraft, Farbe, Lautstärke, Ein- und Ausblenden
- 12 eigene Übergänge
- Rückgängig und Wiederholen
- Export als MP4 (H.264 und AAC), quer, hochkant oder quadratisch
- Claude steuert alles über MCP, sieht Bilder des Materials und der fertigen Timeline und hat
  eigene Skills für Schnitt, Shorts, Montagen und Erklärvideos

## Noch nicht

Keyframes und Speed-Ramps, Titel und Grafiken, Sprache verstehen und Untertitel, Beat-Erkennung,
ins Bild zeichnen.

## Tasten

| Taste | Wirkung |
|---|---|
| Leertaste | Abspielen / Pause |
| S | An der Abspielposition teilen |
| Entf / Umschalt+Entf | Löschen / Löschen und Lücke schließen |
| M | Anmerkung für Claude |
| Strg+Z / Strg+Y | Rückgängig / Wiederholen |
| Pfeile (mit Umschalt) | Ein Bild (eine Sekunde) weiter |
| Strg+Mausrad | Timeline zoomen |

## Entwickeln

```powershell
npm run check
```

## Lizenz

[Apache 2.0](LICENSE). Videos, Musik und gekaufte Effekt-Packs gehören nicht in dieses Repository.
