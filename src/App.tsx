import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, fail, onError, run } from "./core";
import { Compositor } from "./engine/compositor";
import { applyDraft, type Draft } from "./engine/draft";
import { graphicFor, type GraphicInfo } from "./engine/graphics";
import { Player } from "./engine/player";
import { renderGraphic, renderStill, renderVideo } from "./engine/render";
import { TRANSITIONS } from "./engine/transitions";
import { clipEnd, projectLength, type Clip, type EditorState, type ExportPlan, type ExportStatus, type Job, type Media, type Project, type Track } from "./types";
import { CaptionPanel } from "./ui/CaptionPanel";
import { ClipPanel } from "./ui/ClipPanel";
import { drag } from "./ui/controls";
import { ExportDialog } from "./ui/ExportDialog";
import { Blade, Close, Pointer, Trash, Flag } from "./ui/Icons";
import { IMPORT_MODES, ImportDialog, type ImportMode } from "./ui/ImportDialog";
import { MEDIA_EXTENSIONS, MediaPanel } from "./ui/MediaPanel";
import { Menu, type Item } from "./ui/Menu";
import { PausePanel } from "./ui/PausePanel";
import { ask, confirm, Dialog, Popups } from "./ui/Popups";
import { Preview, previewSize, type Quality } from "./ui/Preview";
import { StartPage } from "./ui/StartPage";
import { Terminal } from "./ui/Terminal";
import { Timeline, type Pauses } from "./ui/Timeline";
import { MAX_ZOOM, MIN_ZOOM } from "./ui/ZoomBar";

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

const SHORTCUTS: [string, string][] = [
  ["Leertaste", "Abspielen und anhalten"],
  ["J · K · L", "Rückwärts · Halt · Vorwärts (mehrfach: schneller)"],
  ["Pfeil links / rechts", "Ein Bild (mit Umschalt: eine Sekunde)"],
  ["Pfeil hoch / runter", "Voriger / nächster Schnitt"],
  ["Pos1 / Ende", "Anfang / Ende"],
  ["I / O · Umschalt+X", "Bereich setzen · aufheben"],
  ["V / C", "Auswahl- / Klingenwerkzeug"],
  ["S", "An der Abspielposition teilen"],
  ["M", "Anmerkung für Claude"],
  ["Entf · Umschalt+Entf", "Löschen · mit Lücke schließen"],
  ["Strg+C / X / V / D", "Kopieren, ausschneiden, einfügen, duplizieren"],
  ["Strg+A", "Alle Clips auswählen"],
  ["Strg+Z / Y", "Rückgängig / wiederholen"],
  ["Strg+Mausrad · + / −", "Timeline zoomen"],
  ["Umschalt+Z", "Ganze Timeline zeigen"],
  ["F", "Vorschau im Vollbild"],
  ["Umschalt+L", "Wiederholen"],
  ["Strg+I / E", "Importieren / exportieren"],
];

