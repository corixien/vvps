# VVPS (Visual Video Production Suite)

Windows-Videoeditor, der für Claude als ersten Bediener gebaut ist: Claude Code läuft in einem
Terminal in der App und schneidet, der Mensch schaut live zu und kann alles auch selbst machen.

## Stack und Aufbau

Rust + Tauri 2 (Kern), React + TypeScript + Vite (Oberfläche), WebGL2-Compositor,
Mediabunny/WebCodecs, FFmpeg, xterm.js + portable-pty, eigener MCP-Server über HTTP (localhost).

- `src-tauri/src/commands.rs` – alle Schnittbefehle; `store.rs` – Speichern, Rückgängig
- `src-tauri/src/editor.rs` – laufender Editor (Import, Export, Whisper, Umbenennen);
  `tools.rs` – die MCP-Werkzeuge; `mcp.rs` – Protokoll und Werkzeugliste
- `src-tauri/src/web.rs` – derselbe Editor als Seite im Browser: HTTP auf 127.0.0.1 (Befehle `/api/<name>`, Ereignisse `/poll`,
  Dateien `/file`, Oberfläche, `/mcp`); `src/platform.ts` ist die einzige Stelle, die Tauri oder HTTP wählt
- `src-tauri/src/bridge.rs` – `vvps.exe --mcp`: MCP über stdin/stdout, so trägt man VVPS bei Claude ein (`claude mcp add vvps -- vvps.exe --mcp`).
  Werkzeugliste sofort, der Editor ohne Fenster startet erst beim ersten Werkzeugaufruf (abgelöst vom Aufrufer, Pipes nicht vererbt)
- `anim.rs` Keyframes, `captions.rs` Untertitel, `speech.rs` whisper.cpp, `audio.rs` Tonmischung,
  `beats.rs` Takterkennung, `sync.rs` Ton-Sync (gesondertes Mikro an Kameraton, Lautstärkeverlauf vergleichen), `track.rs` Bewegungsverfolgung (Vorlage per Kreuzkorrelation auf kleinen Graubildern; Masken, angeheftete Clips, Stabilisieren in `editor::track_motion`), `library.rs` Sound- und Musikbibliothek (Index, Messung, Suche, Openverse, Grundstock),
  `export.rs` Formate, `session.rs` Claude-Gespräch je Projekt
- `src-tauri/templates/` – CLAUDE.md und Skills, die in jedes Videoprojekt geschrieben werden
- `src-tauri/graphics/` – Grafik-Vorlagen; `graphics.rs` legt sie in jedes Projekt
- `src/engine/graphics.ts`, `graphicRuntime.js` – Grafiken im abgeschotteten Worker
- `src/engine/` – welche Clips sichtbar sind (`timeline.ts`), Bild (`compositor.ts`),
  Vorschau (`player.ts`), Export und Standbilder (`render.ts`)
- `src/ui/` – Oberfläche; alle Popups, Menüs und Regler aus `Popups.tsx`, `Menu.tsx`, `controls.tsx`
- `src/engine/designCore.js` – Video-Design: zeichnet alle Vorlagen-Grafiken, läuft im Worker und im
  Fenster (Editor `ui/DesignDialog.tsx`); Schriften in `src/assets/fonts` (OFL, je Ordner Lizenz)
- `src/shortcuts.ts` – alle Tastenkürzel (Standard und eigene), `ui/ShortcutsDialog.tsx`

## Befehle

- `npm run app` – App starten (`tauri dev`)
- `npx tauri build --no-bundle` – Release mit eingebetteter Oberfläche (ein plain `cargo build --release` lädt `localhost:1420`!)
- `npm run check` – Typprüfung, Vitest, Cargo-Tests
- `VVPS_PROJECT=<Ordner>` – diesen Projektordner öffnen (zum Testen)
- `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` – Fenster per CDP steuern

## Zwei Betriebsarten, ein Kern

- **Eigenständig:** Tauri-Fenster mit Claude Code im Terminal (`npm run app`, `vvps.exe`).
- **Im Chat:** `vvps.exe --headless` (kein Fenster) und die Oberfläche als Seite im Browser-Bereich von Claude Desktop;
  Claude arbeitet im normalen Chat über MCP, das Terminal wird nicht gezeigt. Skill `skills/vvps`, Installation `scripts/install.ps1`.
- Beide benutzen dieselben Befehle, Projektdateien und MCP-Werkzeuge. Die laufende Instanz schreibt `%USERPROFILE%\.vvps\server.json`
  (Port, fester Schlüssel aus `web.json`, URL); nur wer den üblichen Port 47800 bekommt, schreibt sie. Tests: `VVPS_WEB_PORT=0`.
- Jedes `app.emit` geht über `web::emit` (Fenster und Seiten), jede Bitte ans Fenster, etwas zu zeichnen (`view_frames`,
  Export), über `web::request`: sie geht an das Tauri-Fenster. Headless öffnet der Kern dafür selbst ein unsichtbares
  Zeichenfenster (Label `render`, außerhalb des Bildschirms, eigener WebView2-Ordner, ohne Drosselung, ohne Terminal;
  steht in `capabilities/default.json`), das nach 10 Minuten ohne Bedarf schließt. Browser-Seiten zeichnen nur, wenn
  sich das Zeichenfenster nicht öffnen lässt. Keiner da = sofort Fehler.
