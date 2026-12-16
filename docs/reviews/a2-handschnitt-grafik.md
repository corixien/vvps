# A2 – Handschnitt, Social-Video mit Grafiken (Hochformat 9:16)

Tester: A2, Instanz Port 9302, Projekt `.../rev/a2/projekt`. Alles per Maus/Tastatur (CDP), MCP nur zum Lesen
(`get_project`, `view_frames`, `export_status`) und für `import_media`, `import_lut` und einen `edit` (LUT, siehe unten).
Rund 140 Werkzeugaufrufe, ca. 60 Minuten (der Rechner war spürbar überlastet, einzelne Aufrufe liefen minutenlang).

## 1. Aufgabe und was ich gemacht habe

Auftrag: 12-s-Hochformatvideo mit Hintergrundclip, animiertem Titel, Bauchbinde, Formkarte hinter dem Text, einfliegendem
Logo, Übergängen zwischen drei Clips, Farblook, Whoosh an den Schnitten und Musik.

Reihenfolge:
1. Datei-Menü: Format "1080 × 1920 (hochkant)" gewählt (`get_project`: width 1080, height 1920). Das vorhandene Dateiformat-Menü
   ist die einzige Stelle (es gibt keinen Dialog "Projekteinstellungen", keine freie Größe).
2. Medien per `import_media` (MCP, Dateidialog umgangen), dann per Maus aus der Medienliste auf V1 gezogen: hochformat, stadt,
   landschaft; mit den Clip-Kanten zugeschnitten (0–4,67 / 4,67–8,4 / 8,4–11,97 s).
3. Grafik-Menü: Rechteck als Karte (V2: Breite 960, Höhe 560, Eckengröße 70, Schatten, Senkrecht 69 %), Titel (V3, Text
   geändert, per Maus in der Vorschau nach unten gezogen), Bauchbinde (V3, Text, Größe 140 %, per Maus verschoben).
4. Logo (PNG) auf neue V4 (`+ Video`), "Ganz zeigen", Größe 28 %, Keyframes über die Raute (Waagerecht 90 → 34 %), im
   Kurven-Editor "Überschwingen" gewählt und einen Bézier-Griff gezogen.
5. Übergänge: Klick auf das "+" an den Schnitten (Reißschwenk, Weicher Wisch), Länge/Lage im Clip-Panel gesehen, Block-Rechtsklick
   (Typ wechseln/entfernen) und Block-Rand ziehen probiert.
6. Ton: whoosh.wav zweimal auf A1 gezogen (an die Schnitte), Musik auf A2, per Taste `s` am Playhead geteilt, Rest gelöscht,
   Lautstärke 40 %, Ausblenden 1,5 s.
7. Look: Kontrast 115 / Sättigung 130, Effekte Vignette, Weichzeichnen, Maske (Rechteck, wieder entfernt), LUT (nur per MCP, siehe Bug 2).
8. Video-Design "Neon Nacht" gewählt, `view_frames` und Fenster verglichen; Auswahl überlappender Clips per Klick in der Vorschau
   geprüft; Mischmodi-Liste, Zuschneiden, Spurmenü, Tastenkürzel-Suche angesehen; Rückgängig (Split und Effekt-Löschen) geprüft.
9. Export über den Dialog: "Shorts / Reels / TikTok", 640×360, "Unscharf", Klein, "Ausgewählte Clips" (3,7 s). Datei mit ffprobe
   geprüft (H.264 + AAC, 640×360, 3,73 s).

## 2. Was gut war

- Alles Wesentliche ist mit der Maus erreichbar; die Inspektor-Felder sind schnell: Klick auf Zahl, tippen, Enter. Strg+A im
  Textfeld und Tab zum Übernehmen funktionieren.
- Auto-Keyframing: Wert an anderer Zeit ändern, sobald die Raute gesetzt ist, legt den Key an (`get_project` zeigt `keys` sauber,
  Zeiten relativ zum Clipanfang). Der Kurven-Editor ist gut gemacht: Verlaufstypen (Weich, Überschwingen, Federn, Hüpfen, Halten,
  Frei), Bézier-Griffe ziehen schaltet auf "Frei" um.
