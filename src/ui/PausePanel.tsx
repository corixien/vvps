/** Find the silences of a track, look at them in the timeline, then cut. */
import { useState } from "react";
import { call, run } from "../core";
import type { Project } from "../types";
import { Select, Slider, Toggle } from "./controls";
import type { Pauses } from "./Timeline";

interface Props {
  project: Project;
  pauses: Pauses | null;
  setPauses: (pauses: Pauses | null) => void;
  togglePause: (index: number) => void;
  seek: (frame: number) => void;
}

const seconds = (s: number) => `${s.toFixed(1).replace(".", ",")} s`;

export function PausePanel({ project, pauses, setPauses, togglePause, seek }: Props) {
  const audible = project.tracks.filter((t) => !t.muted && t.clips.length);
  const [chosen, setTrack] = useState("");
  // The lowest video track usually carries the talking.
  const fallback = [...audible].reverse().find((t) => t.kind === "video") ?? audible[0];
  const track = audible.some((t) => t.id === chosen) ? chosen : (fallback?.id ?? "");
  const [min, setMin] = useState(0.6);
  const [pad, setPad] = useState(0.12);
  const [auto, setAuto] = useState(true);
  const [threshold, setThreshold] = useState(-35);
  const [looking, setLooking] = useState(false);

  const search = async () => {
    setLooking(true);
    const ranges = await call<{ from: number; to: number }[]>("find_pauses", { track, min, pad, threshold: auto ? null : threshold });
    setLooking(false);
    if (ranges) setPauses({ track, ranges });
  };

  const picked = pauses?.ranges.filter((r) => !r.off) ?? [];
  const saved = picked.reduce((sum, r) => sum + r.to - r.from, 0);
  const cut = () => {
    // From the end, so the earlier times stay true.
    const commands = [...picked].reverse().map((r) => ({ cmd: "cut_range", from: r.from, to: r.to }));
    void run(...commands).then((done) => done && setPauses(null));
  };

  return (
    <div className="pause-panel">
      <div className="prop wide">
        <span className="prop-label">Sprache auf</span>
        <Select value={track} disabled={!audible.length} options={audible.map((t) => ({ value: t.id, label: t.name || t.id }))} onChange={setTrack} />
      </div>
      <div className="prop wide">
        <span className="prop-label">Ab Länge</span>
        <Slider value={min} min={0.2} max={3} step={0.05} unit=" s" commit={setMin} preview={setMin} reset={0.6} />
      </div>
      <div className="prop wide">
        <span className="prop-label">Luft lassen</span>
        <Slider value={pad} min={0} max={0.5} step={0.01} unit=" s" commit={setPad} preview={setPad} reset={0.12} />
      </div>
      <Toggle on={auto} onChange={setAuto} label="Stille automatisch erkennen" />
      {!auto && (
        <div className="prop wide">
          <span className="prop-label">Stille unter</span>
          <Slider value={threshold} min={-60} max={-15} step={1} unit=" dB" commit={setThreshold} preview={setThreshold} reset={-35} />
        </div>
      )}
      <button type="button" className="primary" disabled={!track || looking} onClick={() => void search()}>
        {looking ? "Suche …" : "Pausen suchen"}
      </button>
      {!audible.length && <p className="hint">Erst ein Video mit Ton auf die Timeline legen.</p>}
      {pauses && (
        <>
          <p className="hint">
            {pauses.ranges.length === 0
              ? "Keine Pausen gefunden. Kürzere Länge oder eigenen Schwellwert probieren."
              : "Die Pausen sind in der Timeline markiert. Klick dort oder hier behält eine. Geschnitten wird auf allen Spuren; gesperrte Spuren (z. B. Musik) bleiben, wie sie sind."}
          </p>
          <ul className="pause-list">
            {pauses.ranges.map((r, i) => (
              <li key={i}>
                <input type="checkbox" checked={!r.off} onChange={() => togglePause(i)} aria-label="Schneiden" />
                <button type="button" className="bare" onClick={() => seek(Math.floor(r.from * project.fps))}>
                  {seconds(r.from)} – {seconds(r.to)}
                </button>
                <span>{seconds(r.to - r.from)}</span>
              </li>
            ))}
          </ul>
          <div className="row between">
            <button type="button" onClick={() => setPauses(null)}>Verwerfen</button>
            <button type="button" className="primary" disabled={!picked.length} onClick={cut}>
              {picked.length} schneiden ({seconds(saved)})
            </button>
          </div>
        </>
      )}
    </div>
  );
}
