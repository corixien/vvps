import { useEffect, useRef, useState } from "react";
import { run } from "../core";
import { timecode } from "../engine/timeline";
import { byId } from "../engine/transitions";
import { clipEnd, projectLength, type Clip, type Project, type Track } from "../types";

interface Props {
  project: Project;
  frame: number;
  selected: string | null;
  /** Clips Claude just touched. */
  touched: Set<string>;
  /** Readable names of graphics, by media id. */
  labels: Record<string, { name: string }>;
  zoom: number;
  setZoom: (zoom: number) => void;
  seek: (frame: number) => void;
  select: (id: string | null) => void;
}

interface Drag {
  id: string;
  mode: "move" | "start" | "end";
  originX: number;
  start: number;
  duration: number;
  track: string;
  moved: boolean;
}

const SNAP_PX = 8;

export function Timeline({ project, frame, selected, touched, labels, zoom, setZoom, seek, select }: Props) {
  const fps = project.fps;
  const px = (f: number) => (f / fps) * zoom;
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const names = new Map(project.media.map((m) => [m.id, m]));
  const width = Math.max(px(projectLength(project)) + 400, 800);

  /** Frame under the pointer. */
  const frameAt = (clientX: number) => {
    const box = scroller.current!.querySelector(".ruler")!.getBoundingClientRect();
    return Math.max(0, Math.round(((clientX - box.left) / zoom) * fps));
  };

  /** Nearest edge or playhead within a few pixels. */
  const snap = (value: number, except: string) => {
    const points = [0, frame, ...project.tracks.flatMap((t) => t.clips.filter((c) => c.id !== except).flatMap((c) => [c.start, clipEnd(c)]))];
    const near = points.find((p) => Math.abs(px(p - value)) <= SNAP_PX);
    return near ?? value;
  };

  const scrub = (e: React.PointerEvent) => {
    seek(frameAt(e.clientX));
    const move = (m: PointerEvent) => seek(frameAt(m.clientX));
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  const beginDrag = (e: React.PointerEvent, clip: Clip, track: Track, mode: Drag["mode"]) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    select(clip.id);
    let next: Drag = { id: clip.id, mode, originX: e.clientX, start: clip.start, duration: clip.duration, track: track.id, moved: false };
    const move = (m: PointerEvent) => {
      const delta = Math.round(((m.clientX - e.clientX) / zoom) * fps);
      const moved = next.moved || Math.abs(m.clientX - e.clientX) > 3;
      if (!moved) return;
      if (mode === "move") {
        let start = Math.max(0, clip.start + delta);
        const atStart = snap(start, clip.id);
        start = atStart !== start ? atStart : snap(start + clip.duration, clip.id) - clip.duration;
        const lane = document.elementsFromPoint(m.clientX, m.clientY).find((el) => el instanceof HTMLElement && el.dataset.kind === track.kind);
        next = { ...next, moved, start: Math.max(0, start), track: (lane as HTMLElement | undefined)?.dataset.track ?? next.track };
      } else if (mode === "start") {
        const start = Math.min(clipEnd(clip) - 1, Math.max(0, snap(clip.start + delta, clip.id)));
        next = { ...next, moved, start, duration: clipEnd(clip) - start };
      } else {
        const end = Math.max(clip.start + 1, snap(clipEnd(clip) + delta, clip.id));
        next = { ...next, moved, duration: end - clip.start };
      }
      setDrag(next);
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      if (next.moved) {
        const command =
          mode === "move"
            ? { cmd: "move", clip: clip.id, at: next.start / fps, track: next.track }
            : mode === "start"
              ? { cmd: "trim", clip: clip.id, start: next.start / fps }
              : { cmd: "trim", clip: clip.id, end: (clip.start + next.duration) / fps };
        void run(command).finally(() => setDrag(null));
      } else {
        setDrag(null);
      }
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  // Ctrl + wheel zooms around the pointer.
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(Math.min(400, Math.max(4, zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2))));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, setZoom]);

  // Ruler steps that stay readable at any zoom.
  const step = [1, 2, 5, 10, 30, 60, 300].find((s) => s * zoom >= 70) ?? 600;
  const ticks = Array.from({ length: Math.ceil(width / zoom / step) }, (_, i) => i * step);

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="heads">
        <div className="ruler-space" />
        {project.tracks.map((t) => (
          <div className={`head ${t.kind}`} key={t.id}>
            <span>{t.id}</span>
            {t.kind === "video" && (
              <button className={t.hidden ? "toggle off" : "toggle"} title={t.hidden ? "Spur zeigen" : "Spur verstecken"} onClick={() => void run({ cmd: "set_track", track: t.id, hidden: !t.hidden })}>
                {t.hidden ? "aus" : "Bild"}
              </button>
            )}
            <button className={t.muted ? "toggle off" : "toggle"} title={t.muted ? "Ton einschalten" : "Spur stumm schalten"} onClick={() => void run({ cmd: "set_track", track: t.id, muted: !t.muted })}>
              {t.muted ? "stumm" : "Ton"}
            </button>
          </div>
        ))}
      </div>
      <div className="scroller" ref={scroller}>
        <div className="canvas-area" style={{ width }}>
          <div className="ruler" onPointerDown={scrub}>
            {ticks.map((s) => (
              <span key={s} style={{ left: s * zoom }}>{timecode(s * fps, fps).slice(3, 8)}</span>
            ))}
            {project.markers.map((m) => (
              <button
                key={m.id}
                className={m.done ? "marker done" : "marker"}
                style={{ left: px(m.at) }}
                title={`${m.text}${m.done ? " (erledigt)" : ""}\nRechtsklick: löschen`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  seek(m.at);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void run({ cmd: "remove_marker", id: m.id });
                }}
              />
            ))}
          </div>
          {project.tracks.map((track) => (
            <div
              className={`lane ${track.kind}`}
              key={track.id}
              data-track={track.id}
              data-kind={track.kind}
              onPointerDown={(e) => {
                select(null);
                scrub(e);
              }}
            >
              {project.tracks
                .flatMap((t) => t.clips.map((clip) => ({ clip, home: t })))
                .filter(({ clip, home }) => (drag?.id === clip.id ? drag.track : home.id) === track.id)
                .map(({ clip, home }) => {
                  const live = drag?.id === clip.id && drag.moved ? drag : null;
                  const media = names.get(clip.media);
                  const classes = ["clip", track.kind];
                  if (media?.kind === "graphic") classes.push("graphic");
                  if (clip.id === selected) classes.push("selected");
                  if (touched.has(clip.id)) classes.push("touched");
                  if (live) classes.push("dragging");
                  return (
                    <div
                      key={clip.id}
                      className={classes.join(" ")}
                      data-clip={clip.id}
                      style={{ left: px(live?.start ?? clip.start), width: px(live?.duration ?? clip.duration) }}
                      onPointerDown={(e) => beginDrag(e, clip, home, "move")}
                    >
                      {clip.transition && (
                        <span className="cut" title={byId(clip.transition.id).name} style={{ width: Math.max(10, px(clip.transition.duration / 2)) }} />
                      )}
                      <span className="title">{Object.values(clip.params).find((v) => typeof v === "string" && !v.startsWith("#")) ?? labels[clip.media]?.name ?? media?.name ?? clip.media}</span>
                      {clip.speed !== 1 && <span className="badge">{clip.speed}×</span>}
                      <span className="edge start" onPointerDown={(e) => beginDrag(e, clip, home, "start")} />
                      <span className="edge end" onPointerDown={(e) => beginDrag(e, clip, home, "end")} />
                    </div>
                  );
                })}
            </div>
          ))}
          <div className="playhead" style={{ left: px(frame) }} />
        </div>
      </div>
    </section>
  );
}
