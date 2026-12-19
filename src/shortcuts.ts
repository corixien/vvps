/** Every action that can have a key, its standard keys, and the keys the user chose. */
import { useSyncExternalStore } from "react";

export interface ActionDef {
  id: string;
  label: string;
  group: string;
  /** Standard keys; the user may remove them or add more. */
  keys: string[];
}

const A = (group: string, id: string, label: string, ...keys: string[]): ActionDef => ({ group, id, label, keys });

export const ACTIONS: ActionDef[] = [
  A("Wiedergabe", "play", "Abspielen und anhalten", "Leertaste"),
  A("Wiedergabe", "pause", "Anhalten", "K"),
  A("Wiedergabe", "reverse", "Rückwärts abspielen (mehrfach: schneller)", "J"),
  A("Wiedergabe", "forward", "Vorwärts abspielen (mehrfach: schneller)", "L"),
  A("Wiedergabe", "loop", "Wiederholen ein/aus", "Umschalt+L"),
  A("Wiedergabe", "toStart", "Zum Anfang", "Pos1"),
  A("Wiedergabe", "toEnd", "Zum Ende", "Ende"),
  A("Wiedergabe", "frameBack", "Ein Bild zurück", "Pfeil links"),
  A("Wiedergabe", "frameNext", "Ein Bild vor", "Pfeil rechts"),
  A("Wiedergabe", "secondBack", "Eine Sekunde zurück", "Umschalt+Pfeil links"),
  A("Wiedergabe", "secondNext", "Eine Sekunde vor", "Umschalt+Pfeil rechts"),
  A("Wiedergabe", "cutPrev", "Voriger Schnitt", "Pfeil hoch"),
  A("Wiedergabe", "cutNext", "Nächster Schnitt", "Pfeil runter"),
  A("Wiedergabe", "fullscreen", "Vorschau im Vollbild", "F"),

  A("Bearbeiten", "undo", "Rückgängig", "Strg+Z"),
  A("Bearbeiten", "redo", "Wiederholen", "Strg+Y", "Strg+Umschalt+Z"),
  A("Bearbeiten", "cut", "Ausschneiden", "Strg+X"),
  A("Bearbeiten", "copy", "Kopieren", "Strg+C"),
  A("Bearbeiten", "paste", "Einfügen", "Strg+V"),
  A("Bearbeiten", "duplicate", "Duplizieren", "Strg+D"),
  A("Bearbeiten", "selectAll", "Alle Clips auswählen", "Strg+A"),
  A("Bearbeiten", "deselect", "Auswahl aufheben, Klinge beenden", "Esc"),
  A("Bearbeiten", "split", "An der Abspielposition teilen", "S"),
  A("Bearbeiten", "delete", "Löschen", "Entf", "Rück"),
  A("Bearbeiten", "addAdjustment", "Einstellungsebene einfügen"),
  A("Bearbeiten", "trimStart", "Anfang bis zur Abspielposition kürzen und nachrücken", "Q"),
  A("Bearbeiten", "trimEnd", "Ende bis zur Abspielposition kürzen und nachrücken", "W"),
  A("Bearbeiten", "extractRange", "Markierten Bereich (I/O) herausschneiden, Lücke schließen", "X"),
  A("Bearbeiten", "liftRange", "Markierten Bereich (I/O) leeren, Lücke bleibt", "Alt+X"),
  A("Bearbeiten", "rippleDelete", "Löschen und Lücke schließen", "Umschalt+Entf", "Umschalt+Rück"),
  A("Bearbeiten", "rippleDeleteAll", "Löschen und auf allen Spuren nachrücken", "Strg+Umschalt+Entf"),
  A("Bearbeiten", "shiftAll", "Alles ab der Abspielposition verschieben (alle Spuren)"),
  A("Bearbeiten", "copyEffects", "Effekte des Clips kopieren", "Strg+Alt+C"),
  A("Bearbeiten", "pasteEffects", "Effekte auf die gewählten Clips einfügen", "Strg+Alt+V"),
  A("Bearbeiten", "loudness", "Lautheit der Tonmischung messen (LUFS)"),
  A("Bearbeiten", "group", "Gruppieren", "Strg+G"),
  A("Bearbeiten", "ungroup", "Gruppe auflösen", "Strg+Umschalt+G"),
  A("Bearbeiten", "detachAudio", "Ton auf eigene Spur legen"),
  A("Bearbeiten", "freezeFrame", "Standbild an der Abspielposition"),
  A("Bearbeiten", "reverseClip", "Clip rückwärts abspielen"),

  A("Werkzeuge", "toolSelect", "Auswahlwerkzeug", "V"),
  A("Werkzeuge", "toolBlade", "Klingenwerkzeug", "C"),
  A("Werkzeuge", "snap", "Magnet (Einrasten) ein/aus", "N"),

  A("Bereich und Marker", "markIn", "In-Punkt setzen", "I"),
  A("Bereich und Marker", "markOut", "Out-Punkt setzen", "O"),
  A("Bereich und Marker", "clearIn", "In-Punkt entfernen", "Strg+Umschalt+I"),
  A("Bereich und Marker", "clearOut", "Out-Punkt entfernen", "Strg+Umschalt+O"),
  A("Bereich und Marker", "clearRange", "In/Out-Bereich entfernen", "Umschalt+X"),
  A("Bereich und Marker", "marker", "Anmerkung für Claude setzen", "M"),

  A("Timeline", "zoomIn", "Timeline vergrößern", "Plus"),
  A("Timeline", "zoomOut", "Timeline verkleinern", "Minus"),
  A("Timeline", "zoomFit", "Ganze Timeline zeigen", "Umschalt+Z"),
  A("Timeline", "trackSize", "Spurhöhe wechseln (klein, mittel, groß)", "Alt+H"),
  A("Timeline", "addVideoTrack", "Videospur hinzufügen"),
  A("Timeline", "addAudioTrack", "Tonspur hinzufügen"),
  A("Timeline", "curves", "Kurven-Editor ein/aus", "Alt+K"),

  A("Ansicht", "toggleLeft", "Medien, Untertitel, Pausen ein/aus"),
  A("Ansicht", "togglePanel", "Clip-Eigenschaften ein/aus"),
  A("Ansicht", "toggleClaude", "Claude ein/aus"),
  A("Ansicht", "overlayThirds", "Drittel-Raster ein/aus"),
  A("Ansicht", "overlaySafe", "Sicherheitsränder ein/aus"),
  A("Ansicht", "overlayCenter", "Mittelkreuz ein/aus"),
  A("Ansicht", "theme", "Hell/Dunkel wechseln"),

  A("Programm", "import", "Medien importieren", "Strg+I"),
  A("Programm", "export", "Exportieren", "Strg+E"),
  A("Programm", "design", "Video-Design öffnen", "Strg+Umschalt+D"),
  A("Programm", "shortcuts", "Tastenkürzel öffnen", "Strg+K"),
  A("Programm", "startPage", "Startseite öffnen"),
];

