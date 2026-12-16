# A4 – Claude als Cutter, Erklärvideo mit Untertiteln

**Status: Test nur zu etwa einem Fünftel durchgeführt.** Meine Instanz (CDP_PORT 9304, MCP-Port 55169) war nach
etwa 40 Minuten nicht mehr erreichbar (`ECONNREFUSED` auf 9304 und 55169; der Prozess aus `a4/pid.txt`, 73872, existiert
nicht mehr; auch 9301 bis 9303, 9305 und 9306 antworten nicht). Nach der Regel „nicht neu starten“ konnte ich nicht
weitermachen. Es gibt keine Ergebnisse zu Grafiken, Design, Ducking, Bauchbinde, Logo, B-Roll, Nachträgen und Export.
Alles darunter ist, was ich tatsächlich gesehen habe. Nichts davon ist erfunden oder aus dem Quelltext geraten.

## 1. Aufgabe und was ich gemacht habe

Rolle: ich bin der Claude im Terminal der App. Wissen nur aus `CLAUDE.md`, `.vvps/stil.md`, den sechs Skills
(`erklaervideo`, `video-design`, `grafiken`, `schnitt`, `shorts`, `edit-montage`) und den Werkzeugbeschreibungen
aus `mcp.rs`. Bedienung nur über MCP (`mcp.mjs`).

Reihenfolge und Aufrufe (etwa 8 MCP-Aufrufe bis zum Ausfall):

1. Anleitung gelesen. `get_project` (1), `import_media` mit `copy:true` für Interview, Landschaft, Stadt, Musik, Logo (2), `list_graphics` (3).
2. `edit add_clip` `interview.mp4` auf V1 bei 0 (4). Der Ton steckt im Videoclip, es entsteht kein A-Clip.
3. `view_media` 5 Zeiten (5), `find_pauses` (6): 4 Pausen (1,15–3,38; 9,15–11,98; 15,82–17,48; 19,35–19,95).
4. `cut_pauses` (7): „4 Pausen geschnitten, 7.3s kürzer“, Timeline 20,07 s -> 12,87 s, fünf Clips auf V1 (der letzte nur 0,13 s lang).
5. `transcribe` (8) mit `language:"de"`, `track:"V1"`, `vocabulary`. Danach mehrfach `get_transcript` (9 bis 12), jedes Mal „0 %“. Beim letzten Versuch war die App weg.

Ergebnis der Whisper-Datei (`.vvps/speech/speech.json`, vom verwaisten `whisper-cli` noch fertig geschrieben, in 27 Minuten):
„Hallo zusammen. Heute deplorieren wir das Update auf unseren Server, und danach kommenten wir alles nach GitHub.
Das Framme-Weltor karandert die Shado direkt auf der Grafikkarte. Ziemlich nice, oder?“ (Modell `small`, Wörter mit Zeiten
0,15–13,48 s). Der Sprecher sagt vermutlich „deployen“, „committen“, „Framework“, „rendert“, „Shader“. Das ist genau der
Fall, für den es `vocabulary` gibt, aber siehe Punkt 5 (ich konnte nicht wissen, welche Wörter ich vorgeben soll, bevor ich die Sprache gehört hatte).

## 2. Was gut war

- `find_pauses` und `cut_pauses` sind klar beschrieben und liefern eine lesbare Antwort mit Zeitbereichen. Der Zusatz
  „Schneiden: edit mit cut_range je Pause, von der letzten zur ersten“ ist ein guter Hinweis für den Fall, dass man selbst schneiden will.
- `cut_pauses` ist ein Befehl für alle Pausen (ein Rückgängig-Schritt) und schneidet über alle Spuren; das Ergebnis passte (4 Pausen, 7,3 s).
- `import_media` mit `copy:true` meldet je Datei Kennung und Länge (`v1 (20.1s)`), die Kennungen kann man gleich weiterbenutzen.
- `transcribe` kehrt sofort zurück („läuft: 0 %, gleich noch einmal get_transcript“), der Aufruf blockiert Claude nicht.
- `list_graphics` zeigt je Vorlage Parameter mit Vorgaben; das reicht, um `add_clip` mit `params` richtig zu füllen.
- Die Skills sind kurz und gut lesbar. `video-design` mit den zehn Designs samt Bewegung und Ideen ist hilfreich.

## 3. Bugs