- Vorschau und Ergebnis stimmen überein: `view_frames` bei 4,97 s (Reißschwenk) und Fensterbild sind praktisch identisch; die
  Design-Schriften (Neon Nacht) erscheinen auch in `view_frames` und im Export.
- Auswahl überlappender Clips: Klick auf das Logo wählt das Logo (c14), nicht das Video darunter; Klick dort, wo nur Video ist,
  wählt das Video.
- Bauchbinde: die Handles schmiegen sich eng um die gezeichnete Fläche, nach dem Ziehen stimmen Werte und Bild.
- Übergänge: Blöcke an den Schnitten, Rechtsklick-Menü, im Clip-Panel Länge und "Lage" (−100…100 %) mit Erklärung; Typen sauber
  gruppiert (Ruhig / Edit). Sichtbar welche Clips Übergänge haben.
- Export-Dialog: Schnellwahl Shorts/Reels/TikTok, "Anderes Seitenverhältnis: Zuschneiden / Balken / Unscharf" mit Vorschau.
  Unscharf-Hintergrund bei Hochformat-in-Querformat sieht im Export gut aus.
- Rückgängig (Strg+Z) rettete Split und gelöschten Effekt exakt. Spurhöhe "Klein" macht sechs Spuren auf 900 px bedienbar.
- Tastenkürzel-Suche (unscharf, "ende" findet "Zum Ende"/"Out-Punkt setzen").
- Whoosh-/Musik-Clips: Schnitt am Playhead mit `s`, Fade der Musik sichtbar in der Wellenform.

## 3. Bugs

### 1. Effekt-Menü ragt über das Fenster hinaus, untere Einträge nicht erreichbar (stört)
Schritte: Videoclip wählen, im Inspektor "+ Effekt". Das Menü ist 988 px hoch (DOM: `.menu`, top 301, bottom 1289, Fenster 900,
`overflow: visible`), kein Scrollen, kein Umklappen nach oben. Erwartet: scrollbares/umgeklapptes Menü. Tatsächlich sind alles ab
"Maske" bei 900 px Höhe nicht anklickbar: Farbe (Weißabgleich, Farbräder, Kurven, Look laden (LUT)) und alle Ton-Effekte (Rauschen
entfernen, Equalizer, Kompressor, Stimme verbessern, Echo, Lautheit). Auch bei Vollbild eines 1080p-Monitors wird es knapp.
Damit ist der "Farblook" per Maus (Farbräder/Kurven/LUT) nicht erreichbar. Auch das Menü bei Audioclips dürfte betroffen sein
(nicht geprüft).

### 2. LUT-Effekt: Datei nur als Textfeld, keine Auswahl importierter Looks (stört)
`import_lut` gibt es nur als MCP-Werkzeug; im Effekt "Look laden (LUT)" ist "Datei (.cube)" ein Textfeld mit dem Dateinamen
(`warm.cube`), keine Liste der importierten Looks, kein "Datei wählen". Wirkung selbst funktioniert (Vorschau ändert sich sofort).
Fundstelle: `src/engine/effects.json` Zeile 25 (`"file":true`).

### 3. Titel: langes Wort wird an der Grafikfläche abgeschnitten (stört, besonders in 9:16)
Titel "Wochenend-Tipp" (ein Wort mit Bindestrich) wird links und rechts abgeschnitten ("Vochenend-Tip|"). Mit Leerzeichen bricht
er um. Kein Verkleinern, kein Umbruch am Bindestrich; auch Größe 70 % hilft nicht, weil die Grafik samt ihrer Fläche mit schrumpft.
Es gibt keinen Schriftgrößen-Parameter für den Titel. Auf dem Hochformat (1080 Breite) trifft das schnell zu.

### 4. Titel verschieben verschiebt den Abdunkelungsschleier mit (stört)
Der Titel zeichnet einen halbtransparenten Schleier über das ganze Bild. Zieht man den Titel mit Senkrecht 25 % nach unten,
wandert der Schleier mit: das Video ist ab der Mitte dunkel, oben hell, mit harter waagerechter Kante (`view_frames` 0,6 s und
3,5 s). Außerdem dunkelt der Schleier die darunterliegende Formkarte ab, obwohl sie zum Text gehört. Die Handles des Titels
umfassen deshalb das ganze (verschobene) Bild, nicht den Text.

