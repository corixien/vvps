/** Speech to subtitles, their texts and their look. */
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { call, fail, run } from "../core";
import { shownCaptions } from "../engine/captions";
import { timecode } from "../engine/timeline";
import type { Job, Project, SpeechStatus } from "../types";
import { ColorPicker, Segmented, Select, Slider, Toggle } from "./controls";
import { Trash } from "./Icons";
import { confirm } from "./Popups";

const LANGUAGES = [
  { value: "auto", label: "Automatisch erkennen" },
  { value: "de", label: "Deutsch" },
  { value: "en", label: "Englisch" },
  { value: "es", label: "Spanisch" },
  { value: "fr", label: "Französisch" },
  { value: "it", label: "Italienisch" },
  { value: "pt", label: "Portugiesisch" },
  { value: "nl", label: "Niederländisch" },
  { value: "pl", label: "Polnisch" },
  { value: "tr", label: "Türkisch" },
  { value: "ru", label: "Russisch" },
  { value: "uk", label: "Ukrainisch" },
  { value: "ar", label: "Arabisch" },
  { value: "hi", label: "Hindi" },
  { value: "zh", label: "Chinesisch" },
  { value: "ja", label: "Japanisch" },
  { value: "ko", label: "Koreanisch" },
];

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

const stored = (key: string, fallback: string) => localStorage.getItem(key) ?? fallback;

