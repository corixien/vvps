# VVPS – Visual Video Production Suite

Ein Windows-Videoeditor, in dem [Claude Code](https://claude.com/claude-code) das Video schneidet,
während man live zuschaut und jederzeit selbst eingreifen kann.

**Stand:** Meilenstein 1 von 6 – eine Probe, die die eigenen Übergänge zeigt und misst, was Vorschau
und Export auf dem Rechner leisten. Schneiden kann die App noch nicht.

## Starten

Voraussetzungen: Windows 10/11 mit WebView2, [Rust](https://rustup.rs) mit den MSVC-Build-Tools,
Node.js 22 oder neuer, FFmpeg im `PATH`.

```powershell
npm install
npm run testmedia   # erzeugt die Testclips für die Messung
npm run app
```

Prüfen (Typen, Tests, Rust-Tests):

```powershell
npm run check
```

## Übergänge

12 eigene Shader in [`src/engine/transitions.ts`](src/engine/transitions.ts):

| Ruhig | Edit |
|---|---|
| Weiche Blende, Abtauchen, Weicher Wisch, Unschärfe-Blende, Schieben, Sanfter Zoom | Reißschwenk, Zoom-Punch, Dreh-Zoom, Glitch, Shake-Cut, Blitz |

Die Schnittstelle entspricht [gl-transitions](https://github.com/gl-transitions/gl-transitions).

## Geplant

1. Probe: Übergänge und Vorschau-Tempo ✔
2. Kern: Import, Timeline, Vorschau, Schnitt, Rückgängig, Export
3. Claude: Terminal in der App, MCP-Server, Skills, Änderungen live sichtbar
4. Übergänge, Titel und Grafiken
5. Sprache verstehen und auf den Beat schneiden
6. Anmerkungen, restliche Handwerkzeuge, Feinschliff

## Lizenz

[Apache 2.0](LICENSE). Videos, Musik und gekaufte Effekt-Packs gehören nicht in dieses Repository.
