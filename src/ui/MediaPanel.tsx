/** The media of the project: drag or double click puts them on the timeline. */
import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { call } from "../core";
import type { Media } from "../types";
import { contextMenu } from "./Popups";

const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

interface Props {
  media: Media[];
  missing: string[];
  used: Set<string>;
  add: (media: Media) => void;
  startDrag: (media: Media, e: React.PointerEvent) => void;
  importFiles: () => void;
}

export const MEDIA_EXTENSIONS = ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "png", "jpg", "jpeg", "webp", "mp3", "wav", "m4a", "flac", "ogg", "aac"];

export function MediaPanel({ media, missing, used, add, startDrag, importFiles }: Props) {
  const relink = async (m: Media) => {
    const path = await open({ title: `${m.name} neu verknüpfen`, filters: [{ name: "Video, Bild, Ton", extensions: MEDIA_EXTENSIONS }] });
    if (path) await call("relink_media", { media: m.id, path });
  };
  const menu = (e: React.MouseEvent, m: Media) =>
    contextMenu(e, [
      { label: "Auf die Timeline", run: () => add(m) },
      { label: "Datei im Explorer zeigen", disabled: missing.includes(m.id), run: () => void call("reveal", { path: m.path }) },
      { label: "Andere Datei verknüpfen …", run: () => void relink(m) },
      "line",
      { label: "Aus dem Projekt entfernen", danger: true, disabled: used.has(m.id), run: () => void call("remove_media", { media: m.id }) },
    ]);

  return (
    <div className="media">
      <button type="button" className="primary" onClick={importFiles}>Medien importieren</button>
      {media.length === 0 && <p className="hint">Videos, Bilder und Musik hierher ziehen.</p>}
      <ul>
        {media.map((m) => {
          const gone = missing.includes(m.id);
          return (
            <li
              key={m.id}
              tabIndex={0}
              className={gone ? "gone" : undefined}
              data-tip={`${m.path}\nZiehen oder Doppelklick: auf die Timeline`}
              onPointerDown={(e) => startDrag(m, e)}
              onDoubleClick={() => (gone ? void relink(m) : add(m))}
              onKeyDown={(e) => e.key === "Enter" && add(m)}
              onContextMenu={(e) => menu(e, m)}
            >
              <div className={`thumb ${m.kind}`}>
                {m.kind === "video" && m.preview && (
                  <video src={`${convertFileSrc(m.preview)}#t=${Math.min(1, m.duration / 2)}`} preload="metadata" muted />
                )}
                {m.kind === "image" && m.preview && <img src={convertFileSrc(m.preview)} alt="" draggable={false} />}
                {m.kind === "audio" && <span aria-hidden>♪</span>}
              </div>
              <span className="name">{m.name}</span>
              <span className="info">
                {gone ? "Datei fehlt" : m.error ? "nicht lesbar" : !m.preview ? "wird vorbereitet …" : m.kind === "image" ? "Bild" : length(m.duration)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
