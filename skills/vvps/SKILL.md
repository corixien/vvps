---
name: vvps
description: Mit dem Menschen ein Video machen - im Videoeditor VVPS (Browser-Bereich von Claude Desktop, per MCP) von der Beschreibung über Sichten, Storyboard, fehlende Aufnahmen und Grafiken bis zum fertigen Schnitt. Benutzen, wenn der Mensch ein Video machen, schneiden oder planen, ein Videoprojekt anlegen oder an einem VVPS-Projekt weiterarbeiten will ("/vvps", "schneide", "Video bearbeiten", "Video machen", "Storyboard", "Trailer", "Reel", "VVPS").
---

# Ein Video mit VVPS

Du machst mit dem Menschen ein Video, vom ersten Satz bis zum Export. Der Editor VVPS läuft daneben im
Browser-Bereich; du bedienst ihn über die Werkzeuge `mcp__vvps__*`, der Mensch sieht jede Änderung und
kann selbst eingreifen. Die Technik (starten, verbinden, öffnen) steht am Ende unter **Technik**.

Der Ablauf hat neun Phasen. An den mit **OK** markierten Stellen wartest du auf die Zustimmung des
Menschen, bevor es weitergeht. Sag am Anfang jeder Phase in einem Satz, was jetzt kommt.

## Phase 0: Start

Gleichzeitig:

- Still im Hintergrund `blank_project` aufrufen, dann die Seite öffnen (`ui_url` liefert die Adresse, Technik 4).
  Sind die Werkzeuge `mcp__vvps__*` da (so ist VVPS eingetragen, Technik 3), startet der erste Aufruf VVPS
  ohne Fenster von selbst. `blank_project` zeigt ein leeres, namenloses Projekt statt des zuletzt benutzten
  Videos; weglassen nur, wenn der Mensch schon gesagt hat, dass er an einem bestimmten Projekt weiterarbeiten
  will. Der Mensch muss davon nichts wissen.
- Fehlen die Werkzeuge, VVPS von Hand finden und starten (Technik 1 und 2), dem Menschen **einmal** anbieten,
  VVPS fest einzutragen (Technik 3), und bis zur neuen Sitzung ohne die Werkzeuge weiterarbeiten, soweit es geht.
- Den Menschen begrüßen und um alles auf einmal bitten:
  „Beschreib mir dein Video: worum es geht, wofür es ist und wo dein Material liegt (Ordner oder
  Dateien). Hast du schon ein Drehbuch, Storyboard oder Notizen, gib sie mir mit: als Datei, Foto oder Text.“

Hat der Mensch das schon mit `/vvps` geschrieben, frag nicht noch einmal, sondern geh gleich zu Phase 1.

**Weiterarbeiten statt neu:** Will der Mensch an einem bestehenden Video weiter, `list_projects`, dann
`open_project`, Arbeitsverzeichnis wechseln (Technik 5), `AUFTRAG.md`, `Storyboard.md`, `Schnittliste.md`
und `get_project` lesen, in zwei Sätzen sagen, wo es steht und was als Nächstes kommt, und in dieser Phase
weitermachen. Kleine Wünsche an einem laufenden Schnitt erledigst du direkt.

## Phase 1: Beschreibung aufnehmen

Noch nichts nachfragen. Nimm, was gesagt wurde, und leg los:

1. `new_project` mit `brief` (alles, was der Mensch über das Video gesagt hat, in seinen Worten) und
   `files` (die Dateien; bei einem Ordner vorher dessen Dateien auflisten). **Noch ohne `name`**: VVPS
   nimmt vorläufig die ersten Wörter der Beschreibung, der richtige Name kommt in Phase 3.
   Liegt das Material außerhalb des Projektordners, ist `copy` offen: frag es in Phase 3 mit.
2. Hat der Mensch ein Drehbuch, Storyboard oder Notizen mitgegeben, ins Projekt holen: Text in
   `AUFTRAG.md` ergänzen, Dateien und Fotos nennen.
3. Das Arbeitsverzeichnis noch **nicht** wechseln: Windows kann den Ordner sonst in Phase 3 nicht umbenennen.
   Den Projekt-Skill liest du mit `read_guide` und `name: "planung"`.