/** Other words people use for an action, so the search finds it without knowing its name. */
export const ALIASES: Record<string, string> = {
  play: "wiedergabe start stopp pause abspielen vorschau",
  split: "schneiden trennen teilen cut klinge zerschneiden",
  addAdjustment: "adjustment layer korrektur farbkorrektur look ueber alles ebene",
  trimStart: "trimmen kuerzen anfang abschneiden q ripple",
  trimEnd: "trimmen kuerzen ende abschneiden w ripple",
  extractRange: "extrahieren bereich entfernen in out rausschneiden",
  liftRange: "heben bereich loeschen in out leeren",
  delete: "entfernen loeschen weg wegwerfen",
  rippleDelete: "luecke schliessen entfernen ripple",
  rippleDeleteAll: "luecke schliessen alle spuren ripple nachruecken",
  shiftAll: "verschieben nach hinten platz schaffen alle spuren ripple einfuegen zeit",
  loudness: "lufs pegel lautstaerke messen ebu r128 peak loudness",
  copyEffects: "effektkette stimme kopieren uebertragen attribute",
  pasteEffects: "effektkette stimme einfuegen uebertragen attribute",
  undo: "zurueck rueckgaengig zuruecknehmen",
  redo: "wiederholen vorwaerts",
  zoomIn: "zoomen lupe vergroessern breiter reinzoomen",
  zoomOut: "zoomen lupe verkleinern schmaler rauszoomen",
  zoomFit: "zoomen alles zeigen sichtbar passen",
  trackSize: "hoehe spuren groesse zoomen",
  duplicate: "kopie klonen",
  detachAudio: "ton trennen audio abloesen",
  freezeFrame: "standbild einfrieren pause bild",
  reverseClip: "rueckwaerts umkehren",
  marker: "notiz anmerkung kommentar zeitmarke",
  markIn: "anfang bereich start",
  markOut: "ende bereich stopp",
  export: "rendern speichern ausgeben video",
  import: "laden hinzufuegen oeffnen datei medien",
  design: "stil farben schriften",
  shortcuts: "tasten kuerzel belegung",
  snap: "magnet einrasten fangen",
  curves: "keyframes animation kurve",
  theme: "dunkel hell modus farbschema",
  fullscreen: "vollbild gross",
};

