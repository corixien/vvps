/** Scroll bar below the tracks; dragging its ends changes how much is seen. */
import { useRef } from "react";
import { drag } from "./controls";

export const MAX_ZOOM = 2400;
export const MIN_ZOOM = 0.3;

interface Props {
  /** Pixels per second and the second at the left edge. */
  zoom: number;
  scroll: number;
  /** Width of the visible tracks in pixels. */
  width: number;
  /** Seconds of the whole timeline. */
  length: number;
  setView: (zoom: number, scroll: number) => void;
}

export function ZoomBar({ zoom, scroll, width, length, setView }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const view = width / zoom;
  const total = Math.max(length * 1.1 + 2, scroll + view);
  const percent = (s: number) => `${(s / total) * 100}%`;

  const grab = (e: React.PointerEvent, part: "move" | "start" | "end") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const from = e.clientX;
    const perPixel = total / bar.current!.clientWidth;
    const end = scroll + view;
    const shortest = width / MAX_ZOOM;
    drag(e, (m) => {
      const delta = (m.clientX - from) * perPixel;
      if (part === "move") return setView(zoom, Math.max(0, Math.min(total - view, scroll + delta)));
      if (part === "start") {
        const start = Math.max(0, Math.min(end - shortest, scroll + delta));
        return setView(width / (end - start), start);
      }
      const last = Math.max(scroll + shortest, end + delta);
      setView(width / (last - scroll), scroll);
    });
  };

  return (
    <div
      className="zoombar"
      ref={bar}
      onPointerDown={(e) => {
        // A click beside the thumb jumps there.
        const box = e.currentTarget.getBoundingClientRect();
        setView(zoom, Math.max(0, ((e.clientX - box.left) / box.width) * total - view / 2));
      }}
    >
      <div
        className="zoom-thumb"
        style={{ left: percent(scroll), width: percent(view) }}
        onPointerDown={(e) => grab(e, "move")}
        onDoubleClick={() => setView(width / Math.max(1, length * 1.05), 0)}
        data-tip="Ziehen: scrollen · Enden ziehen: Zoom · Doppelklick: alles zeigen"
      >
        <span className="handle start" onPointerDown={(e) => grab(e, "start")} />
        <span className="handle end" onPointerDown={(e) => grab(e, "end")} />
      </div>
    </div>
  );
}
