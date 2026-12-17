---
name: vlog
description: Vlogs und Alltagsvideos mit Sprungschnitten, lockerer Musik und Sticker. Nutzen bei Vlog, Alltag, Selfie-Video, Talking Head, Lifestyle.
---

# Vlog / Alltag

Locker, schnell, persönlich. Der Mensch spricht, alles andere hält das Tempo.

## Schnitt

- `transcribe`, dann `cut_pauses` (kurze Pausen ab 0,25 s raus, Ähs und Versprecher mit `cut_range`).
- Sprungschnitte machen den Rhythmus: nach jedem Schnitt an derselben Kamera jeden zweiten Teil mit
  `scale` 1.1 bis 1.15 heranholen.
- B-Roll (Ort, Essen, Weg) 1 bis 3 s über die Sprache legen, um Wechsel zu verstecken.
- Zeitraffer für Langweiliges: `speed` 4 bis 8, mit leisem `whoosh`.

## Musik und Ton

- Stimmung `froehlich` oder `groovig`, unter Sprache 0.12 bis 0.2 (`duck_music`). In Passagen ohne Sprache
  (Montage) auf 0.6 hoch und auf den Takt schneiden (`detect_beats`).
- Untertitel: Menü Untertitel oder `g:wort-fuer-wort`, wenn viele schauen ohne Ton.

## Grafiken

- Sparsam, höchstens alle 8 bis 10 s etwas: `g:sticker` (Emoji zur Aussage), `g:sprechblase` für Gedanken,
  `g:ortsmarke` bei Ortswechsel, `g:hook` für den ersten Satz bei Kurzfassungen.
- Zu jedem Einblenden ein kurzer `pop` oder `klick` (Bibliothek), leise.

## Übergänge

- Meist harter Schnitt. Bei Ortswechseln `rgb-schub`, `hoch-schwenk` oder `strudel` (Gruppe `edit`), nie
  mehr als drei im ganzen Video.
- Ruhige Standbilder: Animation „Handkamera“ (`set_keys` x/y mit kleinen Werten).

## Prüfen

Erste 3 Sekunden: gibt es sofort Sprache oder Bewegung? Kein Leerlauf am Anfang und am Ende.