export function CaptionPanel({ project, frame, job, seek }: { project: Project; frame: number; job: Job; seek: (frame: number) => void }) {
  const [status, setStatus] = useState<SpeechStatus | null>(null);
  const [model, setModel] = useState(() => stored("speechModel", "small"));
  const [language, setLanguage] = useState(() => stored("speechLanguage", "auto"));
  const [vocabulary, setVocabulary] = useState(() => stored("speechVocabulary", ""));
  const [track, setTrack] = useState("");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const swap = () => {
    if (!find.trim()) return;
    void run({ cmd: "replace_captions", find, replace }).then((said) => {
      if (said) setFind("");
    });
  };
  const fps = project.fps;
  const busy = job.state === "running" && job.what !== "library";
  const style = project.captionStyle;

  useEffect(() => {
    void invoke<SpeechStatus>("speech_status").then(setStatus, fail);
  }, [job.state]);
  useEffect(() => {
    localStorage.setItem("speechModel", model);
    localStorage.setItem("speechLanguage", language);
    localStorage.setItem("speechVocabulary", vocabulary);
  }, [model, language, vocabulary]);

  const chosen = status?.models.find((m) => m.id === model);
  const missing = status && chosen ? [...(status.engine ? [] : ["engine"]), ...(chosen.installed ? [] : [chosen.id])] : [];
  const size = status && chosen ? (status.engine ? 0 : status.engineSize) + (chosen.installed ? 0 : chosen.size) : 0;

  const install = async () => {
    const yes = await confirm("Spracherkennung laden", {
      text: `Es werden ${megabytes(size)} heruntergeladen (whisper.cpp von ${status!.engineSource} und das Sprachmodell). Danach läuft alles ohne Internet auf diesem Rechner.`,
      ok: "Herunterladen",
    });
    if (yes) void call("speech_install", { items: missing });
  };

  const captions = shownCaptions(project);
  const now = frame / fps;
  const set = (change: Record<string, unknown>) => void run({ cmd: "set_caption_style", ...change });

  return (
    <div className="captions-panel">
      <div className="prop wide">
        <span className="prop-label">Spur</span>
        <Select value={track} options={[{ value: "", label: "Alle mit Ton" }, ...project.tracks.map((t) => ({ value: t.id, label: t.name || t.id }))]} onChange={setTrack} />
      </div>
      <div className="prop wide">
        <span className="prop-label">Sprache</span>
        <Select value={language} options={LANGUAGES} onChange={setLanguage} />
      </div>
      <div className="prop wide">
        <span className="prop-label">Modell</span>
        <Select
          value={model}
          options={(status?.models ?? []).map((m) => ({ value: m.id, label: m.id === "turbo" ? "Genau (turbo)" : "Schnell (small)" }))}
          onChange={setModel}
          tip={chosen?.about}
        />
      </div>
      <textarea
        rows={2}
        value={vocabulary}
        placeholder="Namen und Fachbegriffe, damit sie richtig geschrieben werden"
        aria-label="Fachbegriffe"
        onChange={(e) => setVocabulary(e.target.value)}
      />
      {busy ? (
        <div className="job" role="status">
          <progress max={1} value={job.progress} />
          <span>
            {job.what === "install" ? "Wird geladen" : "Höre zu"} {Math.round(job.progress * 100)} %
          </span>
          {job.what === "transcribe" && (
            <button type="button" onClick={() => void call("cancel_transcribe")}>
              Abbrechen
            </button>
          )}
        </div>
      ) : missing.length ? (
        <button type="button" className="primary" onClick={() => void install()}>
          Spracherkennung laden ({megabytes(size)})
        </button>
      ) : (
        <button type="button" className="primary" disabled={!status} onClick={() => void call("transcribe", { track: track || null, model, language, vocabulary })}>
          {captions.length ? "Neu erkennen" : "Untertitel erzeugen"}
        </button>
      )}
      {job.state === "error" && <p className="problem">{job.message}</p>}

      {captions.length > 0 && (
        <>
          <div className="heading">Aussehen</div>
          <Toggle on={style.visible} onChange={(visible) => set({ visible })} label="Im Bild zeigen" />
          <Segmented
            value={style.look}
            options={[
              { value: "box", label: "Kasten" },
              { value: "ruhig", label: "Schlicht" },
              { value: "wort", label: "Wort für Wort" },
            ]}
            onChange={(look) => set({ look })}
          />
          <div className="prop wide">
            <span className="prop-label">Größe</span>
            <Slider value={style.size} min={24} max={120} step={1} commit={(size) => set({ size })} reset={54} />
          </div>
          <div className="prop wide">
            <span className="prop-label">Höhe im Bild</span>
            <Slider value={style.y} min={0.1} max={1} step={0.01} factor={100} unit=" %" commit={(y) => set({ y })} reset={0.86} />
          </div>
          {style.look === "wort" && (
            <div className="prop wide">
              <span className="prop-label">Markierung</span>
              <ColorPicker value={style.accent} commit={(accent) => set({ accent })} />
            </div>
          )}
          <div className="heading">Suchen und ersetzen</div>
          <div className="replace" onKeyDown={(e) => e.key === "Enter" && swap()}>
            <input value={find} placeholder="Falsch geschrieben" aria-label="Suchen" onChange={(e) => setFind(e.target.value)} />
            <input value={replace} placeholder="Richtig" aria-label="Ersetzen durch" onChange={(e) => setReplace(e.target.value)} />
            <button type="button" disabled={!find.trim()} onClick={swap}>
              Alle ersetzen
            </button>
          </div>
          <div className="heading">Text ({captions.length})</div>
          <ul className="caption-list">
            {captions.map((c, i) => (
              <li key={`${c.id}-${i}`} className={c.from <= now && now < c.to ? "now" : undefined}>
                <button type="button" className="bare time" onClick={() => seek(Math.ceil(c.from * fps))}>
                  {timecode(Math.round(c.from * fps), fps).slice(3, 8)}
                </button>
                <textarea
                  key={c.text}
                  rows={1}
                  defaultValue={c.text}
                  aria-label="Untertiteltext"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={(e) => {
                    const text = e.target.value.trim();
                    if (text && text !== c.text) void run({ cmd: "set_caption", id: c.id, text });
                  }}
                />
                <button type="button" className="bare" aria-label="Löschen" data-tip="Untertitel löschen" onClick={() => void run({ cmd: "remove_caption", id: c.id })}>
                  <Trash size={12} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        onClick={() => void run({ cmd: "add_caption", at: now, end: now + 2, text: "Neuer Untertitel" })}
      >
        Untertitel von Hand hinzufügen
      </button>
    </div>
  );
}
