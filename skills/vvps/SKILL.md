---
name: vvps
description: Videoeditor VVPS im Browser-Bereich von Claude Desktop starten und per MCP schneiden. Benutzen, wenn der Mensch ein Video schneiden, an einem VVPS-Projekt weiterarbeiten oder VVPS im Chat nutzen will ("schneide", "Video bearbeiten", "VVPS", "Trailer", "Reel").
---

# VVPS im Chat

VVPS ist ein Videoeditor, dessen Kern (Rust) Claude über MCP bedient. Die Oberfläche ist entweder das
eigene VVPS-Fenster (mit Claude im Terminal) **oder eine Seite im Browser-Bereich** von Claude Desktop.
Hier arbeitest du im normalen Chat und der Mensch sieht die Seite daneben. Beides benutzt denselben
Kern, dieselben Projektdateien und dieselben Werkzeuge.

Der Kern schreibt, solange er läuft, die Datei `%USERPROFILE%\.vvps\server.json`:
`pid`, `port`, `token`, `url` (mit Schlüssel, zum Öffnen), `mcp` (Adresse der Werkzeuge), `exe`.

## 1. Läuft VVPS schon?

```powershell
$f = Join-Path $env:USERPROFILE '.vvps\server.json'
if (Test-Path $f) { $s = Get-Content $f -Raw | ConvertFrom-Json
  try { Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$($s.port)/api/ping" -Headers @{ 'x-vvps-token' = $s.token } -Body '{}' -ContentType 'application/json' } catch { 'läuft nicht' } } else { 'läuft nicht' }
```

Läuft es (auch als normales VVPS-Fenster), benutze genau diese Instanz weiter: nichts neu starten.
Zwei Instanzen auf demselben Projekt gibt es nicht, die zweite wird abgelehnt.

## 2. Starten ohne Fenster

Nur wenn es nicht läuft. Projekt ist ein Ordner oder eine `.vvps`-Datei; ohne Angabe das zuletzt
benutzte (gibt es keins, legt VVPS „Mein erstes Projekt“ an).

```powershell
Start-Process "$env:LOCALAPPDATA\Programs\VVPS\vvps.exe" -ArgumentList '--headless'   # oder: '--headless','C:\Pfad\zum\Projekt'
```

Dann bis zu 20 Sekunden auf `server.json` warten (alle 500 ms nachsehen). Gibt es die `vvps.exe` dort
nicht, ist VVPS nicht installiert: dem Menschen sagen, er soll im VVPS-Ordner
`powershell -File scripts\install.ps1` ausführen (das baut nichts, es installiert das gebaute
Programm und diesen Skill) oder `npm run app` für das Fenster benutzen.

## 3. Werkzeuge verbinden (einmalig)

Sind keine Werkzeuge `vvps` (z. B. `mcp__vvps__get_project`) da, den Kern als MCP-Server eintragen.
Die Adresse und der Schlüssel bleiben von Start zu Start gleich, es ist also nur einmal nötig.
Das ändert die Claude-Einstellungen des Menschen: **vorher fragen**.

```powershell
claude mcp add --scope user --transport http vvps <mcp aus server.json> --header "Authorization: Bearer <token aus server.json>"
```

Danach muss die Sitzung die Werkzeuge neu laden (`/mcp` → vvps verbinden, sonst neue Sitzung).
Den Schlüssel nicht in den Chat schreiben.

## 4. Oberfläche im Browser-Bereich öffnen

Die `url` aus `server.json` (endet auf `#t=…`) im Browser-Bereich öffnen (`preview_start` mit `url`,
oder `navigate`). Der Schlüssel steckt im Teil nach `#`, die Seite nimmt ihn und blendet ihn aus.
Die Seite ist nur zum Zuschauen und Eingreifen. Bilder (`view_frames`) und Exporte zeichnet ohne
eigenes Fenster ein unsichtbares Zeichenfenster des Kerns (`get_project` meldet dann `oberflaeche`
= `fenster`). Die Seite darf also im Hintergrund liegen oder ganz geschlossen sein; auch ohne sie
funktionieren Schneiden, `view_frames` und Export. Das Zeichenfenster öffnet sich beim ersten Bedarf
(einige Sekunden) und schließt sich nach 10 Minuten ohne Bedarf.

## 5. Arbeiten

1. `read_guide` aufrufen: Projektanleitung und Liste der Skills (schnitt, trailer, doku, vlog,
   shorts, erklaervideo, edit-montage, sound-musik, grafiken, video-design). Den passenden Skill mit
   `read_guide` und `name` lesen, **bevor** du die Art Arbeit beginnst. Du arbeitest nicht im
   Projektordner, deshalb liest Claude sie nicht von allein.
2. `get_project`, dann mit `edit` schneiden, mit `view_frames` das Ergebnis ansehen. Jede Änderung
   ist ein Rückgängig-Schritt, der Mensch sieht sie sofort und kann selbst eingreifen.
3. Projekte: `list_projects`, `open_project`, `new_project`. Dateien importieren mit `import_media`
   (absolute Pfade).
4. Antworte kurz: was geändert wurde und wo man es sieht. Der Chat ist die einzige Stimme, in der
   Seite gibt es kein Terminal.
5. Die `.vvps`-Projektdatei nie direkt bearbeiten.

## 6. Export

`export` starten, mit `export_status` beobachten. Bild und Ton
werden in zwei Schritten gebaut; bleibt ein Schritt hängen, versucht VVPS ihn einmal erneut und
meldet sonst einen Fehler. Der Mensch kann die Datei im Export-Hinweis der Seite im Explorer zeigen.

## 7. Beenden

Nur wenn der Mensch es will und VVPS ohne Fenster läuft (`headless` in der Antwort von `ping`):

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$($s.port)/api/quit" -Headers @{ 'x-vvps-token' = $s.token } -Body '{}' -ContentType 'application/json'
```

Ein VVPS-Fenster des Menschen niemals beenden.

## Was im Browser anders ist

- Kein Terminal, kein Claude-Panel: der Chat ersetzt es.
- Dateien wählt der Mensch über „Importieren“ (der Kern öffnet den Windows-Dialog); Ziehen aus
  dem Explorer in die Seite geht nicht, dafür gibt es `import_media`.
- Alles andere (Timeline, Effekte, Untertitel, Bibliothek, Video-Design, Export) ist gleich.
