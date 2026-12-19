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
- **Nichts Passendes?** `find_online_sounds` sucht frei nutzbare Sounds (CC0 und CC BY) bei Openverse,
  `fetch_online_sound` lädt einen in die Bibliothek (wird gemessen und benannt). Suchwörter englisch.
- **Quellenangaben:** Musik von Kevin MacLeod und andere CC-BY-Stücke verlangen eine Nennung. Beim
  Export legt VVPS eine `<Video>-Quellen.txt` neben das Video. Sag dem Menschen am Ende kurz, dass
  die Zeilen aus `get_credits` in die Videobeschreibung gehören. CC0-Sounds brauchen nichts.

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
