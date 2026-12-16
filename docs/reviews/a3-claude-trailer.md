# A3 – Claude als Cutter: 30-Sekunden-Trailer (UNVOLLSTÄNDIG, Instanz ausgefallen)

**Stand:** Der Test ist nach der Rohfassung abgebrochen, weil meine Instanz (CDP 9303, MCP 127.0.0.1:58809, PID 85988)
gegen 14:47–14:53 verschwunden ist: kein Prozess, kein Port mehr. Gleichzeitig waren alle Testinstanzen (9301–9306)
weg; 9301 und 9302 sind später wieder aufgetaucht (jetzt als `vvps-test.exe`), 9303 nicht. Ich durfte nach Briefing nicht
neu starten und habe es nicht getan. Titel, Look, Übergänge, Ton, Änderungswünsche, Rückgängig und Export sind daher
**nicht geprüft**. Die Rohfassung ist gespeichert (`a3/projekt/projekt.vvps`, 28 Clips auf V1 plus Musik auf A1); die
fertigen Befehle für den nächsten Schritt liegen in `rev/a3/work/e2.json`.

## 1. Aufgabe und was ich gemacht habe

Rolle Claude im Terminal. Reihenfolge (Aufrufe in Klammern):

1. `CLAUDE.md` und alle 6 Skills gelesen (schnitt, edit-montage, grafiken, video-design, shorts, erklaervideo); Werkzeugtexte aus `mcp.rs`.
2. `get_project` (1), `import_media` mit 9 Dateien auf einmal, `copy:true` (1) – ging sofort durch.
3. Beat-Erkennung selbst, weil das Skill sagt „beim Menschen nach dem Tempo fragen“: ffmpeg → PCM, Python/numpy,
   Hüllkurve und Onsets, Raster gefittet: **120 BPM, Phase 0 (Beats bei k·0,5 s, Takte alle 2 s)**; Treffer auf dem
   Raster im Mittel 0,205 gegen 0,12 daneben, also eindeutig. 5 Skriptversuche, ca. 10 Minuten.
4. `list_transitions`, `list_graphics`, `list_effects` (je 1).
5. `view_media`: 6 Aufrufe, davon 4 ohne Ergebnis (Timeout 60 bis 115 s), 3 mit je 1 Bild nach 50, 102 und 182 s.
6. Aufbau geplant (Beat = 0,5 s): 0–4 s ruhiger Einstieg mit Titel; 4–8 zwei 2-s-Einstellungen; 8–11 zwei 1,5-s;
   11–15 vier 1-s; 15–23 sechzehn 0,5-s-Schnitte (nur ganze Beats, weil 0,25 s bei 30 fps 7,5 Bilder wären);
   23–24 Anlauf; 24–27 Höhepunkt mit `speed` 0,5; 27–30 Schlusskarte mit Titel und Logo.
7. Rohfassung mit **einem** `edit` (29 Befehle: Musik auf A1, 28 Clips auf V1) gebaut. Ergebnis kam als Liste
   „Clip c11 auf V1 von 0.00s bis 4.00s“ zurück, gespeichert war es 14:47 (28 Clips, Dauern in Bildern korrekt: 120, 60, …, 900).
8. Danach war die App weg (siehe oben). Weitere Aufrufe: 0 erfolgreiche.

Gesamt bis zum Ausfall: ca. 20 Aufrufe, davon 2 inhaltlich erfolgreiche Schnittaufrufe.

## 2. Was gut war

- Import und `edit` mit vielen Befehlen in einem Aufruf sind schnell und eindeutig; die Rückmeldung nennt Clip-IDs, Spur und Zeiten.
- Positionen kommen als Sekunden rein und werden sauber auf Bilder gerundet (0,5 s = 15 Bilder, keine Abweichung).
- Skill `edit-montage` ist kurz und brauchbar: Aufbau, welche Übergänge wofür, `speed`-Rampe, Videoton leiser.
- `list_effects` / `list_transitions` / `list_graphics` sind kompakt und selbsterklärend; `set_transition` mit `offset` ist gut durchdacht.

## 3. Bugs

