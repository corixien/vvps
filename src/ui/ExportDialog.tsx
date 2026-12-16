/** What to export, how and which part. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { call, fail } from "../core";
import { renderStill } from "../engine/render";
import { timecode } from "../engine/timeline";
import { projectLength, type ExportOptions, type Project } from "../types";
import { Segmented, Select, Toggle } from "./controls";
import { Dialog } from "./Popups";

type Preset = { id: string; label: string; set: Partial<ExportOptions> };

const PRESETS: Preset[] = [
  { id: "project", label: "Wie im Projekt", set: { format: "mp4", width: 0, height: 0, fps: 0, quality: "good" } },
  { id: "yt1080", label: "YouTube 1080p", set: { format: "mp4", width: 1920, height: 1080, quality: "good" } },
  { id: "yt4k", label: "YouTube 4K", set: { format: "mp4", width: 3840, height: 2160, quality: "best" } },
  { id: "shorts", label: "Shorts / Reels / TikTok", set: { format: "mp4", width: 1080, height: 1920, quality: "good" } },
  { id: "square", label: "Instagram quadratisch", set: { format: "mp4", width: 1080, height: 1080, quality: "good" } },
  { id: "small", label: "Klein zum Verschicken", set: { format: "mp4", width: 1280, height: 720, quality: "small" } },
  { id: "audio", label: "Nur der Ton", set: { format: "mp3" } },
  { id: "gif", label: "GIF", set: { format: "gif", width: 640, height: 360, fps: 15 } },
];

const FORMATS: { value: ExportOptions["format"]; label: string; hint: string }[] = [
  { value: "mp4", label: "MP4 (H.264)", hint: "läuft überall" },
  { value: "hevc", label: "MP4 (H.265)", hint: "halb so groß" },
  { value: "webm", label: "WebM (VP9)", hint: "fürs Web" },
  { value: "prores", label: "ProRes (MOV)", hint: "Weiterverarbeiten" },
  { value: "gif", label: "GIF", hint: "ohne Ton" },
  { value: "mp3", label: "MP3", hint: "nur Ton" },
  { value: "wav", label: "WAV", hint: "nur Ton, verlustfrei" },
];

const PER_PIXEL = { small: 0.06, good: 0.12, best: 0.22 };

/** Rough size in MB; ProRes and GIF depend heavily on the picture. */
function estimate(o: ExportOptions, width: number, height: number, fps: number, seconds: number): number {
  const sound = o.mute ? 0 : o.format === "wav" || o.format === "prores" ? 1_536_000 : (o.audioBitrate || 192) * 1000;
  const picture = {
    mp4: PER_PIXEL[o.quality],
    hevc: PER_PIXEL[o.quality] * 0.55,
    webm: PER_PIXEL[o.quality] * 0.6,
    prores: 3.6,
    gif: 1.6,
    mp3: 0,
    wav: 0,
  }[o.format];
  return ((picture * width * height * fps + (o.format === "gif" ? 0 : sound)) * seconds) / 8 / 1e6;
}

interface Props {
  project: Project;
  dir: string;
  frame: number;
  /** Time span of the selected clips in seconds. */
  selection: [number, number] | null;
  close: () => void;
  started: () => void;
}

