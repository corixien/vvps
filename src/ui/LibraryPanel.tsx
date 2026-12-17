/** Sounds and music: search, listen, rate, drag onto the timeline. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../core";
import type { Job, LibraryItem, LibraryStatus, OnlineSound } from "../types";
import { Segmented, Select, Toggle } from "./controls";
import { Down, Pause, Play, Plus, Up } from "./Icons";

/** What the folders are called in the window. */
export const CATEGORY_NAMES: Record<string, string> = {
  whoosh: "Wusch",
  impact: "Einschläge",
  riser: "Aufbauten",
  uebergang: "Übergänge",
  klick: "Klicks",
  pop: "Pops",
  ding: "Signale",
  kamera: "Kamera",
  glitch: "Glitch",
  fehler: "Fehler",
  atmo: "Atmosphäre",
  sonstige: "Sonstige",
  ruhig: "Ruhig",
  froehlich: "Fröhlich",
  energisch: "Energisch",
  episch: "Episch",
  duester: "Düster",
  spannend: "Spannend",
  groovig: "Groovig",
  humorvoll: "Humorvoll",
  melancholisch: "Melancholisch",
  eigene: "Eigene",
};

const LICENSES: Record<string, string> = { cc0: "CC0", "cc-by-4.0": "CC BY", "cc-by-3.0": "CC BY", eigene: "eigene" };

const seconds = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : `${s.toFixed(1).replace(".", ",")} s`);
const megabytes = (bytes: number) => `${Math.round(bytes / 1e5) / 10} MB`.replace(".", ",");

interface Props {
  job: Job;
  /** Puts the item under the playhead. */
  add: (item: LibraryItem) => void;
  startDrag: (item: LibraryItem, e: React.PointerEvent) => void;
}

