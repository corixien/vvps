import { convertFileSrc } from "@tauri-apps/api/core";
import type { Media } from "../types";

const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

interface Props {
  media: Media[];
  add: (media: Media) => void;
  startDrag: (media: Media, e: React.PointerEvent) => void;
  importFiles: () => void;
}

export function MediaPanel({ media, add, startDrag, importFiles }: Props) {
  return (
    <section className="media" aria-label="Medien">
      <button className="primary" onClick={importFiles}>Medien importieren</button>
      {media.length === 0 && <p className="hint">Videos, Bilder und Musik hierher ziehen.</p>}
      <ul>
        {media.map((m) => (
          <li
            key={m.id}
            tabIndex={0}
            title={`${m.path}\nZiehen oder Doppelklick: auf die Timeline`}
            onPointerDown={(e) => startDrag(m, e)}
            onDoubleClick={() => add(m)}
            onKeyDown={(e) => e.key === "Enter" && add(m)}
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
              {m.error ? "nicht lesbar" : !m.preview ? "wird vorbereitet …" : m.kind === "image" ? "Bild" : length(m.duration)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