- Neue Tauri-Befehle gehören auch in `web::call` (die Liste in `main.rs` und dort gleich halten); in der Oberfläche nie direkt
  `@tauri-apps/*` importieren, nur `src/platform.ts`.
- Ein Projekt gehört einem Editor: `Store::open_claimed` hält es exklusiv (Sperrdatei in `%USERPROFILE%\.vvps\locks`).
  Ändert jemand die Projektdatei von außen, wird seine Fassung vor dem Überschreiben nach `.vvps/backups/von-aussen-*` kopiert.
- Export: Bild kommt aus dem Fenster/der Seite, der Ton wird erst zu `.vvps/mix.wav` gemischt und dann verbunden
  (`export::assemble`, beide Schritte mit `media::run_watched`: ohne Fortschritt 90 s = beendet und einmal neu).
  `editor::watch_export` beendet Exporte, deren Zeichner weg ist oder schweigt.

## Festgelegt

- Jede Änderung an der Timeline ist ein Befehl im Kern; Oberfläche und MCP rufen dieselben auf.
- Projektdatei `<Name>.vvps` ist lesbarer Text (Positionen in Bildern, Quellzeiten in Sekunden).
- Doppelt vorhanden und gleich zu halten: `anim.rs` und `keyframes.ts` (Rechnung, auch Bézier), `captions.rs` und
  `captions.ts` (Platzierung). `src/engine/effects.json` ist der gemeinsame Effekt-Katalog.
- Keine Browser-Popups oder `title=`: `ask`, `confirm`, `contextMenu` und `data-tip`.
- Nur ein WebGL-Kontext je Zweck; Standbilder teilen sich einen (sonst stirbt die Vorschau).
- Vorschau und Export nutzen denselben Compositor. Der Export rendert nur das Bild im Fenster,
  den Ton mischt FFmpeg (`audio.rs`).
- Übergänge: GLSL im gl-transitions-Format; Namen und Längen in `src/engine/transitions.json`.
- Video-Design (`project.design`, `set_design`): Vorlagen-Grafiken in `src-tauri/graphics/*.js` rufen
  nur `designed(…)`; die ersten Fassungen liegen in `graphics/v1` (unveränderte Dateien werden ersetzt).
- Grafiken: `graphic({ name, params, draw(ctx, t, p, info) })` auf Canvas 2D, kurze Bildseite 1080.
  Kein HTML/HyperFrames: Vorschau und Export müssen dasselbe Bild live zeichnen.
- Bibliothek: Audio liegt nur in `%USERPROFILE%\.vvps\library`, im Repo steht nur `src-tauri/library/manifest.json`
  (Adressen, Urheber, Lizenz). Nur CC0 und CC BY; nichts von Pixabay/gekauften Packs ins Manifest. Neue Einträge
  erst laden, messen (Qualität ≥ 70), prüfen, dann ins Manifest. Downloads brauchen die Erlaubnis des Nutzers.
- Keine Premiere-/After-Effects-Formate (`.prfpset`, `.mogrt`, `.prproj`).
- Keine Cloud, keine Konten, keine KI-Videogenerierung.
- Optimiert für i7-8650U mit Intel UHD 620 und 16 GB RAM, skaliert auf stärkere Rechner.

## Als Nächstes

Ins Bild zeichnen, mehr Übergänge und Sounds. Umfang an Kdenlive messen, bei
Unklarheit den Nutzer fragen (siehe `docs/PLAN.md`).

## Design

Oberfläche deutsch. Vorschau und Timeline links, Claude rechts. Werkzeuge in Ausklappmenüs.
Flach, ohne Farbverläufe, abgerundet, dezente Animationen. Terminal immer dunkel.
Hell: `#5B8FCE #AAC3E1 #1D4E89 #F3F6F9 #AAB4C2`. Dunkel: `#0F1620 #17202C #2A3747 #5B8FCE #F3F6F9`.

## Invarianten

- Das Repo ist öffentlich: nie Secrets, eigene Videos, Musik oder gekaufte Packs committen.
- Whisper und Modelle liegen in `%USERPROFILE%\.vvps`, nie im Repo.
- Grafik-Code nie im App-Fenster ausführen, nur im Worker ohne Netz und ohne Tauri.
- Fremde Shader, Bausteine und Schriften nur mit geprüfter Lizenz je Datei.
- Der MCP-Server hört nur auf 127.0.0.1, verlangt das Token und lehnt Anfragen mit `Origin` ab (auch `/mcp` in `web.rs`).
  Die Browser-Schnittstelle (`/api`, `/poll`, `/file`) verlangt dasselbe Token, prüft `Host` und erlaubt nur den eigenen `Origin`;
  Dateien liefert sie nur, die auch das Tauri-Fenster laden dürfte (Asset-Bereich).