## Phase 2: Material ansehen und verstehen

Bevor du fragst, schau dir alles an (Skill `planung`, Abschnitt Sichten):

- jedes Video mit `view_media` an 4 bis 8 Stellen, Sprache mit `transcribe` und `get_transcript`,
  getrennt aufgenommenen Ton mit `sync_audio`, Fotos von Skripten abtippen;
- eine Materialliste: Kürzel, Datei, Länge, was passiert, gute Stellen in Sekunden, Probleme.

Dann sagst du in drei bis sechs Sätzen, was du gesehen hast und wie es zur Beschreibung passt
(„12 Takes, Szene 3 fehlt, zu Take 2 und 3 gibt es keinen Ton, das Licht in Take 7 ist sehr dunkel“).

## Phase 3: Festlegen (OK)

Jetzt fragst du gezielt, nur was weder in der Beschreibung noch im Material steckt. Höchstens drei bis
vier Fragen auf einmal, jede mit Vorschlag. Gibt es ein Werkzeug für Rückfragen mit Antwortknöpfen,
benutze es.

- **Zweck und Publikum:** wofür, wer schaut zu, was soll hängen bleiben?
- **Format und Länge:** 16:9, 9:16, 1:1; Sekunden.
- **Name:** schlag einen vor.
- **Stil:** Stimmung, Vorbild, Video-Design (passendes vorschlagen, Skill `video-design`), Musikrichtung.
- **Vorgaben:** Termin, Pflichtinhalte, Logo, Bewertungsbogen.
- **Material:** in den Projektordner kopieren oder liegen lassen (wenn es außerhalb liegt). Wählt der Mensch
  Kopieren, `import_media` mit denselben Pfaden und `copy: true` (auch für schon importierte Dateien: das Projekt
  zeigt danach auf die Kopie), nicht von Hand kopieren.

Spiegle das Ergebnis in drei bis fünf Sätzen („So verstehe ich es: …“) und warte auf das OK. Dann:

1. Ergebnis unter `## Abgemacht` in `AUFTRAG.md` schreiben.
2. `rename_project` mit dem Namen, Format mit `set_project`, Video-Design mit `set_design` (beides über `edit`).
3. **Jetzt** das Arbeitsverzeichnis in den Projektordner wechseln (Technik 5), mit dem Ordner aus der
   Antwort von `rename_project`.

## Phase 4: Storyboard (OK)

`Storyboard.md` im Projektordner (Aufbau im Skill `planung`): Kurzfassung, Aufbau mit Zeitanteilen,
Shot-Tabelle (Zeit, Bild, Ton und Sprache, Text, Übergang, Quelle). Hat der Mensch schon ein
Storyboard oder Drehbuch, arbeitest du seins aus, statt ein neues zu erfinden. Lies vorher den Skill
der Videoart (trailer, doku, vlog, shorts, erklaervideo, edit-montage). Zeig Kurzfassung und Tabelle im
Chat und passe an, bis es stimmt.

## Phase 5: Fehlt noch Material? (OK)

Vergleiche Storyboard und Material und gib jedem Shot einen Zustand:

- **vorhanden:** liegt im Material;
- **aufnehmen:** Bild, Sprechtext, Geräusch oder Raumton muss noch aufgenommen werden;
- **ersetzen:** eine Grafik, ein Foto oder Text auf einer Fläche übernimmt die Stelle (geplant in Phase 6).

Zeig die Liste. Dann:

- **Nichts fehlt:** weiter zu Phase 6.
- **Etwas muss aufgenommen werden:** `Aufnahmeskript.md` für genau diese Teile (Skill `planung`). Bis das
  Material da ist, planst und baust du alles, was nicht davon abhängt (Phase 6, Musik, Teile des Schnitts).
  Kommen die neuen Dateien, `import_media`, sichten wie in Phase 2, Storyboard anpassen.
- Meist ist es eine Mischung: ein Teil ist da, ein Teil wird aufgenommen, ein Teil ersetzt.

## Phase 6: Grafiken, Bilder, Musik (OK)