export function ExportDialog({ project, dir, frame, selection, close, started }: Props) {
  const fps = project.fps;
  const length = projectLength(project) / fps;
  const range: [number, number] | null =
    project.markIn !== null || project.markOut !== null ? [(project.markIn ?? 0) / fps, project.markOut === null ? length : project.markOut / fps] : null;
  const [preset, setPreset] = useState("project");
  const [part, setPart] = useState<"all" | "range" | "selection">(range ? "range" : "all");
  const [o, setOptions] = useState<ExportOptions>({
    name: project.name,
    folder: null,
    format: "mp4",
    width: 0,
    height: 0,
    fps: 0,
    quality: "good",
    framing: "crop",
    from: null,
    to: null,
    mute: false,
    audioBitrate: 192,
    burnCaptions: project.captions.length > 0 && project.captionStyle.visible,
    srt: false,
  });
  const set = (change: Partial<ExportOptions>) => setOptions((now) => ({ ...now, ...change }));

  const [still, setStill] = useState("");
  useEffect(() => {
    let url = "";
    let gone = false;
    void renderStill(project, Math.min(frame / fps, Math.max(0, length - 1 / fps)), 480).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setStill(url);
    }, fail);
    return () => {
      gone = true;
      URL.revokeObjectURL(url);
    };
  }, []);

  const width = o.width || project.width;
  const height = o.height || project.height;
  const rate = o.fps || fps;
  const audioOnly = o.format === "mp3" || o.format === "wav";
  const reshaped = Math.abs(width / height - project.width / project.height) > 0.01;
  const span = part === "range" && range ? range : part === "selection" && selection ? selection : ([0, length] as const);
  const seconds = Math.max(0, span[1] - span[0]);
  const size = estimate(o, width, height, rate, seconds);
  const resolution = `${o.width}x${o.height}`;
  const sizes = [
    { value: "0x0", label: `Wie im Projekt (${project.width} × ${project.height})` },
    ...["3840x2160", "2560x1440", "1920x1080", "1280x720", "854x480", "640x360", "2160x3840", "1080x1920", "720x1280", "540x960", "360x640", "1080x1080", "1080x1350"].map((v) => ({
      value: v,
      label: v.replace("x", " × "),
    })),
  ];

  const choosePreset = (id: string) => {
    setPreset(id);
    set({ width: 0, height: 0, fps: 0, ...PRESETS.find((p) => p.id === id)!.set });
  };
  const chooseFolder = async () => {
    const folder = await open({ directory: true, title: "Zielordner", defaultPath: o.folder ?? `${dir}\\exports` });
    if (folder) set({ folder });
  };
  const start = async () => {
    const whole = part === "all";
    const path = await call<string>("export", { options: { ...o, from: whole ? null : span[0], to: whole ? null : span[1] } });
    if (path !== undefined) started();
  };

  return (
    <Dialog title="Exportieren" close={close} wide>
      <div className="presets">
        {PRESETS.map((p) => (
          <button type="button" key={p.id} className={p.id === preset ? "chip active" : "chip"} onClick={() => choosePreset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="export-grid">
        <div className="export-fields">
          <label className="prop wide">
            <span className="prop-label">Dateiname</span>
            <input value={o.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <div className="prop wide">
            <span className="prop-label">Ordner</span>
            <button type="button" className="file" data-tip={o.folder ?? `${dir}\\exports`} onClick={() => void chooseFolder()}>
              {o.folder ?? "Projektordner › exports"}
            </button>
          </div>
          <div className="prop wide">
            <span className="prop-label">Format</span>
            <Select value={o.format} options={FORMATS} onChange={(format) => set({ format })} />
          </div>
          {!audioOnly && (
            <>
              <div className="prop wide">
                <span className="prop-label">Auflösung</span>
                <Select
                  value={resolution}
                  options={sizes}
                  onChange={(v) => {
                    const [w, h] = v.split("x").map(Number);
                    set({ width: w, height: h });
                  }}
                />
              </div>
              <div className="prop wide">
                <span className="prop-label">Bilder pro Sek.</span>
                <Select value={o.fps} options={[{ value: 0, label: `Wie im Projekt (${fps})` }, ...[15, 24, 25, 30, 50, 60].map((v) => ({ value: v, label: String(v) }))]} onChange={(v) => set({ fps: v })} />
              </div>
              {o.format !== "prores" && o.format !== "gif" && (
                <div className="prop wide">
                  <span className="prop-label">Qualität</span>
                  <Segmented value={o.quality} options={[{ value: "small", label: "Klein" }, { value: "good", label: "Gut" }, { value: "best", label: "Beste" }]} onChange={(quality) => set({ quality })} />
                </div>
              )}
            </>
          )}
          <div className="prop wide">
            <span className="prop-label">Ausschnitt</span>
            <Select
              value={part}
              options={[
                { value: "all" as const, label: "Ganzes Video" },
                ...(range ? [{ value: "range" as const, label: "Markierter Bereich (I / O)" }] : []),
                ...(selection ? [{ value: "selection" as const, label: "Ausgewählte Clips" }] : []),
              ]}
              onChange={setPart}
            />
          </div>
          {o.format !== "gif" && !audioOnly && <Toggle on={!o.mute} onChange={(on) => set({ mute: !on })} label="Mit Ton" />}
          {project.captions.length > 0 && (
            <>
              {!audioOnly && <Toggle on={o.burnCaptions} onChange={(burnCaptions) => set({ burnCaptions })} label="Untertitel ins Bild" />}
              <Toggle on={o.srt} onChange={(srt) => set({ srt })} label="Zusätzlich als .srt-Datei" />
            </>
          )}
        </div>
        {!audioOnly && (
          <div className="export-preview">
            <div className="shape" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(300 * width) / height}px)` }}>
              {still && o.framing === "blur" && reshaped && <img className="behind" src={still} alt="" />}
              {still && <img className={o.framing === "crop" ? "cover" : "contain"} src={still} alt="Vorschau des Exports" />}
            </div>
            {reshaped && (
              <>
                <p className="hint">Anderes Seitenverhältnis als das Projekt:</p>
                <Segmented
                  value={o.framing}
                  options={[
                    { value: "crop", label: "Zuschneiden" },
                    { value: "bars", label: "Balken" },
                    { value: "blur", label: "Unscharf" },
                  ]}
                  onChange={(framing) => set({ framing })}
                />
              </>
            )}
          </div>
        )}
      </div>
      <div className="row between">
        <p className="hint">
          {timecode(Math.round(seconds * fps), fps).slice(0, 8)} · ungefähr {size < 1 ? "unter 1" : Math.round(size).toLocaleString("de-DE")} MB
        </p>
        <div className="row">
          <button type="button" onClick={close}>Abbrechen</button>
          <button type="button" className="primary" disabled={seconds <= 0 || !o.name.trim()} onClick={() => void start()}>
            Exportieren
          </button>
        </div>
      </div>
    </Dialog>
  );
}