/** Mouse actions with a key held down. They are fixed, but listed and searchable like the keys. */
export interface Gesture {
  id: string;
  group: string;
  label: string;
  keys: string;
  words?: string;
}

export const GESTURES: Gesture[] = [
  { id: "wheelZoom", group: "Timeline mit der Maus", label: "In die Breite zoomen, um den Mauszeiger", keys: "Strg+Mausrad", words: "zoomen vergroessern verkleinern breite zeit lupe" },
  { id: "wheelHeight", group: "Timeline mit der Maus", label: "Höhe zoomen: Spuren höher und niedriger", keys: "Alt+Mausrad", words: "zoomen hoehe spurhoehe groesse spuren strecken" },
  { id: "wheelSide", group: "Timeline mit der Maus", label: "Nach links und rechts verschieben", keys: "Umschalt+Mausrad", words: "scrollen schieben seitlich horizontal" },
  { id: "wheelUp", group: "Timeline mit der Maus", label: "Spuren hoch und runter scrollen", keys: "Mausrad", words: "scrollen vertikal" },
  { id: "headEdge", group: "Timeline mit der Maus", label: "Spur höher oder niedriger: obere oder untere Kante des Spurkopfs ziehen", keys: "Ziehen", words: "spurhoehe strecken groesse" },
  { id: "headReset", group: "Timeline mit der Maus", label: "Spurhöhe zurücksetzen", keys: "Doppelklick auf die Kante", words: "standard" },
  { id: "pickMore", group: "Auswahl mit der Maus", label: "Clip zur Auswahl hinzufügen oder abwählen", keys: "Strg+Klick", words: "mehrere markieren" },
  { id: "pickMore2", group: "Auswahl mit der Maus", label: "Clip zur Auswahl hinzufügen oder abwählen", keys: "Umschalt+Klick", words: "mehrere markieren" },
  { id: "boxMore", group: "Auswahl mit der Maus", label: "Auswahl mit dem Rahmen erweitern statt ersetzen", keys: "Strg+Ziehen", words: "aufziehen rahmen markieren" },
  { id: "boxMore2", group: "Auswahl mit der Maus", label: "Auswahl mit dem Rahmen erweitern statt ersetzen", keys: "Umschalt+Ziehen", words: "aufziehen rahmen markieren" },
  { id: "oneSide", group: "Clips ziehen und kürzen", label: "Nur Bild oder nur Ton eines verknüpften Clips wählen, verschieben oder kürzen", keys: "Alt+Klick oder Alt+Ziehen", words: "verknuepft j-cut l-cut ton bild einzeln" },
  { id: "noSnap", group: "Clips ziehen und kürzen", label: "Beim Ziehen nicht einrasten", keys: "Alt+Ziehen", words: "magnet fangen" },
  { id: "ripple", group: "Clips ziehen und kürzen", label: "Kürzen und die Lücke schließen (Ripple)", keys: "Umschalt+Clip-Rand ziehen", words: "trimmen strecken verkuerzen nachrutschen" },
  { id: "rippleAll", group: "Clips ziehen und kürzen", label: "Kürzen oder verlängern, alles dahinter rückt auf allen Spuren mit", keys: "Strg+Umschalt+Clip-Rand ziehen", words: "trimmen ripple alle spuren nachrutschen verschieben" },
  { id: "roll", group: "Clips ziehen und kürzen", label: "Schnitt zwischen zwei Clips verschieben (Roll)", keys: "Strg+Anfang des Clips ziehen", words: "trimmen rolle" },
  { id: "fade", group: "Clips ziehen und kürzen", label: "Ein- und Ausblenden: Griff am Clip-Rand ziehen", keys: "Ziehen", words: "blende fade einblenden ausblenden" },
  { id: "previewNoSnap", group: "Vorschau", label: "Beim Verschieben nicht in der Mitte einrasten", keys: "Strg+Ziehen", words: "magnet mitte" },
  { id: "previewSteps", group: "Vorschau", label: "Drehen in 15°-Schritten", keys: "Umschalt+Drehgriff ziehen", words: "rotieren winkel" },
  { id: "previewPick", group: "Vorschau", label: "Obersten Clip an der Klickstelle wählen und ziehen", keys: "Klick", words: "auswaehlen verschieben" },
  { id: "curveTime", group: "Kurven-Editor", label: "Punkt nur in der Höhe ziehen (Zeit bleibt)", keys: "Umschalt+Ziehen", words: "keyframe wert" },
  { id: "curveValue", group: "Kurven-Editor", label: "Punkt nur in der Zeit ziehen (Wert bleibt)", keys: "Strg+Ziehen", words: "keyframe zeit" },
];