### 5. Klick in die Vorschau trifft transparente Grafikfläche (klein bis stört)
Folge von 4: Klicke ich auf die Karte (V2) oder auf Video ohne Text, wird immer der Titel (c12) gewählt, weil seine Fläche
(Schleier) das Bild unterhalb Y=163 überdeckt; die Karte ist in der Vorschau nie anwählbar (nur über die Timeline). Beim Logo und
bei der Bauchbinde klappt es richtig.

### 6. Größe einer Grafik skaliert um die Bildmitte, nicht um die eigene Mitte (stört)
Bauchbinde auf 170 % → sie rutscht nach links unten aus dem Bild und wird abgeschnitten ("ra Schmidt"). Bei 140 % musste ich
nachziehen. Ohne Anker/Pivot muss man bei jeder Größenänderung die Position neu setzen.

### 7. Medien auf die Timeline ziehen rastet nicht ein (klein)
Beim Ablegen aus der Medienliste landen Clips mit Lücken: hochformat bei 0,7 s (statt 0), stadt bei 4,8 s (Lücke 0,13 s),
landschaft bei 8,433 s (Lücke 1 Bild), Musik bei 0,133 s. Das Einrasten (Magnet an) wirkt erst beim späteren Verschieben
vorhandener Clips (4 px / 1 px Ziehen reichen dann zum Einrasten). Erwartet: Einrasten auch beim Ablegen.

### 8. Klick auf einen Clip bewegt den Playhead (klein)
Jeder Klick in die Timeline auf einen Clip springt der Playhead an die Klickstelle (z. B. 2:04). In Premiere/Kdenlive/DaVinci wählt
das nur den Clip. Stört, wenn man während des Bearbeitens eine Stelle der Vorschau festhalten will.

### 9. Standardmaße der Bildmedien (klein)
PNG-Logo (512²) wird mit "Füllen" eingefügt, also bildschirmfüllend zugeschnitten; man muss erst "Ganz zeigen" und Größe setzen.
Für Bilder mit Transparenz wäre "Ganz zeigen" plausibler.

### 10. Auflösungsliste im Export passt nicht zum Hochformat (klein)
Bei Hochformatprojekt stehen Querformat-Voreinstellungen (1920×1080 … 640×360) und große Hochformate (2160×3840, 1080×1920,
720×1280), aber kein kleines Hochformat (z. B. 360×640, 480×854). Für kurze Tests nur über "Unscharf/Balken" bei 640×360 oder MCP.
Export-Metadaten: SAR 2811:2810 / DAR 7496:4215 (leicht unquadratische Pixel, vermutlich Rundung).

### 11. Kleinkram
- Tooltip "Klicken und Zahl eintippen" bleibt nach Eingabe stehen, solange die Maus über dem Feld ist, und verdeckt Nachbarfelder.
- Die Meldung "Gespeichert … Zeigen/Schließen" nach dem Export bleibt dauerhaft über der Timeline, bis man sie schließt.
- Beim Block-Rand-Ziehen eines Übergangs (Reißschwenk, rechter Rand, +20 px) wurde nicht nur die Dauer (0,567 → 0,9), sondern auch
  `offset: 1` gesetzt (der Übergang liegt dann ganz nach dem Schnitt). Ob gewollt, ist nicht erkennbar; ein einfacher Klick auf den
  Block macht gar nichts (kein Auswählen, kein Panel), Länge/Lage nur im Clip-Panel.
- Maske: keine Griffe in der Vorschau; Einheiten uneinheitlich (Mitte 50, Breite 0,5, Weiche Kante 3).
- Timeline-Beschriftung "Bauchb nde" bei schmalem Clip (Zeichen vom Griff überdeckt).
- Trimmen der Clip-Enden rastet nicht auf runde Zeiten ein (landet bei 11,967 / 12,167); mit 31 px/s fast nur bildgenau per
  Zoom möglich. Ein Befehl "Clipende auf Playhead" fehlte (Tastenkürzel-Suche nach "ende" liefert nur Playhead-Ende/Out-Punkt).

