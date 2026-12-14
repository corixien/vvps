# VVPS (Visual Video Production Suite)

Windows-Videoeditor, der für Claude als ersten Bediener gebaut ist: Claude Code läuft in einem
Terminal in der App und schneidet, der Mensch schaut live zu und kann alles auch selbst machen.

## Stack

Rust + Tauri 2 (Kern), React + TypeScript + Vite (Oberfläche), WebGL2-Compositor (Vorschau und
Export), Mediabunny/WebCodecs, FFmpeg. Später: xterm.js, MCP-Server, whisper.cpp,
Grafiken im HyperFrames-Format.

## Befehle

- `npm run app` – App starten (`tauri dev`)
- `npm run check` – Typprüfung, Vitest, Cargo-Tests
- `npm run testmedia` – Testclips für die Messung erzeugen
- `VVPS_AUTOTEST=1` – Probe läuft allein, schreibt nach `probe-output/` und beendet sich

## Festgelegt

- Jede Funktion ist ein Befehl im Kern; Oberfläche und MCP rufen dieselben Befehle auf.
- Projektdatei ist lesbarer Text; Änderungen nur über Befehle (Rückgängig, Live-Anzeige).
- Vorschau und Export nutzen denselben Renderer.
- Übergänge: GLSL im gl-transitions-Format.
- Keine Premiere-/After-Effects-Formate (`.prfpset`, `.mogrt`, `.prproj`).
- Keine Cloud, keine Konten, keine KI-Videogenerierung.
- Optimiert für i7-8650U mit Intel UHD 620 und 16 GB RAM, skaliert auf stärkere Rechner.

## Design

Oberfläche deutsch. Vorschau und Timeline links, Claude rechts. Werkzeuge in Ausklappmenüs.
Flach, ohne Farbverläufe, abgerundet, dezente Animationen.
Hell: `#5B8FCE #AAC3E1 #1D4E89 #F3F6F9 #AAB4C2`. Dunkel: `#0F1620 #17202C #2A3747 #5B8FCE #F3F6F9`.

## Invarianten

- Das Repo ist öffentlich: nie Secrets, eigene Videos, Musik oder gekaufte Packs committen.
- Fremde Shader, Bausteine und Schriften nur mit geprüfter Lizenz je Datei.