const NAMES: Record<string, string> = {
  " ": "Leertaste",
  ArrowLeft: "Pfeil links",
  ArrowRight: "Pfeil rechts",
  ArrowUp: "Pfeil hoch",
  ArrowDown: "Pfeil runter",
  Delete: "Entf",
  Backspace: "Rück",
  Home: "Pos1",
  End: "Ende",
  Escape: "Esc",
  PageUp: "Bild hoch",
  PageDown: "Bild runter",
  Enter: "Eingabe",
  Tab: "Tab",
  "+": "Plus",
  "-": "Minus",
  ",": "Komma",
  ".": "Punkt",
};

/** The key of an event as shown to the user, or null for a lone modifier key. */
export function comboOf(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta", "AltGraph"].includes(e.key)) return null;
  const key = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // The numeric keypad plus and minus count as plus and minus.
  const named = e.code === "NumpadAdd" ? "Plus" : e.code === "NumpadSubtract" ? "Minus" : key;
  const parts = [e.ctrlKey || e.metaKey ? "Strg" : "", e.shiftKey ? "Umschalt" : "", e.altKey ? "Alt" : "", named];
  return parts.filter(Boolean).join("+");
}

// What the user changed: only the actions whose keys differ from the standard.
const STORAGE = "keymap";
let overrides: Record<string, string[]> = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) ?? "{}") as Record<string, string[]>;
  } catch {
    return {};
  }
})();
const listeners = new Set<() => void>();
let snapshot = { ...overrides };

function commit(next: Record<string, string[]>) {
  overrides = next;
  snapshot = { ...next };
  localStorage.setItem(STORAGE, JSON.stringify(next));
  listeners.forEach((l) => l());
}

const defaults = new Map(ACTIONS.map((a) => [a.id, a.keys]));

export const keysOf = (id: string, from = overrides): string[] => from[id] ?? defaults.get(id) ?? [];

export function setKeys(id: string, keys: string[]) {
  const same = JSON.stringify(keys) === JSON.stringify(defaults.get(id) ?? []);
  const next = { ...overrides };
  if (same) delete next[id];
  else next[id] = keys;
  commit(next);
}

export const resetAll = () => commit({});

/** The keymap, re-rendering the caller when the user changes it. */
export function useKeymap() {
  const map = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
  return {
    map,
    keys: (id: string) => keysOf(id, map),
    /** The first key of an action, for tooltips: " (Strg+Z)" or "". */
    tip: (id: string) => {
      const first = keysOf(id, map)[0];
      return first ? ` (${first})` : "";
    },
  };
}

/** Which actions use each key. */
export function usage(map: Record<string, string[]> = overrides): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const a of ACTIONS) {
    for (const key of keysOf(a.id, map)) used.set(key, [...(used.get(key) ?? []), a.id]);
  }
  return used;
}

export const labelOf = (id: string) => ACTIONS.find((a) => a.id === id)?.label ?? id;

/** The actions that a key press runs. */
export function actionsFor(combo: string): string[] {
  return usage().get(combo) ?? [];
}
