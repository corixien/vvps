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
  A("Bearbeiten", "rippleDelete", "Löschen und Lücke schließen", "Umschalt+Entf", "Umschalt+Rück"),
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