export function LibraryPanel({ job, add, startDrag }: Props) {
  const [kind, setKind] = useState<"sfx" | "musik">("sfx");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [status, setStatus] = useState<LibraryStatus | null>(null);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [online, setOnline] = useState<OnlineSound[] | null>(null);
  const [fetching, setFetching] = useState("");
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);

  const refresh = useCallback(() => void call<LibraryStatus>("library_status").then((s) => s && setStatus(s)), []);
  useEffect(refresh, [refresh, job.state]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void call<LibraryItem[]>("library_search", { query: { query, kind, category, only_cc0: onlyFree, limit: 60 } }).then((found) => found && setItems(found));
    }, 150);
    return () => clearTimeout(timer);
  }, [query, kind, category, onlyFree, status]);
  useEffect(() => () => audio.current?.pause(), []);
  useEffect(() => setOnline(null), [query, kind, onlyFree]);

  const listen = (item: LibraryItem) => {
    audio.current?.pause();
    if (playing === item.id) return setPlaying("");
    const el = new Audio(convertFileSrc(`${status!.root}\\${item.file.replaceAll("/", "\\")}`));
    el.volume = Math.min(1, item.gain);
    el.onended = () => setPlaying("");
    void el.play().catch(() => setPlaying(""));
    audio.current = el;
    setPlaying(item.id);
  };
  const rate = (item: LibraryItem, rating: number) => {
    const next = item.rating === rating ? 0 : rating;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, rating: next } : i)));
    void call("library_rate", { id: item.id, rating: next });
  };
  const search = async () => {
    setOnline(null);
    const found = await call<OnlineSound[]>("library_online", { query: query || (kind === "musik" ? "music" : "sound"), kind, onlyCc0: onlyFree });
    if (found) setOnline(found);
  };
  const fetchOne = async (sound: OnlineSound) => {
    setFetching(sound.id);
    const got = await call<LibraryItem>("library_fetch", { id: sound.id, kind });
    setFetching("");
    if (got) {
      setOnline((list) => list?.filter((s) => s.id !== sound.id) ?? null);
      refresh();
    }
  };

  const loading = job.what === "library" && job.state === "running";
  const categories = (status?.categories ?? []).filter((c) => c.kind === kind);
  const own = items.length === 0 && !query && !category;

  return (
    <div className="library">
      <Segmented value={kind} options={[{ value: "sfx", label: `Sounds${status ? ` (${status.sfx})` : ""}` }, { value: "musik", label: `Musik${status ? ` (${status.musik})` : ""}` }]} onChange={(k) => { setKind(k); setCategory(""); }} />
      <input value={query} placeholder={kind === "sfx" ? "z. B. wusch, einschlag, klick" : "z. B. ruhig, episch, 120 bpm"} aria-label="In der Bibliothek suchen" onChange={(e) => setQuery(e.target.value)} />
      <div className="row">
        <Select value={category} options={[{ value: "", label: "Alle Arten" }, ...categories.map((c) => ({ value: c.name, label: `${CATEGORY_NAMES[c.name] ?? c.name} (${c.count})` }))]} onChange={setCategory} />
        <Toggle on={onlyFree} onChange={setOnlyFree} label="Nur CC0" tip="Nur gemeinfreie Dateien: nichts zu nennen" />
      </div>

      {status && status.missing > 0 && !loading && (
        <button type="button" className="primary" onClick={() => void call("library_install")}>
          Grundstock laden ({status.missing} Dateien, {megabytes(status.missingBytes)})
        </button>
      )}
      {loading && (
        <div className="job" role="status">
          <progress max={1} value={job.progress} />
          <span>Lade {Math.round(job.progress * 100)} %</span>
        </div>
      )}
      {job.what === "library" && job.state === "error" && <p className="problem">{job.message}</p>}
      {job.what === "library" && job.state === "done" && job.message.includes("fehlgeschlagen") && <p className="hint">{job.message}</p>}

      <ul>
        {items.map((item) => (
          <li
            key={item.id}
            className={playing === item.id ? "playing" : undefined}
            data-tip={`${item.title}\n${item.creator ? `von ${item.creator}\n` : ""}${LICENSES[item.license] ?? item.license}${item.issues.length ? `\nAuffällig: ${item.issues.join(", ")}` : ""}\nZiehen oder Doppelklick: auf die Timeline`}
            onPointerDown={(e) => !(e.target as HTMLElement).closest("button") && startDrag(item, e)}
            onDoubleClick={() => add(item)}
          >
            <button type="button" className="bare" aria-label={playing === item.id ? "Anhalten" : "Anhören"} onClick={() => listen(item)}>
              {playing === item.id ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <span className="name">{item.title}</span>
            <span className="info">
              {seconds(item.duration)} · {CATEGORY_NAMES[item.category] ?? item.category}
              {item.bpm ? ` · ${Math.round(item.bpm)} BPM` : ""}
              {item.license === "eigene" ? "" : ` · ${LICENSES[item.license] ?? item.license}`}
              {item.quality < 70 ? " · ⚠" : ""}
            </span>
            <span className="rate">
              <button type="button" className={item.rating > 0 ? "bare on" : "bare"} aria-label="Gefällt mir" data-tip="Gefällt mir: kommt bei Suchen weiter nach oben" onClick={() => rate(item, 1)}>
                <Up size={13} />
              </button>
              <button type="button" className={item.rating < 0 ? "bare on" : "bare"} aria-label="Gefällt mir nicht" data-tip="Gefällt mir nicht: rutscht nach unten" onClick={() => rate(item, -1)}>
                <Down size={13} />
              </button>
              <button type="button" className="bare" aria-label="Auf die Timeline" data-tip="Unter die Abspielposition legen" onClick={() => add(item)}>
                <Plus size={13} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {items.length === 0 && (
        <p className="hint">
          {own && status && status.missing > 0 ? "Der Grundstock ist noch nicht geladen." : "Nichts gefunden."} Eigene Dateien kommen in den Bibliotheksordner und werden von selbst einsortiert.
        </p>
      )}

      <div className="row">
        <button type="button" onClick={() => void search()} data-tip="Sucht frei nutzbare Dateien bei Openverse; dorthin geht nur das Suchwort">
          Im Netz suchen
        </button>
        <button type="button" onClick={() => void call("library_open")} data-tip={status?.root}>
          Ordner öffnen
        </button>
      </div>
      {online && (
        <ul className="online">
          {online.length === 0 && <li className="hint">Nichts gefunden. Englische Wörter finden mehr.</li>}
          {online.map((s) => (
            <li key={s.id}>
              <span className="name" data-tip={`${s.title}\nvon ${s.creator}\n${s.page}`}>{s.title}</span>
              <span className="info">
                {seconds(s.seconds)} · {LICENSES[s.license] ?? s.license} · {s.creator}
              </span>
              <button type="button" disabled={!!fetching} onClick={() => void fetchOne(s)}>
                {fetching === s.id ? "Lädt …" : "Laden"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