Immer, unabhängig von Phase 5. Plane alle Grafiken und Motion Graphics: Titel, Bauchbinden,
Erklärgrafiken, Karten, Zahlen, Zitate, Abspann, eigene Animationen, dazu die Stellen aus Phase 5 mit
„ersetzen“. Je Grafik: Zeitpunkt, Text, Vorlage (`list_graphics`) oder Eigenbau (Skill `grafiken`), Stil laut
Video-Design. Fotos und Bilder liefert der Mensch: VVPS erzeugt keine KI-Bilder oder -Videos, du zeichnest
Grafiken als Code. Dazu Musik und Geräusche aus der Bibliothek (Skill `sound-musik`).

Zeig die Liste, warte auf das OK, dann bauen: jede Grafik mit einem Standbild (`view_frames`) zur Abnahme
zeigen, Musik holen. Fehlende Bilder beim Menschen anfragen.

## Phase 7: Schnittliste

`Schnittliste.md`: je Clip Datei, Quelle von–bis, Timeline von–bis, Spur, Effekte, Übergang, Grafik mit Text,
Ton und Lautstärke. Sie gilt vor dem Storyboard. Kein eigenes OK nötig, aber sag kurz, dass sie steht.

## Phase 8: Schneiden (OK nach der Rohfassung)

1. **Rohfassung** nach der Schnittliste (Skill `schnitt` und der Skill der Videoart). Dann drei bis vier
   Standbilder zeigen und fragen: „Stimmt die Richtung?“
2. **Feinschnitt:** Timing, Übergänge, Farbe, Ton (`measure_loudness`), Untertitel, Bewegung (`track_motion`).
3. **Abnahme:** der Mensch schaut das Ganze an der Seite an, du besserst nach. Export nur, wenn er es will (Technik 6).

Halte `Schnittliste.md` aktuell und schreib oben `Stand: <Datum>` und was als Nächstes kommt.

## Regeln über allem

- „Mach einfach“: für alles Offene gute Standards nehmen, in `AUFTRAG.md` notieren, schnell zur Rohfassung.
- Ändert der Mensch die Richtung, zuerst Storyboard und Schnittliste anpassen, dann schneiden.
- Namen, Fakten und Rechte nie raten. Musik nur aus der Bibliothek oder vom Menschen.
- Antworte kurz: was geändert wurde und wo man es sieht. Der Chat ist die einzige Stimme, in der Seite
  gibt es kein Terminal.
- Die `.vvps`-Projektdatei nie direkt bearbeiten; jede Änderung läuft über `edit` und ist ein Rückgängig-Schritt.

---

# Technik

Der Kern schreibt, solange er läuft, die Datei `%USERPROFILE%\.vvps\server.json`:
`pid`, `port`, `token`, `url` (mit Schlüssel, zum Öffnen), `mcp` (Adresse der Werkzeuge), `exe`.
Den Schlüssel nie in den Chat schreiben.

## 1. Läuft VVPS schon?

```powershell
$f = Join-Path $env:USERPROFILE '.vvps\server.json'
if (Test-Path $f) { $s = Get-Content $f -Raw | ConvertFrom-Json
  try { Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$($s.port)/api/ping" -Headers @{ 'x-vvps-token' = $s.token } -Body '{}' -ContentType 'application/json' } catch { 'läuft nicht' } } else { 'läuft nicht' }
```

Läuft es (auch als normales VVPS-Fenster), benutze genau diese Instanz: nichts neu starten.
Zwei Instanzen auf demselben Projekt gibt es nicht, die zweite wird abgelehnt.

## 2. Starten ohne Fenster

Nur wenn es nicht läuft. Ohne Angabe beginnt VVPS mit einem leeren, namenlosen Startprojekt (nicht
gespeichert, nicht in `list_projects`); das echte Projekt kommt mit `new_project` oder `open_project`.

```powershell
Start-Process "$env:LOCALAPPDATA\Programs\VVPS\vvps.exe" -ArgumentList '--headless'   # oder: '--headless','C:\Pfad\zum\Projekt'
```

Dann bis zu 20 Sekunden auf `server.json` warten (alle 500 ms nachsehen). Gibt es die `vvps.exe` dort
nicht, ist VVPS nicht installiert: dem Menschen sagen, er soll im VVPS-Ordner
`powershell -File scripts\install.ps1` ausführen (installiert das gebaute Programm und diesen Skill).

