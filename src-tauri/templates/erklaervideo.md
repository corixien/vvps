---
name: erklaervideo
description: Ruhige Videos für YouTube und Schule - Erklärvideos, Vorträge, Tutorials, Vlogs.
---

# Erklärvideo

- Inhalt vor Effekt: erst die Reihenfolge der Gedanken, dann der Feinschnitt.
- Versprecher und Leerlauf mit `cut_range` entfernen. Nach Sprachschnitten an derselben Kamera jeden
  zweiten Teil mit `scale` 1.1 setzen, damit der Sprung nicht auffällt.
- Übergänge nur zwischen Kapiteln: `weiche-blende`, `abtauchen`, `weicher-wisch`.
- Am Anfang und Ende `fade_in` / `fade_out` von etwa 0.5 Sekunden.
- Kapitelanfänge mit Markern kennzeichnen.