- **Instanz verschwindet während der Arbeit (kritisch für den Test, Ursache unklar).** Meine Instanz lief bis ca. 14:47
  (letzter Speicherstand `projekt.vvps` 14:47, Backup `projekt-1797428859.vvps`), danach kein Prozess, kein CDP- und kein MCP-Port.
  Keine Windows-Anwendungsfehler-Einträge mit „vvps“. Sie wurde mit den anderen zeitgleich beendet, daher vermutlich von außen
  (Aufräumen, Überlastung?). Ich kann nicht trennen, ob es ein Absturz der App unter Last war (CPU 100 %, 5 Instanzen,
  mehrere lange hängende `view_media`-Anfragen) oder ein Beenden von außen. **Nicht als Bug der App einzustufen, nur
  festhalten.** Falls es ein Absturz war: Der Dateistand war zu dem Zeitpunkt sauber gespeichert (Autosave greift).
- **`view_media` extrem langsam bis hängend (stört, unter Last).** Ein einzelnes Standbild aus einer 15-s-Datei: 50 s; drei
  Bilder: > 110 s ohne Ergebnis; weitere Dateien 102 s und 182 s je Bild. Das Skill `schnitt` verlangt 4 bis 8 Zeitpunkte je
  Datei, das wären bei 6 Dateien Stunden. Rechner war bei 100 % CPU (vier weitere Tester), also kein sauberes Maß; nicht
  geprüft, ob die Zeit am Suchen im Video (WebCodecs-Dekodierung von vorn?) oder an der Last liegt. Auffällig: Die Zeit stieg mit
  dem Zeitpunkt (1 s: 50 s; 4/8/12 s: Timeout). Nachprüfen auf einem ruhigen Rechner.
- **Werkzeugaufrufe stauen sich hinter `view_media` (stört, wahrscheinlich).** Ein `edit` (29 Befehle) lief erst nach > 2 Minuten
  durch, während im Hintergrund `view_media` hing; alleine ist `edit` sofort fertig. Verdacht: Alle Aufrufe laufen über
  dieselbe Warteschlange im Fenster. Nicht sicher geprüft.
- **Fehlermeldung bei ausgefallenem Editor kommt nicht von VVPS, sondern vom Client**: `fetch failed … ECONNREFUSED` – für Claude
  ohne Hinweis, was zu tun ist (nur ein Tester-Werkzeug, nicht bewertet).

## 4. Was fehlt (aus der Planung, noch nicht am Material verifiziert)

1. **Beat-Erkennung als Werkzeug** (`analyze_beats {media}` → BPM, Phase, Beat-Zeiten, starke Taktschläge) und
   **Schnitt-auf-Beat-Hilfen** (Marker-Raster `add_beat_markers`, Einrasten auf Beat). Ohne das muss Claude ein Python-Skript
   improvisieren (hier: numpy, ca. 10 min). Das Skill behauptet, es müsse der Mensch BPM sagen. Kdenlive: Audio-Spektrum/Beat-Marker
   (Plugin), Premiere: Marker aus Audio-Beats (Auto-Remix), DaVinci: Beat-Marker in Fairlight. Aufwand: mittel.
2. **Einstellungsebene (Adjustment Layer) / Look für alle Clips auf einmal.** Ein einheitlicher Farbblick heißt jetzt: 28 Clips ×
   3 Effekte = 84 `add_effect`-Befehle (in e2.json: 136 Befehle insgesamt). Ein Clip auf V2 mit Effekten, der alles darunter
   färbt, oder `add_effect` mit `clips:[…]`/`all:true`, oder Spuren-Effekt. Premiere/DaVinci: Adjustment Layer, Kdenlive: Effekt auf Spur.
   Aufwand: klein (Mehrfach-Clip) bis mittel (Ebene).
3. **Klangbibliothek / Whoosh-Auswahl:** Es gibt nur eine `whoosh.wav` des Menschen. Ein Trailer braucht Riser, Impact/Boom,
   Hit, Stinger, Braam, Stille-vor-dem-Drop. Aufwand: mittel (und Lizenzen, nicht ins Repo).
