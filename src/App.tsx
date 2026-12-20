import { inBrowser, invoke, listen, noTerminal, onFileDrop, open } from "./platform";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, fail, onError, run, stateApplied } from "./core";
import { Compositor } from "./engine/compositor";
import { applyDraft, type Draft } from "./engine/draft";
import { graphicFor, type GraphicInfo } from "./engine/graphics";
import { effective, KINDS, PRESETS, type Design } from "./engine/design";
import { Player } from "./engine/player";
import { renderGraphic, renderStill, renderVideo } from "./engine/render";
import { TRANSITIONS, TRANSITION_GROUPS } from "./engine/transitions";
import { SOUND_KEY, setTransitions } from "./transitionSound";
import { beatFrames, sourceTime, timecode } from "./engine/timeline";
import { CLIP_COLORS } from "./labels";
import { actionsFor, comboOf, useKeymap } from "./shortcuts";
import { LibraryPanel } from "./ui/LibraryPanel";
import { clipEnd, projectLength, type Clip, type LibraryItem, type EditorState, type ExportPlan, type ExportStatus, type Job, type Media, type Project, type Track } from "./types";
import { CaptionPanel } from "./ui/CaptionPanel";
import { ClipPanel } from "./ui/ClipPanel";
import { drag } from "./ui/controls";
import { CurveEditor } from "./ui/CurveEditor";
import { DesignDialog, ownDesigns } from "./ui/DesignDialog";
import { ExportDialog } from "./ui/ExportDialog";
import { Close, Keyboard } from "./ui/Icons";
import { IMPORT_MODES, ImportDialog, type ImportMode } from "./ui/ImportDialog";
import { MEDIA_EXTENSIONS, MediaPanel } from "./ui/MediaPanel";
import { Menu, type Item } from "./ui/Menu";
import { PausePanel } from "./ui/PausePanel";
import { ask, confirm, Popups } from "./ui/Popups";
import { Preview, previewSize, type AreaPick, type Quality } from "./ui/Preview";
import { ShortcutsDialog } from "./ui/ShortcutsDialog";
import { StartPage } from "./ui/StartPage";
import { Terminal } from "./ui/Terminal";
import { SNAP_PX, Timeline, type Pauses, type TrackSize } from "./ui/Timeline";
import { Toolbar } from "./ui/Toolbar";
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

