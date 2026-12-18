/** New and recent projects, or a description from which Claude builds one. */
import { convertFileSrc, inBrowser, invoke, onFileDrop, open } from "../platform";
import { useEffect, useState } from "react";
import { call, fail } from "../core";
import type { Recent } from "../types";
import { Select } from "./controls";
import { Close, Plus } from "./Icons";
import { IMPORT_MODES, type ImportMode } from "./ImportDialog";
import { MEDIA_EXTENSIONS } from "./MediaPanel";
import { ask, contextMenu } from "./Popups";

const date = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });

const fileName = (path: string) => path.split(/[\\/]/).pop()!;

export function StartPage({ current, close }: { current: string; close: () => void }) {
  const [recent, setRecent] = useState<Recent[]>([]);
  const [brief, setBrief] = useState("");
  const [name, setName] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<ImportMode>(() => (localStorage.getItem("importMode") as ImportMode) || "keep");
  const [working, setWorking] = useState(false);

  const load = () => void invoke<Recent[]>("recent_projects").then(setRecent, fail);
  useEffect(load, []);

  const add = (paths: string[]) => setFiles((now) => [...new Set([...now, ...paths])]);
  useEffect(() => {
    const off = onFileDrop((e) => {
      if (e.type === "drop") add(e.paths);
    });
    return () => void off.then((f) => f());
  }, []);

  const openProject = async (dir: string) => {
    setWorking(true);
    const done = await invoke("open_project", { dir }).then(() => true, fail);
    setWorking(false);
    if (done) close();
  };
  const create = async (text: string, projectName: string) => {
    setWorking(true);
    const done = await invoke("new_project", { name: projectName, brief: text, files, mode }).then(() => true, fail);
    setWorking(false);
    if (done) close();
  };
  const newEmpty = async () => {
    const projectName = await ask("Neues Projekt", { placeholder: "Name des Videos", ok: "Anlegen" });
    if (projectName) await create("", projectName);
  };
  const openFolder = async () => {
    const path = await open({ title: "Projekt öffnen", filters: [{ name: "VVPS-Projekt", extensions: ["vvps"] }] });
    if (path) await openProject(path);
  };
  const attach = async () => {
    const paths = await open({ multiple: true, title: "Dateien mitgeben", filters: [{ name: "Video, Bild, Ton", extensions: MEDIA_EXTENSIONS }] });
    if (paths) add(paths);
  };

  return (
    <div className="start-page">
      <div className="start-inner">
        <header>
          <img src="/icon.svg" alt="" />
          <h1>Visual Video Production Suite</h1>
          <button type="button" className="bare" aria-label="Zurück zum Editor" data-tip="Zurück zum Editor" onClick={close}>
            <Close size={18} />
          </button>
        </header>

        {inBrowser && <p className="hint">Das Video beschreibst du im Chat neben dem Editor: Claude schneidet hier mit.</p>}
        {!inBrowser && <form
          className="brief"
          onSubmit={(e) => {
            e.preventDefault();
            void create(brief, name);
          }}
        >
          <label htmlFor="brief">Was für ein Video soll es werden?</label>
          <textarea
            id="brief"
            rows={4}
            autoFocus
            value={brief}
            placeholder="z. B. Ein 60-Sekunden-Erklärvideo für Shorts aus diesen Aufnahmen: Pausen raus, Untertitel, ruhige Übergänge."
            onChange={(e) => setBrief(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.ctrlKey && brief.trim()) void create(brief, name);
            }}
          />
          {files.length > 0 && (
            <ul className="attached">
              {files.map((f) => (
                <li key={f} data-tip={f}>
                  <span>{fileName(f)}</span>
                  <button type="button" className="bare" aria-label="Entfernen" onClick={() => setFiles(files.filter((x) => x !== f))}>
                    <Close size={11} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row">
            <button type="button" onClick={() => void attach()}>
              <Plus size={13} /> Dateien
            </button>
            {files.length > 0 && <Select value={mode} options={IMPORT_MODES.map((m) => ({ value: m.value, label: m.label }))} onChange={setMode} />}
            <input value={name} placeholder="Name (sonst aus der Beschreibung)" aria-label="Projektname" onChange={(e) => setName(e.target.value)} />
            <button className="primary" disabled={!brief.trim() || working}>
              {working ? "Wird angelegt …" : "Los geht’s"}
            </button>
          </div>
        </form>}

        <div className="row">
          <button type="button" onClick={() => void newEmpty()}>Leeres Projekt</button>
          <button type="button" onClick={() => void openFolder()}>Projekt öffnen …</button>
        </div>

        {recent.length > 0 && (
          <>
            <h2>Zuletzt geöffnet</h2>
            <ul className="recent">
              {recent.map((r) => (
                <li key={r.dir}>
                  <button
                    type="button"
                    className={r.dir === current ? "card current" : "card"}
                    data-tip={r.dir}
                    disabled={working}
                    onClick={() => void openProject(r.dir)}
                    onContextMenu={(e) =>
                      contextMenu(e, [
                        { label: "Öffnen", run: () => void openProject(r.dir) },
                        { label: "Ordner im Explorer zeigen", run: () => void call("reveal", { path: r.dir }) },
                        "line",
                        { label: "Aus der Liste entfernen", run: () => void invoke("forget_project", { dir: r.dir }).then(load, fail) },
                      ])
                    }
                  >
                    <span className="shot">{r.thumb ? <img src={convertFileSrc(r.thumb)} alt="" /> : null}</span>
                    <b>{r.name}</b>
                    <small>{r.dir === current ? "geöffnet" : date(r.opened)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
