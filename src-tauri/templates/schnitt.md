---
name: schnitt
description: Grundablauf für jeden Videoschnitt in VVPS. Nutzen, sobald Material geschnitten, ein Video zusammengestellt oder die Timeline geändert werden soll.
---

# Schnitt

1. `get_project`: Format, Material, Stand, Marker.
2. Material ansehen (`view_media`, 4 bis 8 Zeitpunkte je Datei) und notieren, was wo passiert.
3. Kurz den Aufbau sagen (Anfang, Mitte, Schluss), dann die Rohfassung mit `add_clip` bauen.
4. Verfeinern: Längen mit `trim`, Pausen mit `cut_range`, Reihenfolge mit `move`.
5. Übergänge sparsam: harte Schnitte sind der Normalfall.
6. Ton: Musik auf A1, unter Sprache `volume` 0.15 bis 0.25, am Ende `fade_out`.
7. Mit `view_frames` prüfen: erstes und letztes Bild, jede Übergangsmitte.

Faustregeln: Die ersten drei Sekunden zeigen das Stärkste. Keine Einstellung bleibt länger stehen,
als sie etwas Neues zeigt. Schnitte in Bewegung wirken flüssiger als Schnitte auf Stillstand.
