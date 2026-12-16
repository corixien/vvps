# A5 – Mensch im echten Claude-Chat (Testinstanz CDP 9310)

Wichtig vorweg: Die Testinstanz ist nach etwa 25 Minuten **ohne mein Zutun verschwunden** (siehe „Sonstige
Auffälligkeiten"). Danach konnten keine weiteren Aufträge mehr gegeben werden. Von den 8 geplanten Aufträgen
sind **3 vollständig, 1 angefangen** durchgespielt; Aufträge 5 bis 8 und die Terminal-Bedienung per Rechtsklick
wurden **nicht geprüft**. Alles unter „Nicht geprüft" ist wirklich offen.

## 1. Aufgabe und was ich gemacht habe

Reihenfolge (alle Aufträge getippt wie ein Mensch, über `pty_write`):

1. „Was ist in meinem Projekt?" – Antwort nach 1 min 23 s, inhaltlich richtig (Maße, Spuren, Medien, Grafiken,
   Untertitel, Design „Terminal", Exporte). Der Zusatz „Die Dateiliste ist nicht vollständig, weil die Suche
   abgebrochen ist" ist unverständlich für einen Menschen (Claude hat zuerst eine Dateisuche `*` gemacht statt `get_project`).
2. „mach mir bitte nen titel Mein Test ganz am anfang vom video" – nach 3 min 15 s fertig: Grafik `titel`
   „Mein Test" auf V3, 0 bis 3,5 s (Clip c70). In der Vorschau bei 1,2 s gut lesbar, im Terminal-Design.
3. „mach den zweiten clip etwas kuerzer und blende ihn aus" – nach 1 min 44 s fertig. Claude hat „zweiter Clip"
   als zweiter Clip der **obersten Spur V3** gedeutet (c68, grünes Rechteck „Form"), nicht als zweiten Clip der
   Hauptspur V1. Gekürzt von 4,0 auf 2,0 s, `fade_out` 0,5 s. Die Antwort nannte die Deutung offen („zweiten Clip auf
   Spur V3, das grüne Rechteck (c68)"), er hat aber nicht nachgefragt.
4. Rückgängig/Wiederholen für Auftrag 3 selbst geprüft (Strg+Z, Strg+Umschalt+Z).
5. Clip c52 (sprecher.mp4, V1) mit der Maus ausgewählt, dann „mach das hier mal lauter und n bisschen
   schneller" gesendet. Claude begann (19 s „Boondoggling"), dann war die Instanz weg. Im gespeicherten
   Projekt stand c52 noch auf Lautstärke 1,0 / Tempo 1,0, das Ergebnis kenne ich also nicht.

Messfühler: Ich habe per `MutationObserver` mitgeschrieben, wann `.claude-did` (Hinweis in der Vorschau) und `.touched`
(Hervorhebung in der Timeline) im DOM erscheinen, damit ich nicht auf Bildschirmfotos angewiesen war.

## 2. Was gut war

- Der Chat läuft sofort, ist im Projektordner gestartet und kennt das Projekt (Skills `video-design`, `grafiken` wurden
  für den Titel von selbst geladen, Titel im Projekt-Design, nicht in irgendeiner Standardoptik).
- Verständnis trotz Tippfehlern und Umgangssprache („nen titel", „kuerzer", „n bisschen") war da; Antworten sind kurz,
  deutsch, sagen was/wo (Clip-ID, Spur, Zeit).
- **Rückgängig für Claudes Änderung ist ein einziger Schritt**: Auftrag 3 bestand aus Kürzen und Ausblenden
  (Claude hatte `edit` mit zwei Befehlen), ein Strg+Z hat beides zurückgenommen, Strg+Umschalt+Z hat beides
  wiederhergestellt. Genau das, was ein Mensch erwartet.
- Hinweis in der Vorschau „Claude: …" erscheint tatsächlich (4,5 s), und die Timeline-Hervorhebung (`touched`) wird gesetzt.
  Die Idee ist richtig.
- Der Titel erschien in der Timeline und der Vorschau ohne Neuladen, ohne dass ich etwas tun musste.
- Rechtsklick-Menü im Terminal hat laut Quelltext Kopieren / Einfügen / Alles auswählen / „Claude neu starten";
  Strg+C kopiert bei Auswahl, sonst geht es an Claude (Quelltext `src/ui/Terminal.tsx`, im Betrieb nicht ausprobiert).
- „Claude neu starten" taucht auch als Knopf auf, wenn der Prozess endet.

## 3. Bugs

### B1 (stört): Anleitung im Projekt-`CLAUDE.md` nennt ein Werkzeug, das es nicht gibt
- Schritte: „mach mir bitte nen titel …" in den Chat.
- Erwartet: Claude ruft `edit` mit Befehl `add_clip` auf.
- Tatsächlich: Im Terminal stand `Error: No such tool available: mcp__vvps__add_clip`, danach zwei weitere Versuche.
  Das kostet Zeit (der Auftrag dauerte 3 min 15 s) und zeigt dem Menschen rote Fehler im Chat.
- Fundstelle: `src-tauri/templates/CLAUDE.md`: „Titel, …: `list_graphics`, dann `add_clip` mit `media: "g:…"` und `params`". `add_clip`
  ist ein Befehl innerhalb von `edit` (siehe `commands.rs`), kein MCP-Werkzeug. Formulierung „dann `edit` mit dem Befehl `add_clip` …"
  oder ein Beispiel-JSON würde den Fehler vermeiden. (Der Chat lief hier mit dem kleinen Modell „Haiku 5.5", das ist
  anfälliger für so etwas, aber für Anleitungen sollte es egal sein.)

### B2 (klein): Hinweistext „Claude: …" zeigt interne IDs statt menschlicher Sprache
- Beobachtet: „Claude: Clip c70 auf V3 von 0.00s bis 3.50s" und „Claude: Clip c68 geändert (+1 weitere)".
- Erwartet: „Claude: Titel „Mein Test" eingefügt (V3, 0 bis 3,5 s)" bzw. „Claude: Form gekürzt und mit Ausblendung versehen".
- Clip-IDs (`c70`) kennt der Mensch nicht, sie stehen nirgends in der Oberfläche; dazu Punkt statt Komma bei Zeiten. Fundstelle: `src-tauri/src/editor.rs` (`run`, Rückgabetexte), Weitergabe in `tools.rs:163/190`.

### B3 (klein, nicht sicher einzuordnen): Hinweis kam zu einem unerwarteten Zeitpunkt
- Beim zweiten Auftrag lief mein Beobachter 45 s nach Absenden erst das „Clip c70 auf V3 von 0.00s bis 3.50s" – das ist der
  Clip vom **vorherigen** Auftrag, den Claude zu diesem Zeitpunkt nicht geändert hat (c70 blieb 0 bis 3,5 s). Möglich: Claude hat ihn
  mit einem Werkzeug „angesehen/verschoben ohne Änderung", oder der Hinweis vom Auftrag davor kam verspätet. Nicht weiter untersucht. Wenn
  das so ist, steht in der Vorschau etwas, das nicht zum aktuellen Auftrag passt.

### B4 (klein): Hängender Tooltip im Medienfenster
- Auf den ersten Bildschirmfotos steht über der ganzen Zeit ein Tooltip („C:\Users\…\greenscreen.mp4 – Ziehen oder Doppelklick: auf die Timeline"),
  der nie verschwindet, auch nach 15 Minuten und nach Aktionen im Fenster. Wahrscheinlich blieb er von einer vorherigen Mausbewegung (Testwerkzeug) hängen,
  aber sicher ist das nicht: Es sah in Bild `s0.png` bis `u2.png` gleich aus, bis ich ein Clip ausgewählt habe (dann war er weg). Nicht reproduziert.

## 4. Was fehlt (nach Wichtigkeit)

1. **Wartezeit sichtbar machen (mittel).** Ein einfacher Auftrag brauchte 1,5 bis 3,5 Minuten. Im Terminal steht nur „Catapulting… (1m 6s)",
   „Considering…", also kein Hinweis, was Claude gerade tut („liest Projekt", „schneidet", „prüft Bild"). In den Tool-Aufrufen steht nur
   „Called vvps 2 times" (zusammengefaltet). Premiere/Resolve zeigen laufende Vorgänge als Fortschritt. Vorschlag: eine
   schmale Statuszeile über dem Terminal („Claude arbeitet: schneidet Spur V3 …" / Stoppknopf) aus dem MCP-Verlauf; Aufwand mittel.
2. **Aufträge ohne Tippen: Schnellaktionen/Vorschläge (mittel).** Der Mensch muss jeden Satz selbst formulieren und wissen,
   was Claude kann. Gewünscht: eine kleine Leiste „Claude bitten" über oder unter dem Terminal mit Aufträgen wie
   „Titel hinzufügen", „Sprechpausen schneiden", „Untertitel", „diesen Clip kürzer" (bei Auswahl), „Aufräumen/Mischen", die einen
   vorbereiteten Satz **ins Eingabefeld legen** (nicht abschicken). Kdenlive hat so etwas nicht, Premiere/Resolve haben dafür
   die Arbeitsbereiche; hier ist es der Ersatz für das, was Claude sonst nur über Freitext bekommt.
3. **Dem Chat zeigen, was der Mensch meint (klein–mittel).** „Das hier" meint laut Anleitung den ausgewählten Clip oder die Playhead-Position; der Mensch sieht
   nirgends, dass Claude das **weiß**. Idee: Beim Klick auf einen Clip erscheint im Terminalkopf ein Chip „Auswahl: sprecher.mp4 (V1, 2:12–6:28)", der
   per Klick als Text in die Eingabe eingefügt wird; gleiches für „Bereich I/O" und Marker. Ebenso **„Bild an Claude schicken"**:
   ein Menüpunkt „Dieses Bild an Claude" (aktuelles Vorschaubild als Datei in den Projektordner legen und den Pfad ins Eingabefeld schreiben),
   statt dass man selbst ein Bildschirmfoto machen muss. Bilder per Strg+V gehen im Terminal nicht: `Terminal.tsx` schluckt Strg+V
   (Z. 55) und fügt nur Text ein. Aufwand klein bis mittel.
4. **Spur-/Clip-Namen in Claudes Antworten (klein).** Er spricht von „c68", „V3"; der Mensch hat in der Oberfläche nur Medienname und Spurname. Die Anleitung
   sollte verlangen: erst Name/Zeit, dann ID in Klammern, und beim Deuten von „zweiter Clip" eine kurze Rückfrage oder
   die Deutung nennen *vor* dem Schnitt.
5. **Mehrere Chats / Verlauf (klein–mittel).** Es gibt keinen Ort, an dem die bisherigen Änderungen von Claude als Liste stehen
   („14:25 Titel eingefügt", „14:36 Form gekürzt"), mit Rückgängig je Eintrag. Das Verlaufsfenster von Rückgängig bietet
   so etwas vielleicht schon; ich habe es nicht gefunden. Premiere: Verlauf-Bedienfeld; Aufwand klein, wenn Store-Schritte schon Namen haben.

## 5. Was ich verbessern würde

- **Terminal-Breite**: Das Terminal ist bei 1400×900 nur ~364 px breit (45 Zeichen). Claude-Ausgaben (Listen, Pfade, Fehlermeldungen) brechen
  ständig um, Tabellen zerreißen. Das Terminal sollte sich breiter ziehen lassen (Griff zwischen Vorschau und Terminal prüfen, ob es einen gibt)
  oder einen Knopf „Terminal groß" bekommen (halbe Fensterbreite). Ich habe das Ziehen nicht ausprobiert.
- Beim Auswählen eines Clips öffnet sich die Eigenschaften-Leiste und **verkleinert die Vorschau stark** (aus 740 px wurden 430 px): Das ist beim
  Zuschauen, während Claude schneidet, hinderlich, weil man auch Claudes Änderungen in einer kleinen Vorschau sieht. Der Mensch muss dazu die Leiste schließen.
- `claude-did`-Hinweis nur 4,5 s sichtbar und nur in der Vorschau. Wenn der Mensch gerade auf die Timeline schaut oder der Hinweis
  mit dem nächsten überschrieben wird, verpasst er ihn. Hilfreich: der letzte Hinweis bleibt als Zeile unter dem Terminal stehen, bis der nächste kommt.
  Die Timeline-Hervorhebung dauert nur 1,6 s (`App.tsx:173`); bei einem Zoom oder wenn die Spur außerhalb des Bildes liegt (siehe unten)
  sieht man sie nicht.
- Die Timeline zeigt in diesem Fenster nur V3, V2 und eine halbe V1; Claude änderte Clips, die man ohne Scrollen nicht sieht. Die Timeline sollte beim
  Hervorheben (`touched`) die geänderte Spur/Clip in den Sichtbereich rollen.
- Der Chat startete mit Claude Code-Vorschlägen im Eingabefeld („Try write a test for <filepath>", später „exportiere das video" als graue Vorgabe):
  Vorschläge wie „exportiere das video" laden den Menschen ein, mit Tab etwas auszulösen, das er nie wollte. Sollte aus oder durch VVPS-eigene Vorschläge ersetzt werden.
- Das kleine Modell (Haiku 5.5) wird für den Editor benutzt; mit 1 bis 3 Minuten je Schnitt ist die Geschwindigkeit
  eher ein Problem der Rechnerlast (fünf weitere Tester) als des Modells. Trotzdem: Eine Einstellung „Modell" im Menü wäre sinnvoll.
- Jeder Auftrag verbraucht das Konto des Besitzers ohne Anzeige. Eine kleine Anzeige der Sitzung (Modell, Kosten oder Nutzung) fehlt in der App.

## 6. Sonstige Auffälligkeiten

- **Die Testinstanz ist während des Tests gestorben.** Um ca. 14:41 (Claude arbeitete an Auftrag 4) lief das Fenster noch; um ca. 14:50 antwortete kein
  Debug-Port 9300 bis 9312 mehr (`ECONNREFUSED`), kein `vvps.exe` mit Port, die gespeicherte Projektdatei wurde zuletzt 14:40 geschrieben. Gleichzeitig liefen `cargo.exe` und neue
  `vvps-test.exe`-Prozesse, andere Tester haben also offenbar ebenfalls ihre Instanz verloren, wahrscheinlich hat ein Neubau/Neustart von außen sie beendet.
  Ich habe nichts beendet oder neu gestartet. Ich kann nicht sagen, ob es ein Absturz von VVPS war oder ein Eingriff von außen. Wenn es ein Absturz war: kritisch.
- Zeiten (Rechner hoch ausgelastet): Aufträge 83 s, 195 s, 104 s; mein eigenes Node-Werkzeug brauchte teils über 60 s je Aufruf.
- Der Chat läuft im Modus „auto mode on" (`pty_start` mit `autoAllow`): Es kam keine einzige Berechtigungsabfrage, also nichts zu bestätigen/zu notieren.
  Es erschien auch keine Vertrauensabfrage („Do you trust …").
- Das Terminal zeigt das Modell („Haiku 5.5") und den Pfad nur abgeschnitten („~\AppData\Local\Temp\claude\s…"): Der Mensch sieht nicht, in welchem Projektordner Claude gerade arbeitet.

## 7. Nicht geprüft / Grenzen des Tests

- Aufträge 5 (Sprechpausen schneiden, `sprecher.mp4`), 6 („Mach es cineastischer"), 7 (selbst eingreifen, während Claude arbeitet), 8 (Marker als
  Arbeitsauftrag) – **nicht gestellt**, weil die Instanz nicht mehr erreichbar war. Ob Claude zwischenzeitliche Änderungen des Menschen mitbekommt (die Anleitung sagt „lies den Stand neu"), ist offen.
- Auftrag 4 („das hier") nur gesendet; Ergebnis unbekannt. Ob Claude `selected` aus `get_project` benutzt hat, weiß ich nicht.
- Rechtsklick-Menü im Terminal (Kopieren/Einfügen), Mausrad-Scrollen, Größe ändern, „Claude neu starten" und das Verhalten des Gesprächs nach Neustart
  (`session.rs`: Fortsetzen) – nur im Quelltext gelesen, nicht bedient.
- „Hinweis in der Vorschau" und „Hervorhebung" habe ich nur über das DOM gemessen (Auftreten und Zeit), nicht mit eigenen Augen live gesehen; die
  Bildschirmfotos waren wegen Rechnerlast zu langsam (> 10 s je Foto), um die 1,6 s der Hervorhebung zu erwischen.
- Kein Export, keine Prüfung des Bildes aus Auftrag 2 bei Playhead 0 (bei 0 s sah ich den Titel nicht, wohl wegen Einblendung; bei 1,2 s ja).
- Ob die Wahl „zweiter Clip = V3" ein Modellfehler oder eine vernünftige Deutung ist, ist Geschmackssache; ein Mensch meint meist die Hauptspur.
