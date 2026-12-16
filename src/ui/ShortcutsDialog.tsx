/** All actions with their keys: search, add several keys per action, warn about double use. */
import { useEffect, useMemo, useState } from "react";
import { score } from "../fuzzy";
import { ACTIONS, ALIASES, GESTURES, comboOf, keysOf, labelOf, resetAll, setKeys, usage, useKeymap } from "../shortcuts";
import { Close, Plus, Reset } from "./Icons";
import { Dialog } from "./Popups";

export function ShortcutsDialog({ close }: { close: () => void }) {
  const { map } = useKeymap();
  const [query, setQuery] = useState("");
  const [onlyDouble, setOnlyDouble] = useState(false);
  /** The action that waits for a key press. */
  const [recording, setRecording] = useState<string | null>(null);

  const used = useMemo(() => usage(map), [map]);
  const doubles = [...used.entries()].filter(([, ids]) => ids.length > 1);

  useEffect(() => {
    if (!recording) return;
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        setRecording(null);
        return;
      }
      const combo = comboOf(e);
      if (!combo) return;
      const now = keysOf(recording, map);
      if (!now.includes(combo)) setKeys(recording, [...now, combo]);
      setRecording(null);
    };
    addEventListener("keydown", press, true);
    return () => removeEventListener("keydown", press, true);
  }, [recording, map]);

  // With a search the best matches come first; without one the list keeps its order.
  const searching = query.trim() !== "";
  // Weak matches next to a good one are only noise.
  const scored = <T extends { id: string; group: string }>(items: T[], fields: (item: T) => [string, number][]) => {
    const all = items.map((item, i) => ({ item, i, s: score(query, fields(item)) })).filter((r) => r.s > 0);
    const best = Math.max(0, ...all.map((r) => r.s));
    return all.filter((r) => !searching || r.s >= best * 0.4);
  };
  const ranked = <T extends { id: string; group: string }>(items: T[], fields: (item: T) => [string, number][]) =>
    scored(items, fields)
      .sort((a, b) => (searching ? b.s - a.s : 0) || a.i - b.i)
      .map((r) => r.item);
  const rows = ranked(
    ACTIONS.filter((a) => !onlyDouble || keysOf(a.id, map).some((k) => (used.get(k)?.length ?? 0) > 1)),
    (a) => [[a.label, 1], [keysOf(a.id, map).join(" "), 1], [ALIASES[a.id] ?? "", 0.8], [a.group, 0.5]],
  );
  const gestures = onlyDouble ? [] : ranked(GESTURES, (g) => [[g.label, 1], [g.keys, 1], [g.words ?? "", 0.8], [g.group, 0.5]]);
  const groups = [...new Set(rows.map((r) => r.group))];
  const gestureGroups = [...new Set(gestures.map((g) => g.group))];
  const changed = Object.keys(map).length;

  return (
    <Dialog title="Tastenkürzel" close={close} wide>
      <div className="keys-top">
        <input autoFocus type="search" placeholder="Suchen, auch ungefähr: „schneiden“, „zoomen“, „Strg+Z“" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Suchen" />
        <button type="button" className={onlyDouble ? "on" : ""} disabled={!doubles.length && !onlyDouble} onClick={() => setOnlyDouble(!onlyDouble)} data-tip="Nur Tasten zeigen, die doppelt belegt sind">
          Doppelt belegt{doubles.length ? ` (${doubles.length})` : ""}
        </button>
        <button type="button" disabled={!changed} onClick={resetAll} data-tip="Alle Tasten wieder wie am Anfang">
          Alles zurücksetzen
        </button>
      </div>
      {doubles.length > 0 && (
        <p className="warning" role="alert">
          Doppelt belegt: {doubles.map(([key, ids]) => `${key} → ${ids.map(labelOf).join(" und ")}`).join(" · ")}. Beim Drücken werden alle diese Aktionen ausgeführt.
        </p>
      )}
      <div className="keys-list">
        {groups.length === 0 && gestureGroups.length === 0 && <p className="muted">Nichts gefunden. Versuch ein anderes Wort, zum Beispiel „teilen“, „zoomen“ oder eine Taste.</p>}
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            {rows
              .filter((r) => r.group === group)
              .map((a) => {
                const keys = keysOf(a.id, map);
                const changedHere = map[a.id] !== undefined;
                return (
                  <div className="key-row" key={a.id}>
                    <span className="what">{a.label}</span>
                    <span className="chips">
                      {keys.length === 0 && recording !== a.id && <span className="muted">keine Taste</span>}
                      {keys.map((k) => {
                        const others = (used.get(k) ?? []).filter((id) => id !== a.id);
                        return (
                          <span key={k} className={others.length ? "keycap double" : "keycap"} data-tip={others.length ? `Auch belegt für: ${others.map(labelOf).join(", ")}` : undefined}>
                            {k}
                            <button type="button" className="bare" aria-label={`${k} entfernen`} data-tip="Taste entfernen" onClick={() => setKeys(a.id, keys.filter((x) => x !== k))}>
                              <Close size={10} />
                            </button>
                          </span>
                        );
                      })}
                      {recording === a.id ? (
                        <span className="keycap waiting">Taste drücken …</span>
                      ) : (
                        <button type="button" className="bare add" aria-label="Taste hinzufügen" data-tip="Weitere Taste hinzufügen" onClick={() => setRecording(a.id)}>
                          <Plus size={12} />
                        </button>
                      )}
                    </span>
                    <button type="button" className="bare reset" aria-label="Standard wiederherstellen" data-tip="Standardtasten wiederherstellen" disabled={!changedHere} onClick={() => setKeys(a.id, ACTIONS.find((x) => x.id === a.id)!.keys)}>
                      <Reset size={13} />
                    </button>
                  </div>
                );
              })}
          </section>
        ))}
        {gestureGroups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            {gestures
              .filter((g) => g.group === group)
              .map((g) => (
                <div className="key-row" key={g.id}>
                  <span className="what">{g.label}</span>
                  <span className="chips">
                    <span className="keycap fixed" data-tip="Mausgeste: lässt sich nicht umbelegen">
                      {g.keys}
                    </span>
                  </span>
                  <span />
                </div>
              ))}
          </section>
        ))}
      </div>
      <div className="row end">
        <button type="button" className="primary" onClick={close}>
          Fertig
        </button>
      </div>
    </Dialog>
  );
}