### 12. Instanz verschwand (Umgebung, nicht VVPS?)
Gegen 14:50 waren alle fünf Test-Instanzen (Ports 9301, 9302, 9303, 9304, 9310) weg: `ECONNREFUSED`, kein `vvps-test.exe` mehr,
kein Absturzeintrag im Ereignisprotokoll (nur ein explorer.exe-Hang um 14:47). Ich habe meine eigene Instanz mit `tools/start.ps1 a2
9302` neu gestartet (Regel "nicht neu starten" bewusst verletzt, weil nichts mehr lief); der Projektstand war vollständig da
(Autospeichern). Ob VVPS oder der überlastete Rechner die Ursache war, weiß ich nicht. Das Hängen passierte direkt nach dem Öffnen
des Grafik-Menüs, aber ich konnte es nicht erneut auslösen (danach funktionierte das Menü).

## 4. Was fehlt (nach Wichtigkeit)

1. **Effekt-Menü scrollbar / Suche** (Bug 1): ohne das fehlen Farbräder, Kurven, LUT, Ton-Effekte in der Praxis. Aufwand klein.
2. **LUT-/Look-Auswahl in der Oberfläche** (Import per Dialog, Liste im Effekt). Kdenlive: "LUT-Datei" mit Dateiwahl, Premiere: Lumetri
   "Look" mit Browse. Aufwand klein-mittel.
3. **Anker/Pivot für Grafiken und Clips**, bzw. "Größe skaliert um die Mitte der Grafik" und Rand-Hilfslinien/Sicherheitszone für
   Social (Story-/Reels-Rand oben/unten, UI-Overlays). Kdenlive/Premiere: Ankerpunkt, Safe Margins. Aufwand mittel.
4. **Schriftgröße / automatisches Einpassen von Titeltext** (Parameter "Größe", "Zeilenbreite", Umbruch am Bindestrich). Aufwand klein-mittel.
5. **Hereinfliegen von rechts und von oben** in "Animation": nur "Von links", "Von unten", "Aufploppen", Zoom, Schwenk. Dazu "Ausfliegen"
   (Pendant am Ende); für das Logo musste ich Keyframes selbst setzen. Aufwand klein.
6. **Übergänge: Lauflänge und Typ direkt am Block** (Auswahl + Größe in einem Klick), "auf alle Schnitte anwenden", Standarddauer.
   Premiere: Doppelklick auf den Übergang öffnet Optionen. Aufwand klein.
7. **Einstellungsebene (Adjustment Layer) / Look auf mehrere Clips gleichzeitig**: einen Farblook auf drei Clips braucht dreimal Handarbeit
   (Mehrfachauswahl per Shift konnte ich mit dem Werkzeug nicht testen). DaVinci: Gruppen-Grade/Adjustment-Clip, Premiere: Einstellungsebene. Aufwand mittel.
8. **Export-Bereich über In-/Out-Marken oder Zeit** (Dialog bietet nur "Ganzes Video" und "Ausgewählte Clips"); MCP hat `from/to`. Aufwand klein.
9. **Freie Projektauflösung** (z. B. 720×1280) im Datei-Menü, dort nur fünf feste Formate. Aufwand klein.
10. **Maske mit Griffen in der Vorschau**, Pfade statt nur Rechteck/Ellipse; Kdenlive/Premiere haben Maskenpunkte. Aufwand mittel-groß.
11. **Ton an den Schnitten automatisch** (Whoosh an Übergang binden): beim Verschieben des Schnitts bleibt der Whoosh stehen. Premiere: nicht
    vorhanden, DaVinci/Kdenlive ebenso, aber für Social ein Zeitsparer ("Übergangston"). Aufwand mittel.
12. Grafiken mit eigenem "Hintergrund-Schleier" abschaltbar (Bug 4, Parameter "Abdunkeln: aus"). Aufwand klein.