### B1: App-Instanz verschwand während der Spracherkennung (Schweregrad: unklar, möglicherweise kritisch)
- Schritte: leeres Projekt, `interview.mp4` importieren und auf V1 legen, `cut_pauses`, `transcribe` (small, de, `track:"V1"`), danach `get_transcript` immer wieder.
- Erwartet: App bleibt offen, Whisper meldet irgendwann Fortschritt und legt die Untertitel an.
- Tatsächlich: `get_transcript` meldete über etwa 25 Minuten ständig „0 %“. Irgendwann waren Fenster (CDP 9304) und MCP-Server weg. `projekt.vvps` blieb auf dem Stand von 14:28 (Beginn der Erkennung, `captions: []`). Der Whisper-Prozess lief ohne App weiter und schrieb um 14:54 `speech.json`; das Ergebnis ging verloren, weil niemand es abholte.
- **Nicht geklärt, ob die App abstürzte oder von außen beendet wurde.** Auch die Instanzen der anderen Tester waren nicht mehr erreichbar. Das spricht eher für ein Beenden von außen (Aufräumen durch den Testleiter) als für einen Fehler im Editor. Ich kann das nicht trennen und melde es deshalb nur als Beobachtung.

### B2: Fortschrittsanzeige der Spracherkennung bleibt bei 0 % (stört)
- Über die ganze Dauer von etwa 25 Minuten stand `0 %`, obwohl Whisper rechnete. Der Rechner war stark überlastet (fünf Tester), aber eine Anzeige, die sich nie bewegt, ist für Claude und Mensch nicht von einem Hänger zu unterscheiden. Ich konnte nicht entscheiden, ob ich warten, abbrechen oder neu starten soll. Auch ein Abbruch-Werkzeug (`cancel_transcribe`) fehlt.
- Fundstelle nicht geprüft (Quellcode zum Schneiden sollte ich nicht lesen); Vermutung: Fortschritt wird nur ausgegeben, wenn `whisper-cli` Zeilen schreibt, und das passiert erst am Ende.

### B3: `get_transcript` blockiert während der Erkennung teils über 20 s (klein, unsicher)
- Einige `get_transcript`-Aufrufe liefen fast zwei Minuten, bevor sie „0 %“ meldeten. Kann an der Maschinenlast liegen (alle Aufrufe waren zu dieser Zeit langsam, auch `find_pauses`, `view_media` zusammen etwa 2 Minuten). Nicht sauber getrennt.

### B4: Länge von `speech.wav` passt nicht zur Timeline (klein, unsicher)
- Timeline 12,867 s, `speech.wav` 437 358 Bytes = 13,67 s bei 16 kHz mono 16 Bit, Wörter reichen bis 13,48 s. Ob dort Stille angehängt wird oder die Zeiten am Ende gegenüber der Timeline um bis zu 0,8 s verschoben wären, habe ich nicht geprüft, weil ich die Untertitel nie auf der Timeline sah.

## 4. Was fehlt

(aus dem Teil, den ich erleben konnte)

1. **Abbrechen und Fortschritt für `transcribe`** (klein): Prozent oder wenigstens „läuft seit n Minuten, Modell, geschätzt“. Ohne das ist ein Hänger nicht erkennbar.
2. **Zuerst hören, dann `vocabulary` setzen**: ein Weg, ein kurzes Stück (z. B. die ersten 5 s) schnell mit dem kleinen Modell zu erkennen, damit Claude Fachwörter (deployen, committen, Framework, Shader) findet und `vocabulary` füllen kann, ohne die ganze Erkennung zweimal laufen zu lassen. Alternativ im `get_transcript` eine Warnung bei unsicheren Wörtern (Wahrscheinlichkeit je Wort). (mittel)
3. **Untertitel-Korrektur per Suchen und Ersetzen** (`replace_in_captions {find, replace}`): für Namen und Fachwörter, die Whisper falsch schreibt, sonst müsste Claude jede Zeile einzeln mit `set_caption` ändern. Premiere und DaVinci haben Suchen/Ersetzen im Textfenster. (klein)
4. **Pausen schneiden mit Wortgrenzen**: `cut_pauses` arbeitet mit Lautstärke. Ein Schnitt, der nur zwischen Wörtern einer Transkription liegt, vermeidet abgeschnittene Silben (wie bei Descript/Premiere „Text-basiert schneiden“). (mittel)
5. **Zusammenführen sehr kurzer Reste**: nach `cut_pauses` entstand ein Clip von 0,13 s am Ende (siehe 6). (klein)

## 5. Was ich verbessern würde