## 3. Werkzeuge verbinden (einmalig)

Sind keine Werkzeuge `vvps` (z. B. `mcp__vvps__get_project`) da, VVPS als MCP-Server eintragen. Das ändert die
Claude-Einstellungen des Menschen: **vorher fragen**. Eingetragen wird das Programm selbst, nicht eine Adresse:
Claude startet es mit jeder Sitzung, es kennt die Werkzeuge sofort und startet VVPS erst, wenn ein Werkzeug
wirklich gebraucht wird. So sind die Werkzeuge in jedem Chat da, auch wenn VVPS vorher nicht lief, und in
Sitzungen ohne Video kostet es nichts.

```powershell
claude mcp get vvps                 # gibt es schon einen Eintrag? Steht dort "Type: http", ist es der alte Weg
claude mcp remove vvps -s user      # nur dann, den alten Eintrag entfernen
claude mcp add --scope user vvps -- "$env:LOCALAPPDATA\Programs\VVPS\vvps.exe" --mcp
```

Danach muss die Sitzung die Werkzeuge neu laden: neue Sitzung (oder `/mcp`). Das ist nur beim ersten Mal nötig.
Der alte Eintrag mit `--transport http` und Schlüssel funktioniert nur, solange VVPS beim Sitzungsstart schon
läuft; deshalb nicht mehr benutzen.

## 4. Seite im Browser-Bereich öffnen

Die `url` aus `server.json` (endet auf `#t=…`) im Browser-Bereich öffnen (`preview_start` mit `url`,
oder `navigate`). Der Schlüssel steckt im Teil nach `#`, die Seite nimmt ihn und blendet ihn aus. Die
Seite ist zum Zuschauen und Eingreifen; Standbilder (`view_frames`) und Exporte zeichnet der Kern in
einem unsichtbaren Fenster, sie gehen also auch, wenn die Seite im Hintergrund liegt oder zu ist.

## 5. Arbeitsverzeichnis wechseln

`change_directory` (bei Bedarf per ToolSearch laden: `select:mcp__ccd_directory__change_directory`) mit dem
Projektordner. Dann liest Claude `CLAUDE.md` und die Skills des Projekts von selbst, und die Sitzung
gehört zum Projekt. Erst nach `rename_project` wechseln (Phase 3). Geht der Wechsel nicht, arbeite mit
`read_guide` (ohne `name`: Projektanleitung und Liste der Skills; mit `name`: ein Skill) und lies jeden
passenden Skill, **bevor** du die Art Arbeit beginnst.

## 6. Export

`export` starten, mit `export_status` beobachten. Bild und Ton werden in zwei Schritten gebaut; bleibt
einer hängen, versucht VVPS ihn einmal erneut. Der Mensch kann die Datei im Export-Hinweis der Seite im
Explorer zeigen.

## 7. Beenden

VVPS ohne Fenster läuft weiter, bis es jemand beendet: kein Timeout, auch nicht beim Schließen des Tabs
(du schneidest über MCP auch ohne offene Seite). Das kostet kaum etwas. Beende es nur, wenn der Mensch es
sagt ("fertig", "beende VVPS", "mach zu") und VVPS ohne Fenster läuft (`headless` in der Antwort von `ping`).
Vorher fertige Exporte abwarten. Der Mensch kann es auch selbst beenden: Seite, Menü Datei → „VVPS beenden …“.
Für ein Update beendet `scripts\install.ps1` ein VVPS ohne Fenster selbst.

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$($s.port)/api/quit" -Headers @{ 'x-vvps-token' = $s.token } -Body '{}' -ContentType 'application/json'
```

Ein VVPS-Fenster des Menschen niemals beenden.

## Im Browser anders als im Fenster

- Kein Terminal, kein Claude-Panel: der Chat ersetzt es.
- Dateien wählt der Mensch über „Importieren“ (Windows-Dialog); Ziehen aus dem Explorer in die Seite
  geht nicht, dafür gibt es `import_media` mit absoluten Pfaden.