4. **Textfarben/Stile für Trailer-Titel** (z. B. mehrzeilig, Großbuchstaben, Letterbox, Lichtstreifen): Es gibt nur `g:titel`,
   `g:kapitel`, `g:form`; Trailertypisch wären Titel mit Buchstabenabstand, Schlagzeilen-Karten („IN EINER WELT…“).
   Aufwand: klein bis mittel.
5. **Audio-Wellenform und Beat-Raster in `get_project`/`view_frames`:** Claude sieht den Ton nicht; ein Werkzeug `view_waveform`
   (Bild mit Wellenform und Beat-Linien) würde das Schneiden auf Musik prüfbar machen. Aufwand: mittel.
6. **Videoton aller Clips auf einmal stumm** (hier 28 `set_clip volume:0`): Auch eine Spur-/Mehrfach-Auswahl-Lösung wäre kürzer. Aufwand: klein. Nicht geprüft, wo der Videoton liegt (Clip oder eigene Spur).

## 5. Was ich verbessern würde (aus den Skills und Werkzeugtexten)

- **`edit-montage` Skill:** Beat-Erkennung nicht „frag den Menschen“, sondern „Claude kann `ffmpeg`/Python selbst benutzen: PCM
  dekodieren, Onsets, Raster 60/BPM fitten, Phase bestimmen“ mit Mustercode; Hinweis auf ganze Beats (30 fps: 0,5 s = 15 Bilder; 0,25 s
  = 7,5 Bilder, Schnitt landet auf halbem Bild); Beispiel-Zeitplan für 30 s Trailer (wie viele Schnitte je Takt).
- **Kein Hinweis, wie man einen einheitlichen Look für das ganze Video baut** (weder im Skill noch in CLAUDE.md): `wheels`, `temperature`,
  `lut`? `import_lut` braucht eine fertige .cube-Datei, die es im Material nicht gibt. Hinweis „Look immer auf alle Clips, mit `add_effect` je Clip“ fehlt.
- **Einstellungsebene/Mehrfachclip-Befehle** (siehe 4.2).
- `view_media`/`view_frames`: Zeitpunkte höchstens 8 je Aufruf, aber ein Zeitplan-Hinweis „mehrere Aufrufe“ fehlt; bei Zeitlimit fehlt
  jede Rückmeldung. Ein Fortschritts- oder Zeitlimit-Text („noch am Dekodieren“) würde helfen.
- Der Skill `schnitt` sagt „Musik auf A1“ und `edit-montage` „Ton der Videoclips leiser (`volume` 0 bis 0.3)“, es ist aber nicht
  erklärt, dass Videoton im Clip bleibt (kein getrenntes Tonclip) und `detach_audio` nur auf Wunsch.

## 6. Sonstige Auffälligkeiten

- `import_media` meldet `logo.png` mit „(0.0s)“ – ein Bild hat keine Dauer; beim späteren `add_clip` muss man `duration` angeben.
  Aus der Rückmeldung geht das nicht hervor.
- Standard-`fit` neuer Clips ist `cover`; hochformat.mp4 (1080×1920) in einem 1920×1080-Projekt wird dadurch stark beschnitten
  (nicht angesehen, wegen `view_media`-Dauer).
- Clip-IDs `c10…c38`: Die Zählung beginnt bei c10 (v1…v9 für Medien); lesbar.

## 7. Nicht geprüft / Grenzen des Tests

Alles ab der Rohfassung: Aussehen der Rohfassung (`view_frames` nie aufgerufen), Titel, Farblook, Übergänge, Whoosh-Töne,
Logo, Schlussbild, zwei Änderungswünsche, Rückgängig, 360p/10-s-Export mit ffprobe, Bewertung des Katalogs mit echtem Bild.
Auch nicht geprüft, ob 136 Befehle in einem `edit` eine zumutbare Größe/Laufzeit haben.
Die Bewertung der Übergangs-/Effekt-Auswahl für Trailer (siehe 4) beruht nur auf den Katalogen (12 Übergänge, 25 Effekte, 9 Grafiken), nicht auf dem Ergebnis.
