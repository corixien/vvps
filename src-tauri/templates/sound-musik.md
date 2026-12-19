---
name: sound-musik
description: Sounds, Soundeffekte und Hintergrundmusik aus der Bibliothek holen und einsetzen. Nutzen bei Musik, Whoosh, Einschlag, Klick, Aufbau, Stimmung, Quellenangaben.
---

# Sounds und Musik

Die Bibliothek liegt im Ordner `.vvps\library` des Benutzers: `sfx/<art>/` für kurze Sounds,
`musik/<stimmung>/` für Musik, `eigene/` für Dateien des Menschen. Jede Datei heißt so, dass man sie
erkennt: `<art>_<titel>_<sekunden>s_<lizenz>_<quelle>`.

- **Suchen:** `search_library` mit `query` (deutsch oder englisch), `kind` (`sfx` oder `musik`),
  `category` (Art oder Stimmung), `min_seconds`/`max_seconds`, `bpm_min`/`bpm_max`. Die Qualität
  (0 bis 100) ist gemessen (Übersteuerung, Stille, Länge), nicht gehört. Vom Menschen bewertete
  Treffer stehen weiter oben. Zeilen mit „empfohlen“ in den Stichworten sind die saubersten.
- **Einsetzen:** `use_library` mit `id`, `at` und optional `track`, `volume`, `duration`, `fade_in`,
  `fade_out`. Die Lautstärke ist schon auf den richtigen Pegel gebracht (`volume` ist ein Faktor
  darauf). Der Ton landet auf einer freien Tonspur.
- **Nichts Passendes?** Erst weitersuchen, dann laden, siehe „Weitersuchen“ unten. Laden ist immer
  nur für das, was du wirklich einsetzt: nie auf Vorrat, nie zehn Kandidaten, nach Möglichkeit ein
  Stück, bei Musik höchstens zwei zur Auswahl.
- **Quellenangaben:** Musik von Kevin MacLeod und andere CC-BY-Stücke verlangen eine Nennung. Beim
  Export legt VVPS eine `<Video>-Quellen.txt` neben das Video. Sag dem Menschen am Ende kurz, dass
  die Zeilen aus `get_credits` in die Videobeschreibung gehören. CC0-Sounds brauchen nichts.

## Weitersuchen (wenn die Bibliothek nichts Passendes hat)

Was einmal geladen ist, bleibt in der Bibliothek und steht in jedem Projekt zur Verfügung. Die Bibliothek
wächst also mit dem, was gebraucht wird. Reihenfolge:

1. **Bibliothek noch einmal lockerer suchen:** andere Wörter, `category` weglassen, Länge ausweiten.
2. **`find_online_sounds`** (Openverse). Das ist schon ein Sammeldienst für **Freesound, Wikimedia Commons und
   Jamendo**, nur CC0 und CC BY. Suchwörter englisch, kurz und beschreibend. `fetch_online_sound` lädt
   einen Treffer.
3. **Weitere Quellen per Websuche/Seitenabruf**, wenn Openverse nichts Brauchbares hat. Eine Datei von dort
   nimmt `add_sound_from_url` auf (Direktlink auf die Audiodatei, `page` = Seite mit der Lizenz). Bekannte,
   unkomplizierte Orte (alle ohne Konto):
   - **incompetech.com** (Kevin MacLeod, CC BY 4.0, über 2000 Musikstücke): Suche nach Genre und Stimmung auf
     `incompetech.com/music/royalty-free/music.html`; Dateien liegen unter
     `https://incompetech.com/music/royalty-free/mp3-royaltyfree/<Titel>.mp3`. Quellenzeile:
     `"<Titel>" Kevin MacLeod (incompetech.com), Licensed under Creative Commons: By Attribution 4.0 License`.
   - **audionautix.com** (Jason Shaw, CC BY, Musik nach Stimmung und Genre sortiert; Lizenzhinweis auf der Seite lesen).
   - **ccMixter** (Musik und Instrumentals, per Abfrage ohne Konto): Abruf
     `http://ccmixter.org/api/query?f=json&limit=10&lic=by&tags=instrumental,ambient` (`lic=zero` für CC0; Stichworte
     wie `ambient`, `cinematic`, `upbeat`, `drums`). Jeder Treffer nennt `files[].download_url`, `license_name`,
     `file_page_url`. Nur nehmen, wenn `license_name` Attribution (CC BY) oder Zero ist, nie NonCommercial.
   - **Internet Archive** (`archive.org/advancedsearch.php`, `mediatype:audio`): Lizenz je Eintrag, nur
     `licenseurl` mit `/by/` oder CC0/`publicdomain`; Einträge mit `nc`, `nd` oder `sa` auslassen.
   - **OpenGameArt.org** (Soundeffekte und Musik, Suche nach Lizenz filterbar; bei jedem Eintrag steht CC0 oder
     CC-BY): nur CC0 und CC-BY nehmen, nicht „OGA-BY“, GPL oder CC-BY-SA.
   - **Wikimedia Commons** (`commons.wikimedia.org`, Dateiseiten nennen die Lizenz): CC0 oder CC BY, nicht CC BY-SA.
   - **Kenney.nl** (Soundpakete, CC0): kommen als Zip. Die kann `add_sound_from_url` nicht aufnehmen. Dem
     Menschen die Seite nennen, er legt die entpackten Dateien in den Ordner `eigene` der Bibliothek.
   - **Freesound.org** direkt braucht ein Konto: nur über Openverse gehen (siehe 2).