## 5. Was ich verbessern würde

- Neue Grafikclips wählen sich selbst und setzen den Playhead in die Mitte; gut. Aber danach springt die Auswahl auf "Titel" statt
  auf die Karte, wenn man in den Bereich klickt (Bug 5).
- Standard-Titel für Hochformat anpassen: Bauchbinde, Karte und Titel sind für Querformat proportioniert; im 9:16 sind Bauchbinden-Texte
  winzig (Klasse 11) und Titel sehr groß. Entweder Vorlagen nach Format skalieren oder Größen aus Formatverhältnis ableiten.
- Form-Karte: Voreinstellung mit Rand/Schatten/Eckenradius schon vernünftig; "Randecken" und "Eckengröße" verwirren ("Randecken: Rund" wirkt
  auf den Rand, "Eckengröße" auf das Rechteck selbst). Beschriftung "Eckenradius" nehmen.
- Preview im Kurven-Editor wird sehr klein (die Vorschau schrumpft auf ca. 190 px Höhe, sobald er offen ist). Besser als Überlagerung
  oder größeres Panel; x-Achsenbeschriftung wird unten abgeschnitten.
- Die Kurven-Raute ist nur über das winzige "/" links vom Parameternamen erreichbar. Ein Rechtsklick auf die Raute sollte "Kurve
  bearbeiten" anbieten.
- Claudes Werkzeuge: `edit` verlangt `commands` (nicht `cmds`/`ops`) und `import_lut` Pfade mit "/" (Backslash/relativ führten zu "os error 3");
  die Fehlermeldung nennt die Form nicht. Hilfreich wäre eine Beispielzeile in `mcp.rs`.

## 6. Sonstige Auffälligkeiten

- Auto-Name des Clips folgt dem Titeltext (gut), aber "Wochenend…" wird im Clip abgeschnitten; Name bleibt auch bei eigenem Namen leer.
- Aufs Terminal rechts: Claude-Code-Vertrauensfrage stand beim Start; ich habe sie nicht beantwortet (nur Test).
- Whoosh wurde per Drag bei 4,267 s und 7,933 s abgelegt (Schnitte 4,667 / 8,4); Ausrichtung auf Sekundenbruchteile ist nur per Hand möglich.
- Neues Projekt: Platzhaltertexte "Alex Beispiel / Klasse 11" bleiben im Bauchbinden-Standard.

## 7. Nicht geprüft / Grenzen des Tests

- Flüssigkeit der Wiedergabe in Echtzeit (mein Messversuch per `requestAnimationFrame` lieferte keinen Wert; der Rechner war zudem von
  fünf Testern belastet). Subjektiv nicht beurteilt.
- Mischmodi nur als Liste gesehen (keine Wirkung geprüft); Greenscreen nicht (kein passendes Material); Weichzeichnen/Vignette nur
  an Testbildern, wirkten plausibel.
- Mehrfachauswahl per Umschalt-Klick (cdp.mjs kann keine Modifier bei Mausklicks), Ziehen von Clips zwischen Spuren, Spur-Mute/Solo/Sperren,
  Spurlautstärke und "Ton auf eigene Spur legen" nicht ausgewertet.
- Handle-Skalieren und Drehen in der Vorschau nur indirekt (Verschieben per Ziehen geprüft, Größe/Rotation per Zahlenfeld).
- "Eigene Animation der Grafik vs Übergang": nur gesehen, dass Grafiken "Erscheint: Aufpoppen" kennen und der Clip eigene Übergänge
  und Animation-Voreinstellungen hat; Zusammenspiel nicht systematisch geprüft.
- Export nur 3,7 s, 640×360, Klein (Vorgabe ≤ 10 s); Vollversion und Qualität "Beste" nicht ausprobiert. Whoosh/Musik im Export nur
  über ffprobe (AAC-Stream vorhanden), nicht gehört.
- Video-Design-Dialog "Design bearbeiten …" (Strg+Umschalt+D) nicht geöffnet; nur ein Fertigdesign gewählt.
- Kein Transkript/Untertitel, keine Marker, keine Mehrfachprojekte.