export function App() {
  const [state, setState] = useState<EditorState | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [zoom, setZoom] = useStored("zoom", 40);
  const [scroll, setScroll] = useState(0);
  const [theme, setTheme] = useStored<"light" | "dark" | "system">("theme", "system");
  const [showLeft, setShowLeft] = useStored("media", true);
  const [showPanel, setShowPanel] = useStored("clipPanel", true);
  const [claudeShown, setShowClaude] = useStored("claude", true);
  // In a browser Claude works in the chat next to it, so the terminal is not shown.
  const showClaude = claudeShown && !noTerminal;
  const [autoAllow, setAutoAllow] = useStored("autoAllow", false);
  const [claudeWidth, setClaudeWidth] = useStored("claudeWidth", 440);
  const [claudeWide, setClaudeWide] = useStored("claudeWide", false);
  const [claudeLast, setClaudeLast] = useState<string | null>(null);
  const [timelineHeight, setTimelineHeight] = useStored("timelineHeight", 280);
  const [leftWidth, setLeftWidth] = useStored("leftWidth", 232);
  const [panelWidth, setPanelWidth] = useStored("panelWidth", 304);
  const [curveHeight, setCurveHeight] = useStored("curveHeight", 240);
  const [snapOn, setSnapOn] = useStored("snap", true);
  /** How loud the music stays under speech. */
  const [duckLevel, setDuckLevel] = useStored("duckLevel", 0.25);
  const [trackSize, setTrackSize] = useStored<TrackSize>("trackSize", "m");
  const [quality, setQuality] = useStored<Quality>("previewQuality", "auto");
  const [overlays, setOverlays] = useStored<Record<string, boolean>>("overlays", {});
  const [tab, setTab] = useStored<"media" | "captions" | "pauses" | "library">("leftTab", "media");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<{ id: number; text: string } | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState<ExportStatus | null>(null);
  const [job, setJob] = useState<Job>({ state: "", what: "", progress: 0, message: "" });
  const [transitionSide, setTransitionSide] = useState<"in" | "out">("in");
  const [transitionSound, setTransitionSound] = useStored(SOUND_KEY, true);
  const [dialog, setDialog] = useState<"export" | "shortcuts" | "design" | null>(null);
  const [start, setStart] = useState(false);
  const [ended, setEnded] = useState(false);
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
  /** The clip whose effects were copied last. */
  const effectSource = useRef<string | null>(null);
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
    const query = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => (document.documentElement.dataset.theme = theme === "system" ? (query.matches ? "dark" : "light") : theme);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [theme]);

  /** Picking a clip of a group picks the whole group. */
  const selectIds = useCallback((ids: string[]) => {
    const clips = current.current?.project.tracks.flatMap((t) => t.clips) ?? [];
    const groups = new Set(ids.map((id) => clips.find((c) => c.id === id)?.group).filter((g): g is string => !!g));
    setSelected([...new Set([...ids, ...clips.filter((c) => c.group && groups.has(c.group)).map((c) => c.id)])]);
  }, []);
  const keymap = useKeymap();
  /** The first key of an action, for the menus. */
  const k = (id: string) => keymap.keys(id)[0];

  // Curves and selection belong to what is still there.
  const primaryId = primary?.clip.id;
  useEffect(() => setCurves([]), [primaryId]);

  const importPaths = useCallback((paths: string[]) => {
    if (!paths.length) return;
    const mode = localStorage.getItem("importMode") as ImportMode | null;
    if (mode) void call("import", { paths, mode });
    else setImporting(paths);
  }, []);

  // Notes go away by themselves; errors stay long enough to be read, and a failed export until it is closed.
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), Math.max(8000, message.length * 90));
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (exporting?.state !== "done") return;
    const timer = setTimeout(() => setExporting(null), 15000);
    return () => clearTimeout(timer);
  }, [exporting?.state, exporting?.path]);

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
      stateApplied();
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
      setClaudeLast(said.at(-1) ?? null);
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
      // A tab in the background is slowed down by the browser, and the export slows down with it.
      if (inBrowser) setMessage("Während des Exports diesen Tab sichtbar lassen.");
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
      onFileDrop((e) => {
        if (e.type === "drop" && !startOpen.current) importPaths(e.paths);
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

  const added = (said: string[] | undefined) => said?.join(" ").match(/\bc\d+\b/g) ?? [];

  const BUILT_IN = ["titel", "bauchbinde", "wort-fuer-wort", "stichpunkte", "diagramm", "zahl", "markierung", "kapitel", "form", ...KINDS.map((k) => k.id)];
  const SHAPES: [string, string][] = [["rechteck", "Rechteck"], ["kreis", "Kreis"], ["dreieck", "Dreieck"], ["raute", "Raute"], ["stern", "Stern"], ["pfeil", "Pfeil"], ["linie", "Linie"]];
  const graphicItems = (): Item[] => {
    const named = (m: Media) => infos[m.id]?.name ?? m.name;
    const own = graphics.filter((m) => !BUILT_IN.includes(m.name));
    const shape = graphics.find((m) => m.name === "form");
    return [
      { heading: "Vorlagen an der Abspielposition" },
      ...graphics.filter((m) => BUILT_IN.includes(m.name) && m.name !== "form").map((m) => ({ label: named(m), run: () => void addGraphic(m) })),
      ...(shape ? [{ heading: "Formen" } as Item, ...SHAPES.map(([form, label]): Item => ({ label, run: () => void addGraphic(shape, { form }) }))] : []),
      ...(own.length
        ? [
            { heading: "Eigene Grafiken dieses Projekts" } as Item,
            ...own.map((m): Item => ({ label: named(m), run: () => void addGraphic(m) })),
            { heading: "Eigene Grafik löschen" } as Item,
            ...own.map((m): Item => ({
              label: named(m),
              danger: true,
              run: () =>
                void confirm(`„${named(m)}“ löschen?`, { text: "Die Datei der Grafik wird aus dem Projektordner gelöscht. Das lässt sich nicht rückgängig machen.", ok: "Löschen", danger: true }).then((yes) => yes && call("delete_graphic", { name: m.name })),
            })),
          ]
        : []),
      "line" as const,
      { heading: "Neue Grafiken schreibt Claude." },
      "line" as const,
      { label: "Einstellungsebene (Look für alles darunter)", run: () => void addAdjustment() },
    ];
  };

  /** A layer whose effects cover everything below: over the marked stretch, or four seconds from the playhead. */
  const addAdjustment = async () => {
    const [from, to] = project?.markIn != null || project?.markOut != null ? [project.markIn ?? 0, project.markOut ?? projectLength(project)] : [frameRef.current, frameRef.current + 4 * fps];
    const ids = added(await run({ cmd: "add_clip", media: "adjust", at: from / fps, duration: Math.max(1, to - from) / fps }));
    if (!ids.length) return;
    setSelected(ids.slice(0, 1));
    setShowPanel(true);
  };

  const addGraphic = async (media: Media, params?: Record<string, string | number>) => {
    const ids = added(await run({ cmd: "add_clip", media: media.id, at: seconds, ...(params ? { params } : {}) }));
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
    void run(hit.length ? { cmd: "split", at, clips: hit.map(({ clip }) => clip.id) } : { cmd: "split", at });
  };
  /** Shortens to the playhead and closes the gap: the chosen clips there, or else the footage there (the lowest video track) with its linked sound. */
  const trimHere = (side: "start" | "end") => {
    const at = frameRef.current;
    const under = (c: Clip) => c.start < at && at < clipEnd(c);
    let hit = chosen.map(({ clip }) => clip).filter(under);
    if (!hit.length) {
      const free = (project?.tracks ?? []).filter((t) => !t.locked);
      // Titles and logos lie above the footage, so the search starts at V1.
      const lowest = (kind: Track["kind"]) => {
        const tracks = free.filter((t) => t.kind === kind);
        return (kind === "video" ? tracks.reverse() : tracks).flatMap((t) => t.clips).find(under);
      };
      const first = lowest("video") ?? lowest("audio");
      hit = first ? free.flatMap((t) => t.clips).filter((c) => under(c) && (c.id === first.id || (!!first.group && c.group === first.group))) : [];
    }
    if (hit.length) void run(...hit.map((c) => ({ cmd: "trim", clip: c.id, [side]: at / fps, ripple: true })));
  };
  /** Takes the marked stretch out of all unlocked tracks. */
  const cutMarked = (keepGap: boolean) => {
    if (!project) return;
    const { markIn, markOut } = project;
    if (markIn === null && markOut === null) return setMessage("Erst einen Bereich markieren: I setzt den Anfang, O das Ende.");
    const [from, to] = [markIn ?? 0, markOut ?? projectLength(project)];
    void run({ cmd: "cut_range", from: from / fps, to: to / fps, keep_gap: keepGap }, { cmd: "set_range", clear: true });
  };
  const remove = (ripple: boolean) => {
    if (!chosen.length) return;
    // From the back, so closing gaps does not move what is still to go.
    const list = [...chosen].sort((a, b) => b.clip.start - a.clip.start);
    void run(...list.map(({ clip }) => ({ cmd: "delete", clip: clip.id, ripple }))).then((done) => done && setSelected([]));
  };
  /** EBU R128 of the finished mix: the marked range or the whole film. */
  const measureLoudness = async () => {
    setMessage("Messe die Lautheit der Tonmischung …");
    const m = (await call("measure_loudness", {})) as
      | { from: number; to: number; integrated: number; range: number; peak: number; loudest: number; loudestAt: number; verdict: string; clipping: boolean }
      | undefined;
    if (!m) return;
    setMessage("");
    const n = (v: number) => String(v).replace(".", ",");
    await confirm(`Lautheit: ${n(m.integrated)} LUFS`, {
      ok: "OK",
      text:
        `${n(m.from)} s bis ${n(m.to)} s · ${m.verdict}. ` +
        `True Peak ${n(m.peak)} dBTP${m.clipping ? " (zu hoch, unter -1 bleiben)" : ""}, ` +
        `Lautheitsumfang ${n(m.range)} LU, lauteste 3 s ${n(m.loudest)} LUFS ab ${n(m.loudestAt)} s. ` +
        `Ziel: YouTube -14 bis -16 LUFS, Fernsehen -23. Anheben mit dem Effekt Lautheit.`,
    });
  };
  /** Lines a separately recorded sound up with the camera sound of the other chosen clip. */
  const syncTarget = (clip: Clip) =>
    allClips.find(({ clip: c }) => c.id !== clip.id && selected.includes(c.id) && project?.media.find((m) => m.id === c.media)?.kind === "video" && project?.media.find((m) => m.id === c.media)?.hasAudio)?.clip;
  const syncSound = async (clip: Clip, muteCamera: boolean) => {
    const to = syncTarget(clip);
    if (!to) return setMessage("Den Tonclip und den Videoclip mit Kameraton zusammen wählen (Strg+Klick).");
    setMessage("Vergleiche die Tonspuren …");
    const said = await call("sync_audio", { clip: clip.id, to: to.id, muteCamera });
    if (said !== undefined) setMessage(String(said));
  };
  const [picking, setPicking] = useState<AreaPick | null>(null);
  /** Follows a patch of a video clip; `at` is the frame where the mask or area is right. */
  const trackMotion = async (clip: Clip, at: number, args: Record<string, unknown>) => {
    setMessage("Verfolge die Bewegung …");
    const said = await call("track_motion", { clip: clip.id, at: at / fps, ...args });
    if (said !== undefined) setMessage(String(said));
  };
  /** Lets the human draw the area to follow right in the picture. */
  const pickArea = (clip: Clip, hint: string, then: (area: [number, number, number, number], at: number) => void) => {
    if (!(clip.start <= frame && frame < clipEnd(clip))) seek(clip.start);
    selectIds([clip.id]);
    setPicking({
      clip: clip.id,
      hint,
      done: (area, at) => {
        setPicking(null);
        then(area, at);
      },
      cancel: () => setPicking(null),
    });
  };
  const motionItems = (clip: Clip, media: Media | undefined): Item[] => {
    if (media?.kind !== "video") return [];
    const at = clip.start <= frame && frame < clipEnd(clip) ? frame : clip.start;
    const hasMask = clip.effects.some((e) => e.kind === "mask");
    const others = selected.filter((id) => id !== clip.id);
    return [
      "line",
      { heading: "Bewegung verfolgen" },
      { label: "Maske mitbewegen", disabled: !hasMask, run: () => void trackMotion(clip, at, {}) },
      { label: "Maske mitbewegen, auch die Größe", disabled: !hasMask, run: () => void trackMotion(clip, at, { scale: true }) },
      {
        label: "Neue Maske auf einen bewegten Bereich …",
        run: () => pickArea(clip, "Bereich aufziehen, den die Maske verfolgen soll", (area, f) => void trackMotion(clip, f, { area })),
      },
      {
        label: `Gewählte Clips anheften (${others.length}) …`,
        disabled: !others.length,
        run: () => {
          const follow = others;
          pickArea(clip, "Den Punkt aufziehen, an dem die Clips kleben sollen", (area, f) => void trackMotion(clip, f, { area, follow }));
        },
      },
      { label: "Wackeln beruhigen …", run: () => pickArea(clip, "Einen ruhigen Bereich mit Kanten aufziehen (Hintergrund)", (area, f) => void trackMotion(clip, f, { area, stabilize: 1 })) },
      { label: "Bild festhalten wie auf dem Stativ …", run: () => pickArea(clip, "Den Bereich aufziehen, der stillstehen soll", (area, f) => void trackMotion(clip, f, { area, stabilize: 0 })) },
    ];
  };
  const copyEffects = (clip: Clip | undefined = primary?.clip) => {
    if (!clip) return;
    if (!clip.effects.length) return setMessage("Dieser Clip hat keine Effekte.");
    effectSource.current = clip.id;
    setMessage(`${clip.effects.length} Effekt(e) kopiert. Clips wählen und mit Strg+Alt+V einfügen.`);
  };
  const pasteEffects = (replace = false, targets = selected) => {
    const from = effectSource.current;
    if (!from) return setMessage("Erst die Effekte eines Clips kopieren (Strg+Alt+C).");
    const to = targets.filter((id) => id !== from);
    if (!to.length) return setMessage("Erst die Clips wählen, die die Effekte bekommen sollen.");
    void run({ cmd: "copy_effects", from, to, replace });
  };
  /** Deletes and closes the gap on all tracks; linked clips of the same time go in one step. */
  const removeEverywhere = () => {
    if (!chosen.length) return;
    const list = [...chosen].sort((a, b) => b.clip.start - a.clip.start);
    const commands: ({ cmd: string } & Record<string, unknown>)[] = [];
    list.forEach(({ clip }, i) => {
      const last = list.findLastIndex(({ clip: c }) => c.start === clip.start && clipEnd(c) === clipEnd(clip));
      commands.push({ cmd: "delete", clip: clip.id, ...(i === last ? { ripple_all: true } : {}) });
    });
    void run(...commands).then((done) => done && setSelected([]));
  };
  /** Moves everything from a point on, on all tracks; asks how far. */
  const shiftEverything = async (from = frameRef.current) => {
    const answer = await ask(`Alles ab ${(from / fps).toFixed(2).replace(".", ",")} s verschieben`, {
      value: "1",
      ok: "Verschieben",
      text: "Sekunden, auf allen nicht gesperrten Spuren samt Anmerkungen und Untertiteln. Negativ rückt nach vorn, nur in freien Platz.",
    });
    if (answer === null) return;
    const by = Number(answer.replace(",", "."));
    if (!Number.isFinite(by) || by === 0) return setMessage("Bitte eine Zahl in Sekunden eingeben, zum Beispiel 1,5 oder -0,5.");
    void run({ cmd: "shift_all", at: from / fps, by });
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
  /** Asks for the name first, then makes the folder in Videos\VVPS with everything Claude needs. */
  const newProject = async () => {
    const name = await ask("Neues Projekt", { placeholder: "Name des Videos", ok: "Anlegen" });
    if (!name?.trim()) return;
    if ((await call("new_project", { name, brief: "", files: [], mode: "keep" })) !== undefined) setStart(false);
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
  const addMedia = (media: Media, atSeconds?: number, track?: string) => {
    // Sound that is not dropped on a place goes under the playhead, on a sound track that is free there.
    let target = track;
    let start = atSeconds;
    const now = current.current?.project;
    if (media.kind === "audio" && !track && now) {
      const [from, to] = [frame, frame + Math.max(1, Math.round(media.duration * now.fps))];
      target = now.tracks.find((t) => t.kind === "audio" && !t.locked && t.clips.every((c) => clipEnd(c) <= from || c.start >= to))?.id;
      start = frame / now.fps;
    }
    const add = { cmd: "add_clip", media: media.id, at: start };
    // Without a free track a new one is made first; it gets the next number.
    const commands =
      media.kind === "audio" && !track && now && !target
        ? [{ cmd: "add_track", kind: "audio" }, { ...add, track: `A${1 + Math.max(0, ...now.tracks.filter((t) => t.kind === "audio").map((t) => Number(t.id.slice(1)) || 0))}` }]
        : [{ ...add, track: target }];
    void run(...commands).then((said) => {
      const ids = added(said);
      if (ids.length) setSelected(ids.slice(0, 1));
    });
  };

  /** Where a dropped file starts, in seconds: with the magnet on, its start or end clings to what is near. */
  const dropTime = (media: Media, at: number, magnet: boolean) => {
    const now = current.current?.project;
    if (!magnet || !now) return at;
    const beats = now.tracks.flatMap((t) => t.clips.flatMap((c) => {
      const grid = now.beats?.[c.media];
      return grid ? beatFrames(c, grid, now.fps).map((b) => b.frame) : [];
    }));
    const points = [0, frame, ...beats, ...now.markers.map((m) => m.at), ...now.tracks.flatMap((t) => t.clips.flatMap((c) => [c.start, clipEnd(c)]))].map((f) => f / now.fps);
    let best = at;
    let distance = SNAP_PX / zoom;
    for (const point of points) {
      for (const start of media.duration > 0 ? [point, point - media.duration] : [point]) {
        if (start >= 0 && Math.abs(start - at) < distance) [best, distance] = [start, Math.abs(start - at)];
      }
    }
    return best;
  };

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
        addMedia(media, dropTime(media, Math.max(0, x / zoom), snapOn && !u.altKey), lane.dataset.track);
      },
    );
  };

  /** Sounds and music from the library: under the playhead, or where they are dropped. */
  const addLibrary = (item: LibraryItem, atSeconds?: number, track?: string) => {
    const now = current.current?.project;
    const music = item.kind === "musik";
    void call<string>("library_use", {
      id: item.id,
      at: atSeconds ?? frameRef.current / fps,
      // Only a sound track can take it; anywhere else the core picks a free one.
      track: track && now?.tracks.find((t) => t.id === track)?.kind === "audio" ? track : undefined,
      fadeIn: music ? 0.5 : undefined,
      fadeOut: music ? 1.5 : undefined,
    }).then((said) => {
      const ids = added(said ? [said] : []);
      if (ids.length) setSelected(ids.slice(0, 1));
    });
  };
  const startLibraryDrag = (item: LibraryItem, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const origin = { x: e.clientX, y: e.clientY };
    let moved = false;
    drag(
      e,
      (m) => {
        moved ||= Math.hypot(m.clientX - origin.x, m.clientY - origin.y) > 5;
        if (moved) setGhost({ name: item.title, x: m.clientX, y: m.clientY });
      },
      (u) => {
        setGhost(null);
        const lane = document.elementFromPoint(u.clientX, u.clientY)?.closest<HTMLElement>(".lane[data-track]");
        if (!moved || !lane) return;
        const x = u.clientX - lane.getBoundingClientRect().left;
        addLibrary(item, dropTime({ duration: item.duration } as Media, Math.max(0, x / zoom), snapOn && !u.altKey), lane.dataset.track);
      },
    );
  };

  const group = () => selected.length > 1 && void run({ cmd: "group", clips: selected });
  const ungroup = () => chosen.some((c) => c.clip.group) && void run({ cmd: "ungroup", clips: selected });
  const toggleCurves = () => setCurves((now) => (now.length || !primary ? [] : Object.keys(primary.clip.keys)));
  const stepTrackSize = (direction: 1 | -1) =>
    setTrackSize((now) => (["s", "m", "l"] as const)[Math.min(2, Math.max(0, (["s", "m", "l"] as const).indexOf(now) + direction))]!);
  const cycleTrackSize = () => setTrackSize((now) => (now === "s" ? "m" : now === "m" ? "l" : "s"));
  const toggleOverlay = (id: string) => setOverlays({ ...overlays, [id]: !overlays[id] });
  const fullscreen = () => {
    const box = document.querySelector(".preview .frame");
    if (box) void (document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen());
  };

  /** Everything the keys, the toolbar and the menus can do, by the ids of `shortcuts.ts`. */
  const designItem = (d: Design): Item => ({
    label: d.name,
    checked: effective(project?.design).id === d.id,
    run: () => void run({ cmd: "set_design", design: d.id === PRESETS[0]!.id ? null : d }),
  });

  const handlers: Record<string, () => void> = {
    play: togglePlay,
    pause: () => setPlaying(false),
    reverse: () => shuttle(-1),
    forward: () => shuttle(1),
    loop: () => setLoop(!loop),
    toStart: () => seek(0),
    toEnd: () => seek(Math.max(0, length - 1)),
    frameBack: () => seek(frameRef.current - 1),
    frameNext: () => seek(frameRef.current + 1),
    secondBack: () => seek(frameRef.current - fps),
    secondNext: () => seek(frameRef.current + fps),
    cutPrev: () => jumpCut(-1),
    cutNext: () => jumpCut(1),
    fullscreen,
    undo: () => void call("undo"),
    redo: () => void call("redo"),
    cut: () => {
      copy();
      remove(false);
    },
    copy,
    paste: () => void paste(frameRef.current / fps),
    duplicate,
    selectAll: () => setSelected(allClips.map((c) => c.clip.id)),
    deselect: () => {
      setBlade(false);
      setSelected([]);
    },
    split,
    delete: () => remove(false),
    rippleDelete: () => remove(true),
    rippleDeleteAll: removeEverywhere,
    copyEffects: () => copyEffects(),
    loudness: () => void measureLoudness(),
    pasteEffects: () => pasteEffects(),
    shiftAll: () => void shiftEverything(),
    addAdjustment: () => void addAdjustment(),
    trimStart: () => trimHere("start"),
    trimEnd: () => trimHere("end"),
    extractRange: () => cutMarked(false),
    liftRange: () => cutMarked(true),
    group,
    ungroup,
    detachAudio: () => primary && void run({ cmd: "detach_audio", clip: primary.clip.id }),
    freezeFrame: () => primary && void call("freeze_frame", { clip: primary.clip.id, at: frameRef.current / fps, seconds: 2 }),
    reverseClip: () => primary && void call("reverse_clip", { clip: primary.clip.id }),
    toolSelect: () => setBlade(false),
    toolBlade: () => setBlade(true),
    snap: () => setSnapOn(!snapOn),
    markIn: () => setRange("in"),
    markOut: () => setRange("out"),
    clearIn: () => void run({ cmd: "set_range", clear_in: true }),
    clearOut: () => void run({ cmd: "set_range", clear_out: true }),
    clearRange: () => void run({ cmd: "set_range", clear: true }),
    marker: () => void marker(),
    zoomIn: () => setView(zoom * 1.3, scroll),
    zoomOut: () => setView(zoom / 1.3, scroll),
    zoomFit: fit,
    trackSize: cycleTrackSize,
    addVideoTrack: () => void run({ cmd: "add_track", kind: "video" }),
    addAudioTrack: () => void run({ cmd: "add_track", kind: "audio" }),
    curves: toggleCurves,
    toggleLeft: () => setShowLeft(!showLeft),
    togglePanel: () => setShowPanel(!showPanel),
    toggleClaude: () => setShowClaude(!showClaude),
    overlayThirds: () => toggleOverlay("thirds"),
    overlaySafe: () => toggleOverlay("safe"),
    overlayCenter: () => toggleOverlay("center"),
    theme: () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
    import: () => void importFiles(),
    export: () => length > 0 && setDialog("export"),
    design: () => setDialog("design"),
    shortcuts: () => setDialog("shortcuts"),
    startPage: () => setStart(true),
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : document.body;
      if (dialog || start || importing || target.closest(".terminal, input:not([type=range]):not([type=checkbox]), textarea, .floating, .backdrop")) return;
      const combo = comboOf(e);
      const ids = combo ? actionsFor(combo).filter((id) => handlers[id]) : [];
      if (!ids.length) return;
      e.preventDefault();
      // A focused button would otherwise be pressed by the space bar.
      if (target.closest("button")) target.blur();
      ids.forEach((id) => handlers[id]!());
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

  /** The clip and, if it is part of the selection, everything selected. */
  const labelTargets = (clip: Clip) => (selected.includes(clip.id) ? selected : [clip.id]);
  const findBeats = async (media: string) => {
    setMessage("Höre den Takt heraus …");
    const found = await call("detect_beats", { media });
    if (found !== undefined) setMessage("");
  };
  const beatItems = (clip: Clip, media: Media | undefined): Item[] => {
    if (!media?.hasAudio) return [];
    const grid = project.beats?.[media.id];
    const set = (change: Record<string, unknown>) => void run({ cmd: "set_beats", media: media.id, ...change });
    const under = clip.start <= frame && frame < clipEnd(clip);
    return [
      "line",
      { heading: grid ? `Takt: ${String(grid.bpm).replace(".", ",")} BPM` : "Takt" },
      { label: grid ? "Takt neu erkennen" : "Takt erkennen", run: () => void findBeats(media.id) },
      ...(grid
        ? ([
            { label: "Ein Schlag liegt an der Abspielposition", disabled: !under, run: () => set({ first: sourceTime(clip, media, frame, project.fps) }) },
            { label: "Tempo halbieren", run: () => set({ bpm: grid.bpm / 2 }) },
            { label: "Tempo verdoppeln", run: () => set({ bpm: grid.bpm * 2 }) },
            { label: "Takt entfernen", run: () => set({ remove: true }) },
          ] satisfies Item[])
        : []),
    ];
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
      { label: "Ausschneiden", keys: k("cut"), run: () => (copy(), remove(false)) },
      { label: "Kopieren", keys: k("copy"), run: copy },
      { label: "Duplizieren", keys: k("duplicate"), run: duplicate },
      { label: "Effekte kopieren", keys: k("copyEffects"), disabled: !clip.effects.length, run: () => copyEffects(clip) },
      { label: "Effekte einfügen", keys: k("pasteEffects"), disabled: !effectSource.current, run: () => pasteEffects(false, labelTargets(clip)) },
      { label: "Effekte ersetzen", disabled: !effectSource.current, run: () => pasteEffects(true, labelTargets(clip)) },
      { label: "Gruppieren", keys: k("group"), disabled: selected.length < 2, run: group },
      { label: "Gruppe auflösen", keys: k("ungroup"), disabled: !clip.group, run: ungroup },
      { label: "Löschen", keys: k("delete"), danger: true, run: () => remove(false) },
      { label: "Löschen und Lücke schließen", keys: k("rippleDelete"), danger: true, run: () => remove(true) },
      { label: "Löschen und auf allen Spuren nachrücken", keys: k("rippleDeleteAll"), danger: true, run: removeEverywhere },
      { label: "Alles ab Clipanfang verschieben …", run: () => void shiftEverything(clip.start) },
      ...beatItems(clip, media),
      ...motionItems(clip, media),
      "line",
      { heading: "Farbe" },
      ...CLIP_COLORS.map((c): Item => ({ label: c.name, color: c.hex, checked: clip.color === c.hex, run: () => void run({ cmd: "set_label", clips: labelTargets(clip), color: c.hex }) })),
      { label: "Keine Farbe", disabled: !clip.color, run: () => void run({ cmd: "set_label", clips: labelTargets(clip), color: "" }) },
      {
        label: "Beschriften …",
        run: () =>
          void ask("Name des Clips", { value: clip.label ?? "", ok: "Speichern", placeholder: "leer lassen für den Dateinamen" }).then((label) => {
            if (label !== null) void run({ cmd: "set_label", clips: labelTargets(clip), label });
          }),
      },
      "line",
      ...(track.kind === "audio" || media?.kind === "audio"
        ? ([
            { label: "Ton zum Bild synchronisieren", disabled: !syncTarget(clip), run: () => void syncSound(clip, false) },
            { label: "Synchronisieren, Kameraton stumm", disabled: !syncTarget(clip), run: () => void syncSound(clip, true) },
          ] satisfies Item[])
        : []),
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
    { label: "Einfügen", keys: k("paste"), disabled: !clipboard.current.length, run: () => void paste(at / fps) },
    { label: "Lücke hier schließen", disabled: !track.clips.some((c) => c.start > at), run: () => void run({ cmd: "close_gap", track: track.id, at: at / fps }) },
    { label: "Anmerkung hier setzen …", run: () => void marker(at / fps) },
    { label: "Alles ab hier verschieben …", run: () => void shiftEverything(at) },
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
            ...voices.map((v) => ({ label: `auf ${v.name || v.id}`, run: () => void call("duck", { music: track.id, voice: [v.id], level: duckLevel }) })),
            ...(voices.length > 1 ? [{ label: "auf alle Sprachspuren", run: () => void call("duck", { music: track.id, voice: voices.map((v) => v.id), level: duckLevel }) }] : []),
            ...([[0.5, "Leicht leiser (50 %)"], [0.25, "Deutlich leiser (25 %)"], [0.1, "Fast still (10 %)"]] as const).map(([level, label]) => ({
              label,
              checked: duckLevel === level,
              run: () => setDuckLevel(level),
            })),
            {
              label: "Lautstärke-Keyframes entfernen",
              disabled: !track.clips.some((c) => c.keys.volume),
              run: () => void run(...track.clips.filter((c) => c.keys.volume).map((c) => ({ cmd: "set_keys", clip: c.id, prop: "volume", keys: [] }))),
            },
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
  const showCurves = !!primary && curves.length > 0;

  /** Ends VVPS from a page in the browser: the core runs on without a window until someone stops it. */
  const quit = async () => {
    const info = await invoke<{ headless?: boolean }>("ping").catch(() => ({ headless: true }));
    const yes = await confirm("VVPS beenden?", {
      text: info.headless
        ? "Alles ist gespeichert. Claude kann danach nicht mehr schneiden, bis VVPS neu startet."
        : "Alles ist gespeichert. Damit schließt sich auch das VVPS-Fenster.",
      ok: "Beenden",
      danger: true,
    });
    if (!yes) return;
    await invoke("quit").catch(() => {});
    setEnded(true);
  };

  if (ended)
    return (
      <p style={{ margin: "3rem auto", maxWidth: 520, font: "16px system-ui", lineHeight: 1.5 }}>
        VVPS ist beendet. Diesen Tab kannst du schließen. Zum Weitermachen in Claude einfach wieder <b>/vvps</b>.
      </p>
    );

  return (
    <div className={showClaude ? "app with-claude" : "app"} style={{ "--claude": claudeWide ? "50vw" : `${claudeWidth}px` } as React.CSSProperties}>
      <header>
        <button type="button" className="bare logo" data-tip="Startseite: neue und letzte Projekte" aria-label="Startseite" onClick={() => setStart(true)}>
          <img src="/icon.svg" alt="" />
        </button>
        <nav>
          <Menu
            label="Datei"
            items={[
              { label: "Neues Projekt …", run: () => void newProject() },
              { label: "Projekt öffnen …", run: () => void openProject() },
              { label: "Projekt umbenennen", run: () => setRenaming(project.name) },
              { label: "Projektordner zeigen", run: () => void call("reveal", { path: state.dir }) },
              { label: "Sicherungen zeigen", run: () => void call("reveal", { path: `${state.dir}/.vvps/backups` }) },
              "line",
              { label: "Medien importieren …", keys: k("import"), run: () => void importFiles() },
              { label: "Exportieren …", keys: k("export"), disabled: busy || length === 0, run: () => setDialog("export") },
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
              ...(inBrowser ? (["line", { label: "VVPS beenden …", run: () => void quit() }] as Item[]) : []),
            ]}
          />
          <Menu
            label="Bearbeiten"
            items={[
              { label: "Rückgängig", keys: k("undo"), disabled: !state.canUndo, run: () => void call("undo") },
              { label: "Wiederholen", keys: k("redo"), disabled: !state.canRedo, run: () => void call("redo") },
              "line",
              { label: "Ausschneiden", keys: k("cut"), disabled: !chosen.length, run: () => (copy(), remove(false)) },
              { label: "Kopieren", keys: k("copy"), disabled: !chosen.length, run: copy },
              { label: "Einfügen", keys: k("paste"), disabled: !clipboard.current.length, run: () => void paste(seconds) },
              { label: "Duplizieren", keys: k("duplicate"), disabled: !chosen.length, run: duplicate },
              "line",
              { label: "An der Abspielposition teilen", keys: k("split"), disabled: length === 0, run: split },
              { label: "Gruppieren", keys: k("group"), disabled: selected.length < 2, run: group },
              { label: "Gruppe auflösen", keys: k("ungroup"), disabled: !chosen.some((c) => c.clip.group), run: ungroup },
              { label: "Löschen", keys: k("delete"), disabled: !chosen.length, run: () => remove(false) },
              { label: "Löschen und Lücke schließen", keys: k("rippleDelete"), disabled: !chosen.length, run: () => remove(true) },
              { label: "Löschen und auf allen Spuren nachrücken", keys: k("rippleDeleteAll"), disabled: !chosen.length, run: removeEverywhere },
              { label: "Alles ab Abspielposition verschieben …", keys: k("shiftAll"), disabled: length === 0, run: () => void shiftEverything() },
              "line",
              { label: "Anfang bis hier kürzen und nachrücken", keys: k("trimStart"), run: () => trimHere("start") },
              { label: "Ende bis hier kürzen und nachrücken", keys: k("trimEnd"), run: () => trimHere("end") },
              { label: "Markierten Bereich herausschneiden", keys: k("extractRange"), disabled: project.markIn === null && project.markOut === null, run: () => cutMarked(false) },
              { label: "Markierten Bereich leeren (Lücke bleibt)", keys: k("liftRange"), disabled: project.markIn === null && project.markOut === null, run: () => cutMarked(true) },
              "line",
              { label: "Lautheit messen (LUFS)", keys: k("loudness"), disabled: length === 0, run: () => void measureLoudness() },
              { label: "Anmerkung setzen …", keys: k("marker"), run: () => void marker() },
              { label: "Bereich aufheben", keys: k("clearRange"), disabled: project.markIn === null && project.markOut === null, run: () => void run({ cmd: "set_range", clear: true }) },
              ...(state.history.undo.length
                ? [
                    "line" as const,
                    { heading: "Verlauf: zurück vor diesen Schritt" },
                    ...[...state.history.undo].reverse().slice(0, 12).map((label, i) => ({ label, run: () => void call("undo", { steps: i + 1 }) })),
                  ]
                : []),
              ...(state.history.redo.length
                ? [
                    "line" as const,
                    { heading: "Wieder vor" },
                    ...state.history.redo.slice(0, 6).map((label, i) => ({ label, run: () => void call("redo", { steps: i + 1 }) })),
                  ]
                : []),
              "line",
              { label: "Videospur hinzufügen", run: () => void run({ cmd: "add_track", kind: "video" }) },
              { label: "Tonspur hinzufügen", run: () => void run({ cmd: "add_track", kind: "audio" }) },
            ]}
          />
          <Menu
            label="Grafik"
            items={graphicItems()}
          />
          <Menu
            label="Übergänge"
            items={[
              { heading: primary ? "Für den ausgewählten Clip" : "Erst einen Clip auswählen" },
              { label: "Am Anfang (Eingang)", checked: transitionSide === "in", run: () => setTransitionSide("in") },
              { label: "Am Ende (Ausgang)", checked: transitionSide === "out", run: () => setTransitionSide("out") },
              { label: "Passenden Sound mitlegen", checked: transitionSound, run: () => setTransitionSound(!transitionSound) },
              ...TRANSITION_GROUPS.flatMap(({ id: group, name }): Item[] => [
                { heading: name },
                ...TRANSITIONS.filter((t) => t.group === group).map((t) => ({
                  label: t.name,
                  disabled: !primary,
                  checked: (transitionSide === "in" ? primary?.clip.transition : primary?.clip.transitionOut)?.id === t.id,
                  run: () => void setTransitions(project, chosen.map(({ clip }) => clip), transitionSide, t.id),
                })),
              ]),
              "line",
              { label: "Entfernen", disabled: !(transitionSide === "in" ? primary?.clip.transition : primary?.clip.transitionOut), run: () => void run(...chosen.map(({ clip }) => ({ cmd: "set_transition", clip: clip.id, side: transitionSide, transition: null }))) },
            ]}
          />
          <Menu
            label="Video Design"
            items={[
              { heading: "Für alle Grafiken und Titel" },
              ...PRESETS.map((d) => designItem(d)),
              ...(ownDesigns().length ? [{ heading: "Eigene" } as Item, ...ownDesigns().map((d) => designItem(d))] : []),
              "line",
              { label: "Design bearbeiten …", keys: k("design"), run: () => setDialog("design") },
            ]}
          />
          <Menu
            label="Ansicht"
            items={[
              { heading: "Aussehen der App" },
              { label: "Hell", checked: theme === "light", run: () => setTheme("light") },
              { label: "Dunkel", checked: theme === "dark", run: () => setTheme("dark") },
              { label: "Wie Windows", checked: theme === "system", run: () => setTheme("system") },
              "line",
              { label: "Medien, Untertitel, Pausen", checked: showLeft, run: () => setShowLeft(!showLeft) },
              { label: "Clip-Eigenschaften", checked: showPanel, run: () => setShowPanel(!showPanel) },
              ...(noTerminal ? [] : [{ label: "Claude", checked: showClaude, run: () => setShowClaude(!showClaude) }]),
              "line",
              { label: "Ganze Timeline zeigen", keys: k("zoomFit"), run: fit },
              { label: "Magnet (Einrasten)", keys: k("snap"), checked: snapOn, run: () => setSnapOn(!snapOn) },
              { heading: "Spurhöhe" },
              ...([["s", "Klein"], ["m", "Mittel"], ["l", "Groß"]] as const).map(([size, label]) => ({ label, checked: trackSize === size, run: () => setTrackSize(size) })),
              "line",
              { label: "Tastenkürzel …", keys: k("shortcuts"), run: () => setDialog("shortcuts") },
              ...(noTerminal ? [] : (["line", { label: "Claude schneidet ohne Nachfrage (startet neu)", checked: autoAllow, run: () => setAutoAllow(!autoAllow) }] as const)),
            ]}
          />
        </nav>
        <div className="project-name">
          {renaming === null ? (
            <button type="button" className="bare" data-tip={`Klicken: umbenennen\n${state.dir}`} onClick={() => setRenaming(project.name)}>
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
            <progress max={1} value={exporting.state === "mixing" && exporting.progress === 0 ? undefined : exporting.progress} />
            <span>{exporting.state === "mixing" ? `Ton und Bild werden zusammengesetzt${exporting.progress > 0 ? ` ${Math.round(exporting.progress * 100)} %` : ""}` : `Export ${Math.round(exporting.progress * 100)} %`}</span>
            {exporting.state === "rendering" && (
              <button type="button" className="bare" aria-label="Export abbrechen" data-tip="Export abbrechen" onClick={() => void call("export_cancel")}>
                <Close size={12} />
              </button>
            )}
          </span>
        )}
        <button type="button" className="icon" aria-label="Tastenkürzel" data-tip={`Tastenkürzel ansehen und ändern${k("shortcuts") ? ` (${k("shortcuts")})` : ""}`} onClick={() => setDialog("shortcuts")}>
          <Keyboard size={18} />
        </button>
        <button type="button" className="primary" disabled={busy || length === 0} onClick={() => setDialog("export")}>
          Exportieren
        </button>
      </header>

      <div className="work" style={{ gridTemplateRows: `minmax(300px, 1fr) minmax(0, ${timelineHeight}px)` }}>
        <div
          className="upper"
          style={{ gridTemplateColumns: [showLeft && `${leftWidth}px`, "minmax(0, 1fr)", panel && `${panelWidth}px`].filter(Boolean).join(" ") }}
        >
          {showLeft && (
            <aside className="left">
              <div className="tabs" role="tablist">
                {(
                  [
                    ["media", "Medien"],
                    ["captions", "Untertitel"],
                    ["pauses", "Pausen"],
                    ["library", "Sounds"],
                  ] as const
                ).map(([id, label]) => (
                  <button type="button" role="tab" aria-selected={tab === id} key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {tab === "media" && (
                <MediaPanel
                  media={project.media.filter((m) => m.kind !== "graphic" && m.kind !== "adjustment")}
                  missing={state.missing}
                  used={new Set(allClips.map((c) => c.clip.media))}
                  add={addMedia}
                  startDrag={startDrag}
                  importFiles={() => void importFiles()}
                />
              )}
              {tab === "library" && <LibraryPanel job={job} add={addLibrary} startDrag={startLibraryDrag} />}
              {tab === "captions" && <CaptionPanel project={project} frame={frame} job={job} seek={seek} />}
              {tab === "pauses" && <PausePanel project={project} pauses={pauses} setPauses={setPauses} togglePause={togglePause} seek={seek} />}
            </aside>
          )}
          <div className="center">
            <Preview
              project={shown}
              canvas={canvas}
              frame={frame}
              length={length}
              playing={playing}
              rate={rate}
              selected={primaryId ?? null}
              select={(id) => selectIds(id ? [id] : [])}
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
              levels={() => player.current?.levels() ?? [0, 0]}
              picking={picking}
            />
            {showCurves && primary && (
              <>
                <div className="hsplit" data-tip="Höhe der Kurven ziehen" onPointerDown={(e) => {
                  const from = curveHeight;
                  splitter(e, (_, dy) => setCurveHeight(Math.max(130, Math.min(innerHeight * 0.6, from - dy))));
                }} />
                <div style={{ height: curveHeight }} className="curves-box">
                  <CurveEditor clip={primary.clip} fps={fps} frame={frame} curves={curves} toggleCurve={toggleCurve} seek={seek} close={() => setCurves([])} />
                </div>
              </>
            )}
          </div>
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
          {showLeft && (
            <div className="vsplit" style={{ left: leftWidth }} data-tip="Breite ziehen" onPointerDown={(e) => {
              const from = leftWidth;
              splitter(e, (dx) => setLeftWidth(Math.max(170, Math.min(innerWidth * 0.4, from + dx))));
            }} />
          )}
          {panel && (
            <div className="vsplit" style={{ right: panelWidth }} data-tip="Breite ziehen" onPointerDown={(e) => {
              const from = panelWidth;
              splitter(e, (dx) => setPanelWidth(Math.max(250, Math.min(innerWidth * 0.5, from - dx))));
            }} />
          )}
        </div>
        <div className="lower">
          <div className="resize-timeline" data-tip="Höhe der Timeline ziehen" onPointerDown={(e) => {
            const from = timelineHeight;
            splitter(e, (_, dy) => setTimelineHeight(Math.max(160, Math.min(innerHeight * 0.7, from - dy))));
          }} />
          <Toolbar
            blade={blade}
            snapOn={snapOn}
            hasSelection={chosen.length > 0}
            canGroup={selected.length > 1}
            canUngroup={chosen.some((c) => c.clip.group)}
            hasRange={project.markIn !== null || project.markOut !== null}
            hasProject={length > 0}
            curvesOpen={showCurves}
            trackSize={trackSize === "s" ? "klein" : trackSize === "m" ? "mittel" : "groß"}
            act={(id) => handlers[id]?.()}
          />
          <Timeline
            project={project}
            frame={frame}
            playing={playing}
            selected={selected}
            select={selectIds}
            selectOnly={(id) => setSelected([id])}
            touched={touched}
            labels={infos}
            zoom={zoom}
            scroll={scroll}
            setView={setView}
            seek={seek}
            blade={blade}
            snapOn={snapOn}
            trackSize={trackSize}
            stepTrackSize={stepTrackSize}
            pauses={pauses}
            togglePause={togglePause}
            clipItems={clipItems}
            laneItems={laneItems}
            trackItems={trackItems}
            openPanel={() => setShowPanel(true)}
          />
        </div>
      </div>

      <aside className="claude" hidden={!showClaude}>
        <div className="resize-claude" onPointerDown={(e) => {
          const from = claudeWide ? innerWidth * 0.5 : claudeWidth;
          splitter(e, (dx) => {
            setClaudeWide(false);
            setClaudeWidth(Math.max(300, Math.min(innerWidth * 0.62, from - dx)));
          });
        }} />
        {!noTerminal && <Terminal
          key={state.file}
          autoAllow={autoAllow}
          last={claudeLast}
          wide={claudeWide}
          setWide={setClaudeWide}
          selection={() => {
            // Claude's tools count in seconds.
            const at = (frames: number) => (frames / fps).toFixed(2).replace(".", ",");
            const said = chosen.map(({ clip, track }) => {
              const name = clip.label || project.media.find((m) => m.id === clip.media)?.name || clip.media;
              return `Clip ${clip.id} „${name}“ (${track.id}, ${at(clip.start)}–${at(clipEnd(clip))} s)`;
            });
            if (project.markIn !== null || project.markOut !== null)
              said.push(`den markierten Bereich ${at(project.markIn ?? 0)}–${at(project.markOut ?? length)} s`);
            if (!said.length) setMessage("Nichts ausgewählt: erst Clips anklicken oder mit I und O einen Bereich markieren.");
            return said.length ? `Bezogen auf ${said.join(", ")}:` : "";
          }}
          still={async () => ({ image: await renderStill(current.current!.project, frameRef.current / fps, 1280), at: timecode(frameRef.current, fps) })}
        />}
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
      {dialog === "shortcuts" && <ShortcutsDialog close={() => setDialog(null)} />}
      {dialog === "design" && <DesignDialog project={project} close={() => setDialog(null)} />}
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