4. **Immer die Lizenz auf der Seite selbst lesen**, nicht der Suchmaschine glauben. Erlaubt sind nur CC0 und
   CC BY (3.0 oder 4.0). **Nicht** nehmen: CC BY-SA, NC (nicht kommerziell), ND, „Royalty Free“ mit eigenen
   Bedingungen (Pixabay, Mixkit, Zapsplat, Epidemic, Bensound, YouTube-Audiothek und ähnliche).
5. **Nichts gefunden?** Suchbegriffe ändern (Synonyme, Genre statt Stimmung, englisch), eine weitere Quelle der
   Liste probieren. Wenn auch das nichts bringt, dem Menschen kurz sagen, was fehlt, und eine Alternative
   anbieten (anderer Stil, Sound selbst als Stille/Atmo lösen, oder er legt eigene Dateien in `eigene`).

Nach dem Laden `use_library` mit der Kennung aus der Antwort. Bei CC BY landet die Quellenzeile automatisch in
`get_credits` und in der `-Quellen.txt` neben dem Export.

## Musik suchen

1. **Zuerst die Bibliothek:** `search_library` mit `kind` `musik`, der Stimmung als `category` und, wenn bekannt,
   `min_seconds` ungefähr in Länge des Videos (zu lange Stücke werden eh ausgeblendet, zu kurze müssten
   wiederholt werden). Instrumental ist Standard, Gesang stört Sprache.
2. **Gibt es weniger als zwei brauchbare Treffer**, online suchen: ein Genre plus eine Stimmung plus ein
   Instrument/Merkmal, englisch, z. B. `cinematic dark ambient`, `epic orchestral trailer`, `calm acoustic guitar`,
   `upbeat funk instrumental`. `kind` `musik`, bei Bedarf `only_cc0` (sonst brauchen die Stücke eine Quellenangabe).
3. **Auswahl ohne Hören:** nach Titel, Stichworten, Dauer, BPM und Lizenz entscheiden. Der Mensch bewertet nach.
   Lieber ein passendes Stück laden als mehrere zur Auswahl. Meldet VVPS „zu schlechte Qualität“, das nächste
   Stück versuchen.
4. Sag dem Menschen in einem Satz, welches Stück du genommen hast und woher es kommt.

## Musik

- Stimmung aus dem Thema ableiten: Erklärvideo, Doku → `ruhig`; Kurzvideo, Vlog → `froehlich` oder
  `energisch`; Trailer → `episch`, `spannend`, `duester`; Humor → `humorvoll`.
- Unter Sprache `volume` etwa 0.25 (oder `duck_music`), allein 0.8 bis 1. Immer `fade_in` 0.5 und
  `fade_out` 1.5 bis 3 am Ende, Musik an die Videolänge anpassen (`duration`).
- Schnitt auf den Takt: `detect_beats` auf dem Musikclip, dann an den Marken schneiden.
- Stücke mit dem Stichwort `solo` sind zu dicht für unter Sprache.

## Effekte

- Whoosh zu Bewegung und Übergängen: Spitze des Sounds kurz vor dem Schnitt (`at` = Schnitt minus
  etwa ein Drittel der Länge). Einschlag (`impact`) genau auf den Schlag, Aufbau (`riser`) endet auf
  dem Schnitt. Klicks und Pops zu Texten und Grafiken, die erscheinen.
- `list_transitions` nennt zu jedem Übergang die passende Sound-Kategorie. Schaltet der Mensch im
  Menü Übergänge „Passenden Sound mitlegen“ ein, macht das Fenster das selbst; wenn du Übergänge
  setzt, lege den Sound selbst dazu, sofern der Stil es verträgt (Doku und Erklärvideo sparsam).
- Nicht mehr als ein Effekt pro Schnitt, nicht jeden Schnitt vertonen.