- **`transcribe` zweistufig**: schnelles Modell sofort (Entwurf, wenige Sekunden), genaues Modell danach im Hintergrund, mit Hinweis, wenn das genaue fertig ist. Für Erklärvideos wartet sonst Claude (und der Mensch) viele Minuten, bevor er irgendetwas bauen kann; Grafiken lassen sich ohne Zeiten nicht platzieren.
- **Rückmeldung von `transcribe`**: der Text „Gleich noch einmal get_transcript“ lädt zum Dauerfragen ein. Besser: „Dauert ungefähr N Sekunden. Mach inzwischen etwas, das nicht von den Zeiten abhängt (Design, Musik, Logo).“ Oder ein Werkzeug `wait_for_transcript {max_s}`, das blockiert und dann Ergebnis oder Fortschritt liefert.
- **Skill `erklaervideo`** ist sehr kurz. Er sagt nichts zu: Untertiteln (Größe, Höhe, Look je Format), Stichpunkt-Grafiken zu Aussagen, Kapitel-Grafik, Bauchbinde (wann, wie lange), Musik und `duck_music` (Pegel), Logo am Ende, B-Roll über Sprache. Ein Ablauf von Anfang bis Ende (Pausen, transcribe, Marker je Kapitel, Grafiken, Ducking, Logo) würde Claude viele Aufrufe sparen. Auch `duck_music` und `find_pauses` kommen in keinem Skill vor, nur in den Werkzeugbeschreibungen.
- Der Hinweis in `CLAUDE.md` („`find_pauses` oder `cut_pauses`“) sagt nicht, wann man welches nimmt; `find_pauses` allein tut nichts außer zu markieren, im Ergebnis müsste stehen, ob Marker gesetzt wurden („4 Pausen auf V1“ lässt offen, ob der Mensch sie sieht).
- **Ergebnis von `view_media`** nummeriert die Bilder `im-1, im-3, im-5 …` (jede zweite Zahl, weil Textblöcke dazwischenliegen). Das ist verwirrend, wenn man die Dateien sucht. (Das betrifft nur den Testadapter `mcp.mjs`, nicht die App.)
- `cut_pauses`: Standardwerte `min 0,6` und `pad 0,12` sind brauchbar; die Antwort sollte sagen, welche Zeitbereiche geschnitten wurden (aktuell nur Anzahl und Gesamtzeit).

## 6. Sonstige Auffälligkeiten

- Das Terminal rechts zeigte beim Start die Claude-Code-Frage „Is this a project you trust?“. Der Mensch muss sie bestätigen, bevor Claude irgendetwas tun kann. Für Menschen, die nur „Claude schneidet“ erwarten, ist das ein Stolperstein; ein kurzer deutscher Hinweis in der App wäre gut. (Test: dort kam Claude ja nicht zum Einsatz, ich arbeitete über `mcp.mjs`.)
- Nach `cut_pauses` am Ende bleibt ein 0,13 s langer Rest (`c8`, 12,733–12,867 s), kaum sichtbar auf der Timeline (Beschriftung „i“). Das Ende wäre sauberer, wenn ein Rest unter etwa 0,3 s verworfen oder die Schlusspause als Stille ganz weggelassen würde.
- Die Timeline nach den Pausenschnitten ist nur 12,87 s lang. Für „20–30 s“ müssen Kapitel-Grafik, Logo und Titel mit `insert:true` Zeit hinzufügen; das hätte ich getan, bin aber nicht mehr dazu gekommen.
- Wellenform und Clipnamen („int…“, „interview…“) auf den kurzen Clips sind abgeschnitten, ein Clip heißt nur noch „i“ (sieht man im Bildschirmfoto `a4/work/s1.png`).
- Zeiten: ohne Last wären `view_media` und `find_pauses` vermutlich in Sekunden fertig gewesen; in meiner Umgebung dauerten einzelne Aufrufe über zwei Minuten (nicht der App anzulasten).

## 7. Nicht geprüft / Grenzen des Tests

Gar nicht geprüft, weil die Instanz weg war:
- Untertitel auf der Timeline (Qualität, Platzierung, Zeilenumbruch, Größe, Höhe, `set_caption`-Korrektur eines Wortes)
- Stichpunkt-Grafiken, Kapitel-Grafik, Bauchbinde (und die Verschiebung um 2 s), Logo am Ende, Reichen die Vorlagen für Erklärvideos
- `set_design` mit Preset, Design-System insgesamt
- B-Roll aus `landschaft.mp4` und `stadt.mp4`
- Musik, `duck_music`, Pegel des Tons, Fade
- Rückgängig, Probeexport 360p/10 s und `ffprobe`-Prüfung
- Zahl der Aufrufe je Ergebnis (bis zum Ausfall: 12 MCP-Aufrufe für „Pausen entfernt“, kein Ergebnis für Untertitel)

Zur Wiederholung bräuchte man eine frisch gestartete Instanz mit freiem Rechner (ohne vier weitere Tester), `transcribe`
mit dem `small`-Modell dauert sonst über 25 Minuten für 13 Sekunden Sprache. Die Whisper-Rohdaten dieses Laufs liegen in
`rev/a4/projekt/.vvps/speech/speech.json` und können ohne Neuberechnung zum Prüfen der Untertitelqualität (Fehler bei
„deployen/committen/Framework/Shader“) genutzt werden.