export function App() {
  const [state, setState] = useState<EditorState | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [zoom, setZoom] = useStored("zoom", 40);
  const [scroll, setScroll] = useState(0);
  const [theme, setTheme] = useStored("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const [showLeft, setShowLeft] = useStored("media", true);
  const [showPanel, setShowPanel] = useStored("clipPanel", true);
  const [showClaude, setShowClaude] = useStored("claude", true);
  const [autoAllow, setAutoAllow] = useStored("autoAllow", false);
  const [claudeWidth, setClaudeWidth] = useStored("claudeWidth", 380);
  const [timelineHeight, setTimelineHeight] = useStored("timelineHeight", 260);
  const [quality, setQuality] = useStored<Quality>("previewQuality", "auto");
  const [overlays, setOverlays] = useStored<Record<string, boolean>>("overlays", {});
  const [tab, setTab] = useStored<"media" | "captions" | "pauses">("leftTab", "media");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<{ id: number; text: string } | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState<ExportStatus | null>(null);
  const [job, setJob] = useState<Job>({ state: "", what: "", progress: 0, message: "" });
  const [dialog, setDialog] = useState<"export" | "shortcuts" | null>(null);
  const [start, setStart] = useState(false);
  const [importing, setImporting] = useState<string[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [blade, setBlade] = useState(false);
  const [curves, setCurves] = useState<string[]>([]);
  const [pauses, setPauses] = useState<Pauses | null>(null);
  const [ghost, setGhost] = useState<{ name: string; x: number; y: number } | null>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const current = useRef<EditorState | null>(null);
  const frameRef = useRef(0);
  const claudeActive = useRef(false);
  const startOpen = useRef(false);
  const notes = useRef(0);
  const clipboard = useRef<{ track: string; clip: Clip }[]>([]);
  startOpen.current = start;

  const project = state?.project;
  const fps = project?.fps ?? 30;
  const length = project ? projectLength(project) : 0;
  const shown = useMemo(() => project && applyDraft(project, draft, frame), [project, draft, draft ? frame : 0]);
  const allClips = project?.tracks.flatMap((t) => t.clips.map((clip) => ({ clip, track: t }))) ?? [];
  const primary = allClips.find((c) => c.clip.id === selected.at(-1));
  const chosen = allClips.filter((c) => selected.includes(c.clip.id));

  const seek = useCallback((next: number) => {
    frameRef.current = Math.max(0, Math.round(next));
    setFrame(frameRef.current);
  }, []);
  const setView = useCallback(
    (z: number, s: number) => {
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)));
      setScroll(Math.max(0, s));
    },
    [setZoom],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Curves and selection belong to what is still there.
  const primaryId = primary?.clip.id;
  useEffect(() => setCurves([]), [primaryId]);

  const importPaths = useCallback((paths: string[]) => {
    if (!paths.length) return;
    const mode = localStorage.getItem("importMode") as ImportMode | null;
    if (mode) void call("import", { paths, mode });
    else setImporting(paths);
  }, []);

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
      if (before && before.file !== next.file) {
        setSelected([]);
        setPlaying(false);
        setPauses(null);
        setDraft(null);
        setScroll(0);
        seek(0);
      } else if (before && claudeActive.current) {
        const ids = changed(before.project, next.project);
        if (ids.length) {
          setTouched(new Set(ids));
          setTimeout(() => setTouched(new Set()), 1600);
        }
      }
      // Marked pauses are only true for the timeline they were found in.
      if (before && JSON.stringify(before.project.tracks) !== JSON.stringify(next.project.tracks)) setPauses(null);
    };
    const say = (text: string) => setNote({ id: ++notes.current, text });

    on<EditorState>("state", apply);
    on("claude-start", () => {
      claudeActive.current = true;
      setPlaying(false);
    });
    on<string[]>("claude-did", (said) => {
      say(said.length > 1 ? `${said.at(-1)} (+${said.length - 1} weitere)` : (said[0] ?? ""));
      setTimeout(() => (claudeActive.current = false), 300);
    });
    on<number>("seek", (seconds) => seek(seconds * (current.current?.project.fps ?? 30)));
    on<ExportStatus>("export", setExporting);
    on<Job>("job", setJob);
    on<string>("problem", setMessage);
    on<Pauses>("pauses", (found) => {
      setPauses(found);
      setTab("pauses");
      setShowLeft(true);
    });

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

    on<ExportPlan>("export-request", async (plan) => {
      setPlaying(false);
      try {
        await renderVideo(
          current.current!.project,
          plan,
          (position, data) => invoke("export_chunk", data, { headers: { "x-position": String(position) } }),
          (progress) => invoke("export_progress", { progress }),
        );
        await invoke("export_finish", { error: null });
      } catch (error) {
        // A cancelled export is not an error worth showing.
        if (!String(error).includes("abgebrochen")) fail(error);
        await invoke("export_finish", { error: String(error) });
      }
    });

    offs.push(
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === "drop" && !startOpen.current) importPaths(e.payload.paths);
      }),
    );

    void Promise.all(offs).then(async () => {
      const first = await call<{ state: EditorState; job: Job; start: boolean }>("init");
      if (!first) return;
      apply(first.state);
      setJob(first.job);
      setStart(first.start);
    });
    return () => offs.forEach((off) => void off.then((f) => f()));
  }, [seek, importPaths]);

  // A picture of the project for the start page.
  useEffect(() => {
    if (!state || length === 0) return;
    const timer = setTimeout(() => {
      const data = current.current!.project;
      void renderStill(data, Math.min(1, projectLength(data) / data.fps / 2), 320)
        .then(async (blob) => invoke("save_thumbnail", new Uint8Array(await blob.arrayBuffer())))
        .catch(() => {});
    }, 5000);
    return () => clearTimeout(timer);
  }, [state?.file, length]);

  // Preview: the player follows the playhead, and drives it while playing.
  const ready = state !== null;
  useEffect(() => {
    if (!ready) return;
    player.current = new Player(new Compositor(canvas.current!), fail);
    return () => player.current?.dispose();
  }, [ready]);

  const live = useRef({ project: shown, processed: {} as Record<string, string | null>, full: false, loop, range: [0, 0] });
  const [cw, ch] = project ? previewSize(project, quality) : [960, 540];
  live.current = {
    project: shown,
    processed: state?.processed ?? {},
    full: Math.min(cw, ch) > 540,
    loop,
    range:
      project && (project.markIn !== null || project.markOut !== null)
        ? [project.markIn ?? 0, project.markOut ?? length]
        : [0, length],
  };

  useEffect(() => {
    if (!ready) return;
    let handle = 0;
    let from = frameRef.current;
    let begun = performance.now();
    let last = from;
    const tick = (now: number) => {
      const { project: data, processed, full, loop, range } = live.current;
      if (!data) return;
      if (playing) {
        // The human moved the playhead while it was running.
        if (frameRef.current !== last) {
          from = frameRef.current;
          begun = now;
          last = from;
        }
        const end = projectLength(data);
        const next = from + (Math.max(0, now - begun) / 1000) * data.fps * rate;
        const stop = loop ? (range[1] as number) : end;
        if (rate > 0 && next >= stop) {
          if (loop) {
            from = range[0] as number;
            begun = now;
            seek(from);
          } else {
            seek(Math.max(0, end - 1));
            setPlaying(false);
          }
          last = frameRef.current;
        } else if (rate < 0 && next <= 0) {
          seek(0);
          last = 0;
          setPlaying(false);
        } else if (Math.floor(next) !== last) {
          seek(Math.floor(next));
          last = frameRef.current;
        }
      }
      try {
        // Backwards the pictures are sought one by one, media cannot play that way.
        player.current!.show(data, frameRef.current, { playing: playing && rate > 0, processed, full, rate: Math.abs(rate) });
      } catch (error) {
        fail(error);
        setPlaying(false);
        return;
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [ready, playing, rate, seek]);

  // Tell the core where the human is looking, so Claude knows what "this" is.
  const seconds = frame / fps;
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(() => void call("set_ui", { playhead: seconds, selected: selected.at(-1) ?? null }), 150);
    return () => clearTimeout(timer);
  }, [seconds, selected, playing]);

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

  const added = (said: string[] | undefined) => said?.[0]?.match(/c\d+/g) ?? [];

  const addGraphic = async (media: Media) => {
    const ids = added(await run({ cmd: "add_clip", media: media.id, at: seconds }));
    if (!ids.length) return;
    setSelected(ids.slice(0, 1));
    // At its first frame a title is still invisible, so show it arrived.
    seek(frameRef.current + Math.round(fps * 1.5));
  };

  const play = (next: number) => {
    setRate(next);
    if (next > 0 && frameRef.current >= length - 1) seek(0);
    setPlaying(length > 0);
  };
  const togglePlay = () => (playing ? setPlaying(false) : play(1));
  const shuttle = (direction: 1 | -1) => play(playing && Math.sign(rate) === direction ? direction * Math.min(8, Math.abs(rate) * 2) : direction);

  const cuts = () =>
    [...new Set([0, length, ...allClips.flatMap(({ clip }) => [clip.start, clipEnd(clip)]), ...(project?.markers.map((m) => m.at) ?? [])])].sort((a, b) => a - b);
  const jumpCut = (direction: 1 | -1) => {
    const list = cuts();
    const next = direction > 0 ? list.find((c) => c > frameRef.current) : [...list].reverse().find((c) => c < frameRef.current);
    if (next !== undefined) seek(Math.min(next, Math.max(0, length - 1)));
  };
  const setRange = (side: "in" | "out") => void run({ cmd: "set_range", [side === "in" ? "mark_in" : "mark_out"]: frameRef.current / fps });

  const split = () => {
    const at = frameRef.current / fps;
    const hit = chosen.filter(({ clip }) => clip.start < frameRef.current && frameRef.current < clipEnd(clip));
    void run(...(hit.length ? hit.map(({ clip }) => ({ cmd: "split", at, clip: clip.id })) : [{ cmd: "split", at }]));
  };
  const remove = (ripple: boolean) => {
    if (!chosen.length) return;
    // From the back, so closing gaps does not move what is still to go.
    const list = [...chosen].sort((a, b) => b.clip.start - a.clip.start);
    void run(...list.map(({ clip }) => ({ cmd: "delete", clip: clip.id, ripple }))).then((done) => done && setSelected([]));
  };
  const copy = () => {
    if (chosen.length) clipboard.current = chosen.map(({ clip, track }) => ({ track: track.id, clip }));
  };
  const paste = async (at: number) => {
    if (!clipboard.current.length) return;
    const ids = added(await run({ cmd: "paste", clips: clipboard.current, at }));
    if (ids.length) setSelected(ids);
  };
  const duplicate = () => {
    if (!chosen.length) return;
    copy();
    void paste(Math.max(...chosen.map(({ clip }) => clipEnd(clip))) / fps);
  };
  const marker = async (at = frameRef.current / fps) => {
    const text = await ask("Anmerkung für Claude", { ok: "Setzen", long: true, placeholder: "Was soll an dieser Stelle passieren?" });
    if (text) void run({ cmd: "add_marker", at, text });
  };
  const fit = () => setView(((document.querySelector(".lanes")?.clientWidth ?? 800) - 20) / Math.max(1, length / fps), 0);

  const importFiles = async () => {
    const paths = await open({ multiple: true, title: "Medien importieren", filters: [{ name: "Video, Bild, Ton", extensions: MEDIA_EXTENSIONS }] });
    if (paths) importPaths(paths);
  };
  const openProject = async () => {
    const dir = await open({ title: "Projekt öffnen", filters: [{ name: "VVPS-Projekt", extensions: ["vvps"] }] });
    if (dir) await call("open_project", { dir });
  };
  const rename = async () => {
    const name = renaming?.trim();
    setRenaming(null);
    if (!name || name === project?.name) return;
    // Lets go of the files, so the folder can move.
    setPlaying(false);
    player.current?.release();
    await call("rename_project", { name });
  };
  const addMedia = (media: Media, atSeconds?: number, track?: string) =>
    void run({ cmd: "add_clip", media: media.id, at: atSeconds, track }).then((said) => {
      const ids = added(said);
      if (ids.length) setSelected(ids.slice(0, 1));
    });

  // Dragging from the media list onto a track.
  const startDrag = (media: Media, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const origin = { x: e.clientX, y: e.clientY };
    let moved = false;
    drag(
      e,
      (m) => {
        moved ||= Math.hypot(m.clientX - origin.x, m.clientY - origin.y) > 5;
        if (moved) setGhost({ name: media.name, x: m.clientX, y: m.clientY });
      },
      (u) => {
        setGhost(null);
        const lane = document.elementFromPoint(u.clientX, u.clientY)?.closest<HTMLElement>(".lane[data-track]");
        if (!moved || !lane) return;
        const x = u.clientX - lane.getBoundingClientRect().left;
        addMedia(media, Math.max(0, x / zoom), lane.dataset.track);
      },
    );
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : document.body;
      if (dialog || start || importing || target.closest(".terminal, input:not([type=range]):not([type=checkbox]), textarea, .floating, .backdrop")) return;
      const step = e.shiftKey ? fps : 1;
      const name = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const actions: Record<string, () => void> = e.ctrlKey
        ? {
            z: () => void call(e.shiftKey ? "redo" : "undo"),
            y: () => void call("redo"),
            i: () => void importFiles(),
            e: () => length > 0 && setDialog("export"),
            c: copy,
            x: () => {
              copy();
              remove(false);
            },
            v: () => void paste(frameRef.current / fps),
            d: duplicate,
            a: () => setSelected(allClips.map((c) => c.clip.id)),
          }
        : {
            " ": togglePlay,
            k: () => setPlaying(false),
            j: () => shuttle(-1),
            l: () => (e.shiftKey ? setLoop(!loop) : shuttle(1)),
            s: split,
            m: () => void marker(),
            c: () => setBlade(true),
            v: () => setBlade(false),
            i: () => setRange("in"),
            o: () => setRange("out"),
            x: () => e.shiftKey && void run({ cmd: "set_range", clear: true }),
            z: () => e.shiftKey && fit(),
            f: () => {
              const frameBox = document.querySelector(".preview .frame")!;
              void (document.fullscreenElement ? document.exitFullscreen() : frameBox.requestFullscreen());
            },
            "+": () => setView(zoom * 1.3, scroll),
            "-": () => setView(zoom / 1.3, scroll),
            Delete: () => remove(e.shiftKey),
            Backspace: () => remove(e.shiftKey),
            Escape: () => {
              setBlade(false);
              setSelected([]);
            },
            ArrowLeft: () => seek(frameRef.current - step),
            ArrowRight: () => seek(frameRef.current + step),
            ArrowUp: () => jumpCut(-1),
            ArrowDown: () => jumpCut(1),
            Home: () => seek(0),
            End: () => seek(Math.max(0, length - 1)),
          };
      const action = actions[name];
      if (action) {
        e.preventDefault();
        // A focused button would otherwise be pressed by the space bar.
        if (target.closest("button")) target.blur();
        action();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  if (!state || !project || !shown) return <div className="loading">{message || "Projekt wird geöffnet …"}</div>;

  const format = (width: number, height: number, label: string): Item => ({
    label: `${width} × ${height} (${label})`,
    checked: project.width === width && project.height === height,
    run: () => void run({ cmd: "set_project", width, height }),
  });
  const busy = exporting?.state === "rendering" || exporting?.state === "mixing";
  const importMode = localStorage.getItem("importMode");
  const rememberMode = (mode: string | null) => {
    if (mode) localStorage.setItem("importMode", mode);
    else localStorage.removeItem("importMode");
    setMessage("");
  };

  const clipItems = (clip: Clip, track: Track, at: number): Item[] => {
    const media = project.media.find((m) => m.id === clip.media);
    const within = clip.start < at && at < clipEnd(clip);
    const here = clip.start < frame && frame < clipEnd(clip);
    return [
      { label: "Hier teilen", disabled: !within, run: () => void run({ cmd: "split", at: at / fps, clip: clip.id }) },
      { label: "Anfang bis zur Abspielposition kürzen", disabled: !here, run: () => void run({ cmd: "trim", clip: clip.id, start: frame / fps }) },
      { label: "Ende bis zur Abspielposition kürzen", disabled: !here, run: () => void run({ cmd: "trim", clip: clip.id, end: frame / fps }) },
      "line",
      { label: "Ausschneiden", keys: "Strg+X", run: () => (copy(), remove(false)) },
      { label: "Kopieren", keys: "Strg+C", run: copy },
      { label: "Duplizieren", keys: "Strg+D", run: duplicate },
      { label: "Löschen", keys: "Entf", danger: true, run: () => remove(false) },
      { label: "Löschen und Lücke schließen", keys: "Umschalt+Entf", danger: true, run: () => remove(true) },
      "line",
      {
        label: "Ton auf eigene Spur legen",
        disabled: !(track.kind === "video" && media?.hasAudio),
        run: () => void run({ cmd: "detach_audio", clip: clip.id }),
      },
      { label: "Standbild an der Abspielposition", disabled: !(here && media?.kind === "video"), run: () => void call("freeze_frame", { clip: clip.id, at: frame / fps, seconds: 2 }) },
      { label: "Rückwärts abspielen", disabled: !(media?.kind === "video" || media?.kind === "audio"), run: () => void call("reverse_clip", { clip: clip.id }) },
      { label: "Eigenschaften zeigen", run: () => setShowPanel(true) },
    ];
  };

  const laneItems = (track: Track, at: number): Item[] => [
    { label: "Einfügen", keys: "Strg+V", disabled: !clipboard.current.length, run: () => void paste(at / fps) },
    { label: "Lücke hier schließen", disabled: !track.clips.some((c) => c.start > at), run: () => void run({ cmd: "close_gap", track: track.id, at: at / fps }) },
    { label: "Anmerkung hier setzen …", run: () => void marker(at / fps) },
    "line",
    { label: "Videospur hinzufügen", run: () => void run({ cmd: "add_track", kind: "video" }) },
    { label: "Tonspur hinzufügen", run: () => void run({ cmd: "add_track", kind: "audio" }) },
  ];

  const trackItems = (track: Track): Item[] => {
    const index = project.tracks.indexOf(track);
    const sameKind = (i: number) => project.tracks[i]?.kind === track.kind;
    const voices = project.tracks.filter((t) => t.id !== track.id && t.clips.some((c) => project.media.find((m) => m.id === c.media)?.hasAudio));
    return [
      { label: "Nach oben", disabled: !sameKind(index - 1), run: () => void run({ cmd: "move_track", track: track.id, up: true }) },
      { label: "Nach unten", disabled: !sameKind(index + 1), run: () => void run({ cmd: "move_track", track: track.id, up: false }) },
      { label: "Umbenennen …", run: () => void ask(`Spur ${track.id} benennen`, { value: track.name, ok: "Speichern" }).then((name) => void (name !== null && run({ cmd: "set_track", track: track.id, name }))) },
      ...(voices.length && track.clips.length
        ? [
            "line" as const,
            { heading: "Diese Spur leiser, solange gesprochen wird" },
            ...voices.map((v) => ({ label: `auf ${v.name || v.id}`, run: () => void call("duck", { music: track.id, voice: v.id, level: 0.25 }) })),
          ]
        : []),
      "line",
      {
        label: "Spur löschen",
        danger: true,
        disabled: !project.tracks.some((t) => t.id !== track.id && t.kind === track.kind),
        run: () =>
          void (track.clips.length ? confirm(`Spur ${track.name || track.id} löschen?`, { text: `Darauf liegen ${track.clips.length} Clips. Rückgängig geht mit Strg+Z.`, ok: "Löschen", danger: true }) : Promise.resolve(true)).then(
            (yes) => void (yes && run({ cmd: "remove_track", track: track.id })),
          ),
      },
    ];
  };

  const togglePause = (index: number) =>
    setPauses((now) => now && { ...now, ranges: now.ranges.map((r, i) => (i === index ? { ...r, off: !r.off } : r)) });
  const toggleCurve = (prop: string) => setCurves((now) => (now.includes(prop) ? now.filter((p) => p !== prop) : [...now, prop]));

  const splitter = (e: React.PointerEvent, move: (dx: number, dy: number) => void) => {
    const origin = { x: e.clientX, y: e.clientY };
    drag(e, (m) => move(m.clientX - origin.x, m.clientY - origin.y));
  };

  const selection: [number, number] | null = chosen.length
    ? [Math.min(...chosen.map((c) => c.clip.start)) / fps, Math.max(...chosen.map((c) => clipEnd(c.clip))) / fps]
    : null;
  const panel = showPanel && primary;

  return (
    <div className={showClaude ? "app with-claude" : "app"} style={{ "--claude": `${claudeWidth}px` } as React.CSSProperties}>
      <header>
        <button type="button" className="bare logo" data-tip="Startseite: neue und letzte Projekte" aria-label="Startseite" onClick={() => setStart(true)}>
          <img src="/icon.svg" alt="" />
        </button>
        <nav>
          <Menu
            label="Datei"
            items={[
              { label: "Neues Projekt …", run: () => setStart(true) },
              { label: "Projekt öffnen …", run: () => void openProject() },
              { label: "Projekt umbenennen", run: () => setRenaming(project.name) },
              { label: "Projektordner zeigen", run: () => void call("reveal", { path: state.dir }) },
              "line",
              { label: "Medien importieren …", keys: "Strg+I", run: () => void importFiles() },
              { label: "Exportieren …", keys: "Strg+E", disabled: busy || length === 0, run: () => setDialog("export") },
              "line",
              { heading: "Beim Importieren" },
              { label: "Jedes Mal fragen", checked: !importMode, run: () => rememberMode(null) },
              ...IMPORT_MODES.map((m) => ({ label: m.label, checked: importMode === m.value, run: () => rememberMode(m.value) })),
              "line",
              { heading: "Format" },
              format(1920, 1080, "quer"),
              format(1080, 1920, "hochkant"),
              format(1080, 1080, "quadratisch"),
              format(1080, 1350, "4:5"),
              format(3840, 2160, "4K"),
              { heading: "Bilder pro Sekunde" },
              ...[24, 25, 30, 60].map((v) => ({ label: String(v), checked: project.fps === v, run: () => void run({ cmd: "set_project", fps: v }) })),
            ]}
          />
          <Menu
            label="Bearbeiten"
            items={[
              { label: "Rückgängig", keys: "Strg+Z", disabled: !state.canUndo, run: () => void call("undo") },
              { label: "Wiederholen", keys: "Strg+Y", disabled: !state.canRedo, run: () => void call("redo") },
              "line",
              { label: "Ausschneiden", keys: "Strg+X", disabled: !chosen.length, run: () => (copy(), remove(false)) },
              { label: "Kopieren", keys: "Strg+C", disabled: !chosen.length, run: copy },
              { label: "Einfügen", keys: "Strg+V", disabled: !clipboard.current.length, run: () => void paste(seconds) },
              { label: "Duplizieren", keys: "Strg+D", disabled: !chosen.length, run: duplicate },
              "line",
              { label: "An der Abspielposition teilen", keys: "S", disabled: length === 0, run: split },
              { label: "Löschen", keys: "Entf", disabled: !chosen.length, run: () => remove(false) },
              { label: "Löschen und Lücke schließen", keys: "Umschalt+Entf", disabled: !chosen.length, run: () => remove(true) },
              "line",
              { label: "Anmerkung setzen …", keys: "M", run: () => void marker() },
              { label: "Bereich aufheben", keys: "Umschalt+X", disabled: project.markIn === null && project.markOut === null, run: () => void run({ cmd: "set_range", clear: true }) },
              "line",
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
              { heading: primary ? "In den ausgewählten Clip" : "Erst einen Clip auswählen" },
              ...(["ruhig", "edit"] as const).flatMap((group): Item[] => [
                { heading: group === "ruhig" ? "Ruhig" : "Edit" },
                ...TRANSITIONS.filter((t) => t.group === group).map((t) => ({
                  label: t.name,
                  disabled: !primary,
                  checked: primary?.clip.transition?.id === t.id,
                  run: () => void run(...chosen.map(({ clip }) => ({ cmd: "set_transition", clip: clip.id, transition: t.id }))),
                })),
              ]),
              "line",
              { label: "Entfernen", disabled: !primary?.clip.transition, run: () => void run(...chosen.map(({ clip }) => ({ cmd: "set_transition", clip: clip.id, transition: null }))) },
            ]}
          />
          <Menu
            label="Ansicht"
            items={[
              { label: "Dunkles Design", checked: theme === "dark", run: () => setTheme(theme === "dark" ? "light" : "dark") },
              { label: "Medien, Untertitel, Pausen", checked: showLeft, run: () => setShowLeft(!showLeft) },
              { label: "Clip-Eigenschaften", checked: showPanel, run: () => setShowPanel(!showPanel) },
              { label: "Claude", checked: showClaude, run: () => setShowClaude(!showClaude) },
              "line",
              { label: "Ganze Timeline zeigen", keys: "Umschalt+Z", run: fit },
              { label: "Tastenkürzel …", run: () => setDialog("shortcuts") },
              "line",
              { label: "Claude schneidet ohne Nachfrage (startet neu)", checked: autoAllow, run: () => setAutoAllow(!autoAllow) },
            ]}
          />
        </nav>
        <div className="project-name">
          {renaming === null ? (
            <button type="button" className="bare" data-tip={`Doppelklick: umbenennen\n${state.dir}`} onDoubleClick={() => setRenaming(project.name)}>
              {project.name}
            </button>
          ) : (
            <input
              autoFocus
              value={renaming}
              aria-label="Projektname"
              maxLength={60}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setRenaming(e.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(null);
              }}
            />
          )}
        </div>
        {busy && (
          <span className="job" role="status">
            <progress max={1} value={exporting.state === "mixing" ? undefined : exporting.progress} />
            <span>{exporting.state === "mixing" ? "Wird fertig gemischt" : `Export ${Math.round(exporting.progress * 100)} %`}</span>
            {exporting.state === "rendering" && (
              <button type="button" className="bare" aria-label="Export abbrechen" data-tip="Export abbrechen" onClick={() => void call("export_cancel")}>
                <Close size={12} />
              </button>
            )}
          </span>
        )}
        <button type="button" className="primary" disabled={busy || length === 0} onClick={() => setDialog("export")}>
          Exportieren
        </button>
      </header>

      <div className="work" style={{ gridTemplateRows: `minmax(0, 1fr) auto ${timelineHeight}px` }}>
        <div className={`upper${showLeft ? " with-left" : ""}${panel ? " with-panel" : ""}`}>
          {showLeft && (
            <aside className="left">
              <div className="tabs" role="tablist">
                {(
                  [
                    ["media", "Medien"],
                    ["captions", "Untertitel"],
                    ["pauses", "Pausen"],
                  ] as const
                ).map(([id, label]) => (
                  <button type="button" role="tab" aria-selected={tab === id} key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {tab === "media" && (
                <MediaPanel
                  media={project.media.filter((m) => m.kind !== "graphic")}
                  missing={state.missing}
                  used={new Set(allClips.map((c) => c.clip.media))}
                  add={addMedia}
                  startDrag={startDrag}
                  importFiles={() => void importFiles()}
                />
              )}
              {tab === "captions" && <CaptionPanel project={project} frame={frame} job={job} seek={seek} />}
              {tab === "pauses" && <PausePanel project={project} pauses={pauses} setPauses={setPauses} togglePause={togglePause} seek={seek} />}
            </aside>
          )}
          <Preview
            project={shown}
            canvas={canvas}
            frame={frame}
            length={length}
            playing={playing}
            rate={rate}
            selected={primaryId ?? null}
            select={(id) => setSelected(id ? [id] : [])}
            setDraft={setDraft}
            seek={seek}
            togglePlay={togglePlay}
            jumpCut={jumpCut}
            setRange={setRange}
            loop={loop}
            setLoop={setLoop}
            quality={quality}
            setQuality={setQuality}
            overlays={overlays}
            setOverlays={setOverlays}
            empty={length === 0}
            note={note}
          />
          {panel && (
            <ClipPanel
              key={primary.clip.id}
              clip={primary.clip}
              track={primary.track}
              media={project.media.find((m) => m.id === primary.clip.media)}
              info={infos[primary.clip.media]}
              frame={frame}
              fps={fps}
              processed={state.processed}
              seek={seek}
              preview={setDraft}
              curves={curves}
              toggleCurve={toggleCurve}
            />
          )}
        </div>
        <div className="tools">
          <div className="segmented">
            <button type="button" className={blade ? "" : "active"} data-tip="Auswählen und verschieben (V)" aria-label="Auswahlwerkzeug" onClick={() => setBlade(false)}>
              <Pointer size={14} />
            </button>
            <button type="button" className={blade ? "active" : ""} data-tip="Klinge: Clip an der Klickstelle teilen (C)" aria-label="Klingenwerkzeug" onClick={() => setBlade(true)}>
              <Blade size={14} />
            </button>
          </div>
          <button type="button" disabled={length === 0} onClick={split} data-tip="An der Abspielposition teilen (S)">Teilen</button>
          <button type="button" className="icon" disabled={!chosen.length} onClick={() => remove(false)} data-tip="Löschen (Entf)" aria-label="Löschen">
            <Trash />
          </button>
          <button type="button" disabled={!chosen.length} onClick={() => remove(true)} data-tip="Löschen und Lücke schließen (Umschalt+Entf)">
            Lücke schließen
          </button>
          <button type="button" className="icon" onClick={() => void marker()} data-tip="Anmerkung für Claude (M)" aria-label="Anmerkung">
            <Flag />
          </button>
          <div className="spacer" />
          <span className="hint">
            {chosen.length > 1 ? `${chosen.length} Clips ausgewählt` : blade ? "Klick auf einen Clip teilt ihn" : ""}
          </span>
          <div className="resize-timeline" data-tip="Höhe der Timeline ziehen" onPointerDown={(e) => {
            const from = timelineHeight;
            splitter(e, (_, dy) => setTimelineHeight(Math.max(140, Math.min(innerHeight * 0.65, from - dy))));
          }} />
        </div>
        <Timeline
          project={project}
          frame={frame}
          playing={playing}
          selected={selected}
          select={setSelected}
          touched={touched}
          labels={infos}
          zoom={zoom}
          scroll={scroll}
          setView={setView}
          seek={seek}
          blade={blade}
          curves={curves}
          toggleCurve={toggleCurve}
          pauses={pauses}
          togglePause={togglePause}
          clipItems={clipItems}
          laneItems={laneItems}
          trackItems={trackItems}
          openPanel={() => setShowPanel(true)}
        />
      </div>

      <aside className="claude" hidden={!showClaude}>
        <div className="resize-claude" onPointerDown={(e) => {
          const from = claudeWidth;
          splitter(e, (dx) => setClaudeWidth(Math.max(300, Math.min(innerWidth * 0.55, from - dx))));
        }} />
        <Terminal key={state.file} autoAllow={autoAllow} />
      </aside>

      {message && (
        <div className="toast" role="alert">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage("")}>Schließen</button>
        </div>
      )}
      {(exporting?.state === "done" || exporting?.state === "error") && (
        <div className="toast" role="status">
          <span>{exporting.state === "done" ? `Gespeichert: ${exporting.path}` : `Export fehlgeschlagen: ${exporting.message}`}</span>
          {exporting.state === "done" && <button type="button" className="primary" onClick={() => void call("reveal", { path: exporting.path })}>Zeigen</button>}
          <button type="button" onClick={() => setExporting(null)}>Schließen</button>
        </div>
      )}
      {dialog === "export" && (
        <ExportDialog project={project} dir={state.dir} frame={frame} selection={selection} close={() => setDialog(null)} started={() => setDialog(null)} />
      )}
      {dialog === "shortcuts" && (
        <Dialog title="Tastenkürzel" close={() => setDialog(null)}>
          <dl className="shortcuts">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys}>
                <dt>{keys}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
          <div className="row end">
            <button type="button" className="primary" onClick={() => setDialog(null)}>Schließen</button>
          </div>
        </Dialog>
      )}
      {importing && (
        <ImportDialog
          count={importing.length}
          close={() => setImporting(null)}
          run={(mode, remember) => {
            if (remember) localStorage.setItem("importMode", mode);
            void call("import", { paths: importing, mode });
            setImporting(null);
          }}
        />
      )}
      {start && <StartPage current={state.dir} close={() => setStart(false)} />}
      {ghost && <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.name}</div>}
      <Popups />
    </div>
  );
}
