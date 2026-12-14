import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, fail, onError, run } from "./core";
import { Compositor } from "./engine/compositor";
import { graphicFor, type GraphicInfo } from "./engine/graphics";
import { Player } from "./engine/player";
import { renderGraphic, renderStill, renderVideo } from "./engine/render";
import { timecode } from "./engine/timeline";
import { TRANSITIONS } from "./engine/transitions";
import { clipEnd, projectLength, type EditorState, type ExportStatus, type Media, type Project } from "./types";
import { Inspector } from "./ui/Inspector";
import { MediaPanel } from "./ui/MediaPanel";
import { Menu, type Item } from "./ui/Menu";
import { Terminal } from "./ui/Terminal";
import { Timeline } from "./ui/Timeline";

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key);
    return stored === null ? initial : (JSON.parse(stored) as T);
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

/** Ids of clips that are new or different. */
function changed(before: Project, after: Project): string[] {
  const old = new Map(before.tracks.flatMap((t) => t.clips.map((c) => [c.id, JSON.stringify([t.id, c])])));
  return after.tracks.flatMap((t) => t.clips.filter((c) => old.get(c.id) !== JSON.stringify([t.id, c])).map((c) => c.id));
}

export function App() {
  const [state, setState] = useState<EditorState | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(40);
  const [theme, setTheme] = useStored("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const [showMedia, setShowMedia] = useStored("media", true);
  const [showClaude, setShowClaude] = useStored("claude", true);
  const [autoAllow, setAutoAllow] = useStored("autoAllow", false);
  const [message, setMessage] = useState("");
  const [claude, setClaude] = useState("");
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState<ExportStatus | null>(null);
  const [naming, setNaming] = useState(false);
  const [ghost, setGhost] = useState<{ name: string; x: number; y: number } | null>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const current = useRef<EditorState | null>(null);
  const frameRef = useRef(0);
  const claudeActive = useRef(false);

  const project = state?.project;
  const length = project ? projectLength(project) : 0;

  const seek = useCallback((next: number) => {
    frameRef.current = Math.max(0, next);
    setFrame(frameRef.current);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Everything the Rust core tells the window.
  useEffect(() => {
    onError(setMessage);
    const offs: Promise<() => void>[] = [];
    const on = <T,>(name: string, handle: (payload: T) => void) =>
      offs.push(listen<T>(name, (e) => handle(e.payload)));

    const apply = (next: EditorState) => {
      const before = current.current;
      current.current = next;
      setState(next);
      if (before && before.dir !== next.dir) {
        setSelected(null);
        setPlaying(false);
        seek(0);
      } else if (before && claudeActive.current) {
        const ids = changed(before.project, next.project);
        if (ids.length) {
          setTouched(new Set(ids));
          setTimeout(() => setTouched(new Set()), 1600);
        }
      }
    };

    on<EditorState>("state", apply);
    on("claude-start", () => {
      claudeActive.current = true;
      setPlaying(false);
    });
    on<string[]>("claude-did", (said) => {
      setClaude(said.length > 1 ? `${said.at(-1)} (+${said.length - 1} weitere)` : (said[0] ?? ""));
      setTimeout(() => (claudeActive.current = false), 300);
    });
    on<number>("seek", (seconds) => seek(Math.round(seconds * (current.current?.project.fps ?? 30))));
    on<ExportStatus>("export", setExporting);

    /** The core asks for something only the window can do. */
    const answer = async (id: number, work: () => Promise<Blob | string>) => {
      const headers: Record<string, string> = { "x-id": String(id) };
      let body: Uint8Array;
      try {
        const result = await work();
        body = typeof result === "string" ? new TextEncoder().encode(result) : new Uint8Array(await result.arrayBuffer());
      } catch (error) {
        headers["x-error"] = "1";
        body = new TextEncoder().encode(String(error));
      }
      await invoke("answer_frame", body, { headers }).catch(fail);
    };
    const graphicMedia = (id: string) => {
      const found = current.current!.project.media.find((m) => m.id === id);
      if (!found) throw new Error(`Grafik ${id} gibt es nicht`);
      return found;
    };
    on<{ id: number; time: number }>("frame-request", ({ id, time }) =>
      void answer(id, () => renderStill(current.current!.project, time)),
    );
    on<{ id: number; media: string }>("graphic-info", ({ id, media }) =>
      void answer(id, async () => JSON.stringify(await graphicFor(graphicMedia(media)).info)),
    );
    on<{ id: number; media: string }>("graphic-check", ({ id, media }) =>
      void answer(id, () => renderGraphic(current.current!.project, graphicMedia(media))),
    );

    on("export-request", async () => {
      setPlaying(false);
      try {
        await renderVideo(
          current.current!.project,
          (position, data) => invoke("export_chunk", data, { headers: { "x-position": String(position) } }),
          (progress) => void invoke("export_progress", { progress }),
        );
        await invoke("export_finish", { error: null });
      } catch (error) {
        fail(error);
        await invoke("export_finish", { error: String(error) });
      }
    });

    offs.push(
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === "drop") void call("import", { paths: e.payload.paths });
      }),
    );

    void Promise.all(offs).then(async () => {
      const start = await call<{ state: EditorState }>("init");
      if (start) apply(start.state);
    });
    return () => offs.forEach((off) => void off.then((f) => f()));
  }, [seek]);

  // Preview: the player follows the playhead, and drives it while playing.
  const ready = state !== null;
  useEffect(() => {
    if (!ready) return;
    player.current = new Player(new Compositor(canvas.current!), fail);
    return () => player.current?.dispose();
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    let handle = 0;
    const from = frameRef.current;
    const begun = performance.now();
    let last = -1;
    const tick = (now: number) => {
      const data = current.current!.project;
      if (playing) {
        const end = projectLength(data);
        const next = from + (Math.max(0, now - begun) / 1000) * data.fps;
        if (next >= end) {
          seek(Math.max(0, end - 1));
          setPlaying(false);
        } else if (Math.floor(next) !== last) {
          last = Math.floor(next);
          seek(last);
        }
      }
      try {
        player.current!.show(data, frameRef.current, playing);
      } catch (error) {
        fail(error);
        setPlaying(false);
        return;
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [ready, playing, seek]);

  // Tell the core where the human is looking, so Claude knows what "this" is.
  const seconds = project ? frame / project.fps : 0;
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(() => void call("set_ui", { playhead: seconds, selected }), 150);
    return () => clearTimeout(timer);
  }, [seconds, selected, playing]);

  const clip = project?.tracks.flatMap((t) => t.clips).find((c) => c.id === selected);
  const at = seconds;

  // Names of the graphics for the menu; re-read when one is saved.
  const graphics = project?.media.filter((m) => m.kind === "graphic") ?? [];
  const graphicsKey = graphics.map((m) => `${m.path}@${m.revision}`).join();
  const [infos, setInfos] = useState<Record<string, GraphicInfo>>({});
  useEffect(() => {
    let stale = false;
    void Promise.all(
      graphics.map((m) => graphicFor(m).info.then((info) => [m.id, info] as const, () => null)),
    ).then((list) => !stale && setInfos(Object.fromEntries(list.filter((e) => e !== null))));
    return () => {
      stale = true;
    };
  }, [graphicsKey]);

  const addGraphic = async (media: Media) => {
    const said = await run({ cmd: "add_clip", media: media.id, at: seconds });
    const id = said?.[0]?.match(/Clip (\w+)/)?.[1];
    if (!id) return;
    setSelected(id);
    // At its first frame a title is still invisible, so show it arrived.
    seek(frameRef.current + Math.round((current.current?.project.fps ?? 30) * 1.5));
  };

  const togglePlay = () => {
    if (!playing && frameRef.current >= length - 1) seek(0);
    setPlaying(!playing && length > 0);
  };
  const split = () => void run(clip && clip.start < frame && frame < clipEnd(clip) ? { cmd: "split", at, clip: clip.id } : { cmd: "split", at });
  const remove = (ripple: boolean) => clip && void run({ cmd: "delete", clip: clip.id, ripple });
  const marker = () => {
    const text = prompt("Anmerkung für Claude an dieser Stelle:");
    if (text?.trim()) void run({ cmd: "add_marker", at, text: text.trim() });
  };
  const importFiles = async () => {
    const paths = await open({
      multiple: true,
      title: "Medien importieren",
      filters: [{ name: "Video, Bild, Ton", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "png", "jpg", "jpeg", "webp", "mp3", "wav", "m4a", "flac", "ogg", "aac"] }],
    });
    if (paths) await call("import", { paths });
  };
  const openProject = async () => {
    const dir = await open({ directory: true, title: "Projektordner öffnen" });
    if (dir) await call("open_project", { dir });
  };
  const addMedia = (media: Media, atSeconds?: number, track?: string) =>
    void run({ cmd: "add_clip", media: media.id, at: atSeconds, track });

  // Dragging from the media list onto a track.
  const startDrag = (media: Media, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const origin = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (m: PointerEvent) => {
      moved ||= Math.hypot(m.clientX - origin.x, m.clientY - origin.y) > 5;
      if (moved) setGhost({ name: media.name, x: m.clientX, y: m.clientY });
    };
    const up = (u: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      setGhost(null);
      const lane = document.elementFromPoint(u.clientX, u.clientY)?.closest<HTMLElement>(".lane");
      if (!moved || !lane || !project) return;
      const x = u.clientX - lane.getBoundingClientRect().left;
      addMedia(media, Math.max(0, x / zoom), lane.dataset.track);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest(".terminal, input, textarea, .panel")) return;
      const step = e.shiftKey ? (current.current?.project.fps ?? 30) : 1;
      const actions: Record<string, () => void> = e.ctrlKey
        ? {
            z: () => void call("undo"),
            y: () => void call("redo"),
            i: () => void importFiles(),
          }
        : {
            " ": togglePlay,
            s: split,
            m: marker,
            Delete: () => remove(e.shiftKey),
            ArrowLeft: () => seek(frameRef.current - step),
            ArrowRight: () => seek(frameRef.current + step),
            Home: () => seek(0),
            End: () => seek(Math.max(0, length - 1)),
          };
      const action = actions[e.key];
      if (action) {
        e.preventDefault();
        action();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  if (!state || !project) return <div className="loading">{message || "Projekt wird geöffnet …"}</div>;

  const format = (width: number, height: number): Item => ({
    label: `${width} × ${height}${width > height ? " (quer)" : width < height ? " (hochkant)" : " (quadratisch)"}`,
    checked: project.width === width && project.height === height,
    run: () => void run({ cmd: "set_project", width, height }),
  });
  const busy = exporting?.state === "rendering" || exporting?.state === "mixing";
  const scale = 960 / Math.max(project.width, project.height);
  const even = (v: number) => Math.round((v * scale) / 2) * 2;

  return (
    <div className={showClaude ? "app with-claude" : "app"}>
      <header>
        <img className="logo" src="/icon.svg" alt="" />
        <nav>
          <Menu
            label="Datei"
            items={[
              { label: "Neues Projekt …", run: () => setNaming(true) },
              { label: "Projekt öffnen …", run: () => void openProject() },
              "line",
              { label: "Medien importieren …", keys: "Strg+I", run: () => void importFiles() },
              { label: "Video exportieren", disabled: busy || length === 0, run: () => void call("export", {}) },
              "line",
              { heading: "Format" },
              format(1920, 1080),
              format(1080, 1920),
              format(1080, 1080),
              format(3840, 2160),
            ]}
          />
          <Menu
            label="Bearbeiten"
            items={[
              { label: "Rückgängig", keys: "Strg+Z", disabled: !state.canUndo, run: () => void call("undo") },
              { label: "Wiederholen", keys: "Strg+Y", disabled: !state.canRedo, run: () => void call("redo") },
              "line",
              { label: "An der Abspielposition teilen", keys: "S", disabled: length === 0, run: split },
              { label: "Clip löschen", keys: "Entf", disabled: !clip, run: () => remove(false) },
              { label: "Löschen und Lücke schließen", keys: "Umschalt+Entf", disabled: !clip, run: () => remove(true) },
              "line",
              { label: "Anmerkung setzen …", keys: "M", run: marker },
              { label: "Videospur hinzufügen", run: () => void run({ cmd: "add_track", kind: "video" }) },
              { label: "Tonspur hinzufügen", run: () => void run({ cmd: "add_track", kind: "audio" }) },
            ]}
          />
          <Menu
            label="Titel"
            items={[
              { heading: "An der Abspielposition einfügen" },
              ...graphics.map((m) => ({ label: infos[m.id]?.name ?? m.name, run: () => void addGraphic(m) })),
              "line",
              { heading: "Eigene Grafiken? Frag Claude." },
            ]}
          />
          <Menu
            label="Übergänge"
            items={[
              { heading: clip ? "In den ausgewählten Clip" : "Erst einen Clip auswählen" },
              ...(["ruhig", "edit"] as const).flatMap((group): Item[] => [
                { heading: group === "ruhig" ? "Ruhig" : "Edit" },
                ...TRANSITIONS.filter((t) => t.group === group).map((t) => ({
                  label: t.name,
                  disabled: !clip,
                  checked: clip?.transition?.id === t.id,
                  run: () => void run({ cmd: "set_transition", clip: clip!.id, transition: t.id }),
                })),
              ]),
              "line",
              { label: "Entfernen", disabled: !clip?.transition, run: () => void run({ cmd: "set_transition", clip: clip!.id, transition: null }) },
            ]}
          />
          <Menu
            label="Ansicht"
            items={[
              { label: "Dunkles Design", checked: theme === "dark", run: () => setTheme(theme === "dark" ? "light" : "dark") },
              { label: "Medienliste", checked: showMedia, run: () => setShowMedia(!showMedia) },
              { label: "Claude", checked: showClaude, run: () => setShowClaude(!showClaude) },
              "line",
              { label: "Claude schneidet ohne Nachfrage (startet neu)", checked: autoAllow, run: () => setAutoAllow(!autoAllow) },
            ]}
          />
        </nav>
        <span className="project-name" title={state.dir}>{project.name}</span>
        {busy && (
          <span className="progress" role="status">
            {exporting.state === "mixing" ? "Ton wird gemischt" : `Export ${Math.round(exporting.progress * 100)} %`}
          </span>
        )}
        <button className="primary" disabled={busy || length === 0} onClick={() => void call("export", {})}>
          Exportieren
        </button>
      </header>

      <div className="work">
        <div className={showMedia ? "upper with-media" : "upper"}>
          {showMedia && <MediaPanel media={project.media.filter((m) => m.kind !== "graphic")} add={addMedia} startDrag={startDrag} importFiles={() => void importFiles()} />}
          <section className="preview">
            <div className="frame">
              <canvas ref={canvas} width={even(project.width)} height={even(project.height)} />
              {length === 0 && <p className="empty">Importiere ein Video und ziehe es auf die Timeline, oder bitte Claude darum.</p>}
              {claude && <p className="claude-did" key={claude + state.canUndo} onAnimationEnd={() => setClaude("")}>Claude: {claude}</p>}
            </div>
            <div className="transport">
              <button title="Zum Anfang (Pos1)" aria-label="Zum Anfang" onClick={() => seek(0)}>⏮</button>
              <button className="play" title="Abspielen (Leertaste)" aria-label={playing ? "Pause" : "Abspielen"} onClick={togglePlay}>
                {playing ? "❚❚" : "▶"}
              </button>
              <span className="timecode">
                {timecode(frame, project.fps)} <span>/ {timecode(length, project.fps)}</span>
              </span>
            </div>
          </section>
        </div>
        <div className="tools">
          {clip ? (
            <Inspector clip={clip} media={project.media.find((m) => m.id === clip.media)} info={infos[clip.media]} fps={project.fps} />
          ) : (
            <span className="hint">Clip anklicken, um ihn zu bearbeiten.</span>
          )}
          <div className="spacer" />
          <button disabled={length === 0} onClick={split} title="S">Teilen</button>
          <button disabled={!clip} onClick={() => remove(true)} title="Umschalt+Entf">Löschen</button>
          <button onClick={marker} title="M">Anmerkung</button>
          <input type="range" aria-label="Zoom der Timeline" min={4} max={200} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </div>
        <Timeline project={project} frame={frame} selected={selected} touched={touched} labels={infos} zoom={zoom} setZoom={setZoom} seek={seek} select={setSelected} />
      </div>

      <aside hidden={!showClaude}>
        <Terminal key={state.dir} autoAllow={autoAllow} />
      </aside>

      {message && (
        <div className="toast" role="alert">
          <span>{message}</span>
          <button onClick={() => setMessage("")}>Schließen</button>
        </div>
      )}
      {(exporting?.state === "done" || exporting?.state === "error") && (
        <div className="toast" role="status">
          <span>{exporting.state === "done" ? `Video gespeichert: ${exporting.path}` : `Export fehlgeschlagen: ${exporting.message}`}</span>
          <button onClick={() => setExporting(null)}>Schließen</button>
        </div>
      )}
      {naming && (
        <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && setNaming(false)}>
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              const name = new FormData(e.currentTarget).get("name") as string;
              setNaming(false);
              void call("new_project", { name });
            }}
          >
            <label htmlFor="name">Name des neuen Projekts</label>
            <input id="name" name="name" autoFocus required />
            <div className="row">
              <button type="button" onClick={() => setNaming(false)}>Abbrechen</button>
              <button className="primary">Anlegen</button>
            </div>
          </form>
        </div>
      )}
      {ghost && <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.name}</div>}
    </div>
  );
}
