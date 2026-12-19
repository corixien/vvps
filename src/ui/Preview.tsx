/** The picture with its guides and drag handles, and the transport below it. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { boundsKey, isMeasuring, knownBounds, middles, request, type Rect } from "../engine/bounds";
import { fitSize } from "../engine/compositor";
import { commandsFor, type Draft } from "../engine/draft";
import { effectInfo } from "../engine/effects";
import { valueAt } from "../engine/keyframes";
import { layersAt, timecode, viewsOf, type View } from "../engine/timeline";
import { run } from "../core";
import type { Project } from "../types";
import { drag } from "./controls";
import { Close, CutBack, CutNext, FrameBack, FrameNext, Full, Grid, Loop, MarkIn, MarkOut, Pause, Play, ToEnd, ToStart } from "./Icons";
import { Dropdown, MenuList, type Item } from "./Menu";

export type Quality = "auto" | 1 | 0.75 | 0.5 | 0.33 | 0.25;

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

export function previewSize(project: Project, quality: Quality): [number, number] {
  const factor = quality === "auto" ? Math.min(1, 960 / Math.max(project.width, project.height)) : quality;
  return [even(project.width * factor), even(project.height * factor)];
}

export const OVERLAYS: { id: string; label: string; group: string }[] = [
  { id: "thirds", label: "Drittel-Raster", group: "Hilfslinien" },
  { id: "grid", label: "Feines Raster", group: "Hilfslinien" },
  { id: "center", label: "Mittelkreuz", group: "Hilfslinien" },
  { id: "safe", label: "Sicherheitsränder", group: "Hilfslinien" },
  { id: "social", label: "Shorts / Reels / TikTok-Bedienfelder", group: "Plattformen" },
  { id: "r916", label: "Ausschnitt 9:16", group: "Ausschnitte" },
  { id: "r11", label: "Ausschnitt 1:1", group: "Ausschnitte" },
  { id: "r45", label: "Ausschnitt 4:5", group: "Ausschnitte" },
  { id: "r239", label: "Kino 2,39:1", group: "Ausschnitte" },
];

function Guides({ W, H, on }: { W: number; H: number; on: Record<string, boolean> }) {
  const lines: string[] = [];
  const split = (parts: number) => {
    for (let i = 1; i < parts; i++) lines.push(`M${(W * i) / parts} 0V${H}M0 ${(H * i) / parts}H${W}`);
  };
  if (on.thirds) split(3);
  if (on.grid) split(10);
  if (on.center) lines.push(`M${W / 2} ${H / 2 - H * 0.05}v${H * 0.1}M${W / 2 - H * 0.05} ${H / 2}h${H * 0.1}`);
  const inset = (share: number) => `M${W * share} ${H * share}H${W * (1 - share)}V${H * (1 - share)}H${W * share}Z`;
  if (on.safe) lines.push(inset(0.035), inset(0.05));
  /** Darkens what a picture of this shape would cut off. */
  const window = (ratio: number) => {
    const w = Math.min(W, H * ratio);
    const h = Math.min(H, W / ratio);
    return `M0 0H${W}V${H}H0ZM${(W - w) / 2} ${(H - h) / 2}V${(H + h) / 2}H${(W + w) / 2}V${(H - h) / 2}Z`;
  };
  const masks = (
    [
      ["r916", 9 / 16],
      ["r11", 1],
      ["r45", 4 / 5],
      ["r239", 2.39],
    ] as const
  ).filter(([id]) => on[id]);
  const social = () => {
    // Where the apps lay their own buttons over a vertical video.
    const w = Math.min(W, (H * 9) / 16);
    const x = (W - w) / 2;
    return `M${x} 0h${w}v${H * 0.11}h${-w}ZM${x} ${H * 0.78}h${w}v${H * 0.22}h${-w}ZM${x + w * 0.84} ${H * 0.4}h${w * 0.16}v${H * 0.38}h${-w * 0.16}Z`;
  };
  return (
    <>
      {masks.map(([id, ratio]) => (
        <path key={id} className="mask" d={window(ratio)} fillRule="evenodd" />
      ))}
      {on.social && <path className="zone" d={social()} />}
      {lines.length > 0 && <path className="guide" d={lines.join("")} />}
    </>
  );
}

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  /** The middle of the whole picture of the clip (what it turns and grows around) and the box's offset from it. */
  qx: number;
  qy: number;
  mx: number;
  my: number;
}

/**
 * The visible rectangle of a clip in project pixels, as the compositor places it.
 * A graphic covers the whole picture, but only `drawn` of it has something in it.
 */
function boxOf(project: Project, view: View, drawn: Rect | null = null): Box {
  const { width: W, height: H } = project;
  const { media, look } = view;
  const [sw, sh] = media.kind === "graphic" || !media.width ? [W, H] : [media.width, media.height];
  const [w, h] = fitSize(look.fit, sw, sh, W, H);
  const [dw, dh] = [w * look.scale, h * look.scale];
  const [l, t, r, b] = look.crop;
  const a = (look.rotation * Math.PI) / 180;
  // The part of the picture that is shown and has something in it, from 0 to 1.
  const u0 = Math.max(l, drawn ? drawn.x / W : 0);
  const u1 = Math.min(1 - r, drawn ? (drawn.x + drawn.w) / W : 1);
  const v0 = Math.max(t, drawn ? drawn.y / H : 0);
  const v1 = Math.min(1 - b, drawn ? (drawn.y + drawn.h) / H : 1);
  const [mx, my] = [((u0 + u1) / 2 - 0.5) * dw, ((v0 + v1) / 2 - 0.5) * dh];
  const [qx, qy] = [W / 2 + look.x * W, H / 2 + look.y * H];
  return {
    cx: qx + mx * Math.cos(a) - my * Math.sin(a),
    cy: qy + mx * Math.sin(a) + my * Math.cos(a),
    w: Math.max(1, (u1 - u0) * dw),
    h: Math.max(1, (v1 - v0) * dh),
    angle: look.rotation,
    qx,
    qy,
    mx,
    my,
  };
}

/** A mask effect of a clip as it lies in the picture, in project pixels. */
interface MaskBox {
  id: string;
  ellipse: boolean;
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Angle of the clip plus the mask's own angle. */
  angle: number;
  /** Size of the clip's whole picture, the unit of the mask's values. */
  dw: number;
  dh: number;
  /** Angle of the clip, and the mask's values right now. */
  clipAngle: number;
  values: { x: number; y: number; width: number; height: number; rotation: number };
}

/** How the clip's whole picture lies in the frame: its size, angle and centre. */
function placement(project: Project, view: View) {
  const { width: W, height: H } = project;
  const { media, look } = view;
  const [sw, sh] = media.kind === "graphic" || !media.width ? [W, H] : [media.width, media.height];
  const [w, h] = fitSize(look.fit, sw, sh, W, H);
  return { dw: w * look.scale, dh: h * look.scale, a: (look.rotation * Math.PI) / 180, qx: W / 2 + look.x * W, qy: H / 2 + look.y * H };
}

/** An area in the frame (project pixels) as centre and size relative to the clip's own picture. */
function areaInPicture(project: Project, view: View, x0: number, y0: number, x1: number, y1: number): [number, number, number, number] {
  const { dw, dh, a, qx, qy } = placement(project, view);
  const [cx, cy] = [(x0 + x1) / 2 - qx, (y0 + y1) / 2 - qy];
  const [lx, ly] = [cx * Math.cos(a) + cy * Math.sin(a), -cx * Math.sin(a) + cy * Math.cos(a)];
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return [r(lx / dw + 0.5), r(ly / dh + 0.5), r(Math.abs(x1 - x0) / dw), r(Math.abs(y1 - y0) / dh)];
}

/** The masks of a clip: their values are shares of the clip's own picture, before it is placed. */
function masksOf(project: Project, view: View, frame: number): MaskBox[] {
  const { clip, look } = view;
  const { dw, dh, a, qx, qy } = placement(project, view);
  const local = Math.min(clip.duration, Math.max(0, frame - clip.start));
  const info = effectInfo("mask");
  return clip.effects
    .filter((e) => e.on && e.kind === "mask")
    .map((e) => {
      const at = (key: string) => {
        const base = Number(e.params[key] ?? info.params.find((p) => p.key === key)?.default ?? 0);
        return valueAt(clip.keys[`fx:${e.id}.${key}`], local, base);
      };
      const values = { x: at("x"), y: at("y"), width: at("width"), height: at("height"), rotation: at("rotation") };
      const [mx, my] = [(values.x - 0.5) * dw, (values.y - 0.5) * dh];
      return {
        id: e.id,
        ellipse: at("shape") >= 0.5,
        cx: qx + mx * Math.cos(a) - my * Math.sin(a),
        cy: qy + mx * Math.sin(a) + my * Math.cos(a),
        w: Math.max(1, values.width * dw),
        h: Math.max(1, values.height * dh),
        angle: look.rotation + values.rotation,
        dw,
        dh,
        clipAngle: look.rotation,
        values,
      };
    });
}

const inside = (box: Box, x: number, y: number) => {
  const a = (-box.angle * Math.PI) / 180;
  const [dx, dy] = [x - box.cx, y - box.cy];
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= box.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= box.h / 2;
};

interface Props {
  /** With the current draft applied. */
  project: Project;
  canvas: RefObject<HTMLCanvasElement | null>;
  frame: number;
  length: number;
  playing: boolean;
  rate: number;
  selected: string | null;
  select: (id: string | null) => void;
  setDraft: (draft: Draft | null) => void;
  seek: (frame: number) => void;
  togglePlay: () => void;
  jumpCut: (direction: 1 | -1) => void;
  setRange: (side: "in" | "out") => void;
  loop: boolean;
  setLoop: (loop: boolean) => void;
  quality: Quality;
  setQuality: (quality: Quality) => void;
  overlays: Record<string, boolean>;
  setOverlays: (overlays: Record<string, boolean>) => void;
  empty: boolean;
  note: { id: number; text: string } | null;
  /** Current level of the left and right channel. */
  levels: () => [number, number];
  /** Waiting for an area to be drawn on a clip (for motion tracking). */
  picking: AreaPick | null;
}

export interface AreaPick {
  clip: string;
  hint: string;
  /** Centre x, y and width, height relative to the clip's picture. */
  done: (area: [number, number, number, number], frame: number) => void;
  cancel: () => void;
}

/** Two thin bars for the sound that is playing right now; they fall back softly. */
function Meter({ playing, levels }: { playing: boolean; levels: () => [number, number] }) {
  const bars = useRef<(HTMLElement | null)[]>([]);
  const peaks = useRef<[number, number]>([0, 0]);
  const source = useRef(levels);
  source.current = levels;
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const now = playing ? source.current() : [0, 0];
      for (let i = 0; i < 2; i++) {
        // Decibels from -48 to 0 fill the bar.
        const db = 20 * Math.log10(Math.max(1e-5, now[i]!));
        const fill = Math.min(1, Math.max(0, (db + 48) / 48));
        peaks.current[i] = Math.max(fill, peaks.current[i]! - 0.02);
        const el = bars.current[i];
        if (el) {
          el.style.setProperty("--level", String(peaks.current[i]));
          el.dataset.hot = db > -1 ? "1" : "";
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return (
    <div className="meter" data-tip="Lautstärke links und rechts" aria-hidden>
      <i ref={(el) => void (bars.current[0] = el)} />
      <i ref={(el) => void (bars.current[1] = el)} />
    </div>
  );
}

export function Preview(p: Props) {
  const { project, frame, length, playing, seek } = p;
  const { width: W, height: H, fps } = project;
  const svg = useRef<SVGSVGElement>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  const [snapped, setSnapped] = useState({ x: false, y: false });
  const [typing, setTyping] = useState<string | null>(null);
  // In full screen the picture is only to be watched: no handles, no guides.
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === frameBox.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  const [cw, ch] = previewSize(project, p.quality);

  // An adjustment layer has nothing to grab in the picture.
  const views = layersAt(project, frame).flatMap(viewsOf).filter((v) => v.media.kind !== "adjustment");
  const active = playing || fullscreen ? undefined : views.find((v) => v.clip.id === p.selected);
  const trackOf = (id: string) => project.tracks.find((t) => t.clips.some((c) => c.id === id));

  // Graphics are drawn over the whole picture; the handles belong around what they really draw.
  const [, measured] = useState(0);
  const mounted = useRef(true);
  const lastDrawn = useRef(new Map<string, Rect | null>());
  useEffect(() => () => void (mounted.current = false), []);
  const graphics = views.filter((v) => v.media.kind === "graphic");
  const measureKeys = graphics.map((v) => boundsKey(v, project)).join("|");
  useEffect(() => {
    if (playing || fullscreen) return;
    for (const v of graphics) request(v, project, () => mounted.current && measured((n) => n + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measureKeys, playing, fullscreen]);
  /** What the graphic covers; the last answer stays until a new one has been measured. */
  const drawnOf = (v: View): Rect | null => {
    if (v.media.kind !== "graphic") return null;
    const key = boundsKey(v, project);
    const now = knownBounds(key);
    if (now !== undefined) lastDrawn.current.set(v.clip.id, now);
    else if (!isMeasuring(key) && !lastDrawn.current.has(v.clip.id)) return null;
    return lastDrawn.current.get(v.clip.id) ?? null;
  };
  const boxFor = (v: View) => {
    const drawn = drawnOf(v);
    if (drawn) middles.set(v.clip.id, { x: (drawn.x + drawn.w / 2) / W, y: (drawn.y + drawn.h / 2) / H, aspect: H / W });
    return boxOf(project, v, drawn);
  };
  const box = active && !trackOf(active.clip.id)?.locked ? boxFor(active) : null;

  /** Pointer position in project pixels. */
  const point = (e: { clientX: number; clientY: number }) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
  };
  /** Screen pixels as project pixels, for handles of a constant size. */
  const unit = () => {
    const m = svg.current?.getScreenCTM();
    return m ? 1 / m.a : W / 600;
  };

  const transform = (e: React.PointerEvent, view: View, mode: "move" | "scale" | "rotate") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const start = point(e);
    const b = boxFor(view);
    const { x, y, scale, rotation } = view.look;
    let change: Record<string, number> | null = null;
    drag(
      e,
      (m) => {
        const now = point(m);
        if (mode === "move") {
          let nx = x + (now.x - start.x) / W;
          let ny = y + (now.y - start.y) / H;
          // The middle of the box snaps to the middle of the picture.
          const [gx, gy] = [(W / 2 - b.cx) / W, (H / 2 - b.cy) / H];
          const snap = { x: !m.ctrlKey && Math.abs(nx - x - gx) < 0.012, y: !m.ctrlKey && Math.abs(ny - y - gy) < 0.012 };
          if (snap.x) nx = x + gx;
          if (snap.y) ny = y + gy;
          setSnapped(snap);
          change = { x: nx, y: ny };
        } else if (mode === "scale") {
          const factor = Math.hypot(now.x - b.cx, now.y - b.cy) / Math.max(1, Math.hypot(start.x - b.cx, start.y - b.cy));
          const k = Math.max(0.05 / scale, factor);
          // The box grows around its own middle, not around the middle of the picture.
          const a = (rotation * Math.PI) / 180;
          const [ox, oy] = [b.mx * (1 - k), b.my * (1 - k)];
          change = {
            scale: scale * k,
            x: x + (ox * Math.cos(a) - oy * Math.sin(a)) / W,
            y: y + (ox * Math.sin(a) + oy * Math.cos(a)) / H,
          };
        } else {
          const angle = (q: DOMPoint) => (Math.atan2(q.y - b.cy, q.x - b.cx) * 180) / Math.PI;
          let next = rotation + angle(now) - angle(start);
          if (m.shiftKey) next = Math.round(next / 15) * 15;
          next = Math.round(next * 10) / 10;
          // The box turns around its own middle: the picture's middle moves to make up for it.
          const a = (next * Math.PI) / 180;
          change = {
            rotation: next,
            x: (b.cx - (b.mx * Math.cos(a) - b.my * Math.sin(a)) - W / 2) / W,
            y: (b.cy - (b.mx * Math.sin(a) + b.my * Math.cos(a)) - H / 2) / H,
          };
        }
        p.setDraft({ clip: view.clip.id, props: change });
      },
      () => {
        setSnapped({ x: false, y: false });
        if (change) {
          // The clip as stored, without the draft, decides between keyframe and fixed value.
          void run(...commandsFor(view.clip, { props: change }, frame, fps)).finally(() => p.setDraft(null));
        }
      },
    );
  };

  /** Moving, sizing and turning a mask in the picture: shown live, sent as one change. */
  const maskDrag = (e: React.PointerEvent, view: View, mask: MaskBox, mode: "move" | "size" | "rotate", sx = 0, sy = 0) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const start = point(e);
    const v = mask.values;
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    const round = (x: number) => Math.round(x * 10000) / 10000;
    let change: Record<string, number> | null = null;
    drag(
      e,
      (m) => {
        const now = point(m);
        if (mode === "move") {
          const a = (mask.clipAngle * Math.PI) / 180;
          const [dx, dy] = [now.x - start.x, now.y - start.y];
          const [lx, ly] = [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
          change = { x: round(clamp(v.x + lx / mask.dw, 0, 1)), y: round(clamp(v.y + ly / mask.dh, 0, 1)) };
        } else if (mode === "size") {
          const a = (mask.angle * Math.PI) / 180;
          const [dx, dy] = [now.x - mask.cx, now.y - mask.cy];
          let [px, py] = [Math.abs(dx * Math.cos(a) + dy * Math.sin(a)), Math.abs(-dx * Math.sin(a) + dy * Math.cos(a))];
          if (m.shiftKey && sx && sy) {
            // Umschalt keeps the shape.
            const k = Math.max(px / (mask.w / 2), py / (mask.h / 2));
            [px, py] = [(mask.w / 2) * k, (mask.h / 2) * k];
          }
          change = {};
          if (sx) change.width = round(clamp((2 * px) / mask.dw, 0.005, 2));
          if (sy) change.height = round(clamp((2 * py) / mask.dh, 0.005, 2));
        } else {
          const angle = (q: DOMPoint) => (Math.atan2(q.y - mask.cy, q.x - mask.cx) * 180) / Math.PI;
          let next = v.rotation + angle(now) - angle(start);
          next = ((((next + 180) % 360) + 360) % 360) - 180;
          if (m.shiftKey) next = Math.round(next / 15) * 15;
          change = { rotation: Math.round(next * 10) / 10 };
        }
        p.setDraft({ clip: view.clip.id, effect: { id: mask.id, params: change } });
      },
      () => {
        if (change && Object.keys(change).length) {
          void run(...commandsFor(view.clip, { effect: { id: mask.id, params: change } }, frame, fps)).finally(() => p.setDraft(null));
        } else p.setDraft(null);
      },
    );
  };
  const masks = box && active ? masksOf(project, active, frame) : [];

  const [area, setArea] = useState<[number, number, number, number] | null>(null);
  const picking = p.picking;
  const pickView = picking ? views.find((v) => v.clip.id === picking.clip) : undefined;
  useEffect(() => {
    if (!picking) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      picking.cancel();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [picking]);
  const drawArea = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 || !picking) return;
    if (!pickView) return picking.cancel();
    const start = point(e);
    let now = start;
    drag(
      e,
      (m) => {
        now = point(m);
        setArea([start.x, start.y, now.x, now.y]);
      },
      () => {
        setArea(null);
        if (Math.abs(now.x - start.x) < 8 || Math.abs(now.y - start.y) < 8) return picking.cancel();
        picking.done(areaInPicture(project, pickView, start.x, start.y, now.x, now.y), frame);
      },
    );
  };

  const pick = (e: React.PointerEvent) => {
    if (e.button !== 0 || playing) return;
    const at = point(e);
    const hits = views.filter((v) => inside(boxFor(v), at.x, at.y)).reverse();
    // What lies on top at this point wins, also over the selected clip underneath it (a background, say).
    const hit = hits[0];
    if (!hit) return p.select(null);
    if (hit.clip.id !== active?.clip.id) p.select(hit.clip.id);
    if (!trackOf(hit.clip.id)?.locked) transform(e, hit, "move");
  };

  const overlayItems: Item[] = OVERLAYS.flatMap((o, i): Item[] => [
    ...(o.group !== OVERLAYS[i - 1]?.group ? [{ heading: o.group }] : []),
    { label: o.label, checked: !!p.overlays[o.id], run: () => p.setOverlays({ ...p.overlays, [o.id]: !p.overlays[o.id] }) },
  ]);
  const anyOverlay = OVERLAYS.some((o) => p.overlays[o.id]);

  const share = (q: Quality) => (q === "auto" ? Math.min(1, 960 / Math.max(W, H)) : q);
  const qualityItems: Item[] = (["auto", 1, 0.75, 0.5, 0.33, 0.25] as Quality[]).map((q) => {
    const [w, h] = previewSize(project, q);
    const saved = Math.round((1 - share(q) ** 2) * 100);
    return {
      label: `${q === "auto" ? "Automatisch" : `${Math.round(q * 100)} %`}  ·  ${w} × ${h}`,
      keys: saved > 0 ? `${saved} % gespart` : "volle Qualität",
      checked: p.quality === q,
      run: () => p.setQuality(q),
    };
  });

  const goto = () => {
    if (typing === null) return;
    const parts = typing.trim().replace(",", ".").split(":").map(Number);
    setTyping(null);
    if (!typing.trim() || parts.some(Number.isNaN)) return;
    const [f, s, m, h] = parts.length === 4 ? [...parts].reverse() : [0, ...[...parts].reverse()];
    seek(Math.min(Math.max(0, length - 1), Math.round(((h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)) * fps) + (f ?? 0)));
  };

  const r = 6 * unit();
  const button = (label: string, keys: string, onClick: () => void, icon: React.ReactNode, extra = "") => (
    <button type="button" className={`icon ${extra}`} data-tip={`${label} (${keys})`} aria-label={label} onClick={onClick}>
      {icon}
    </button>
  );

  return (
    <section className="preview">
      <div className="frame" ref={frameBox}>
        <canvas ref={p.canvas} width={cw} height={ch} />
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="overlay" onPointerDown={fullscreen ? () => p.togglePlay() : pick}>
          {!fullscreen && <Guides W={W} H={H} on={p.overlays} />}
          {snapped.x && <path className="snap" d={`M${W / 2} 0V${H}`} />}
          {snapped.y && <path className="snap" d={`M0 ${H / 2}H${W}`} />}
          {box && active && (
            <g transform={`translate(${box.cx} ${box.cy}) rotate(${box.angle})`} className="handles">
              <rect x={-box.w / 2} y={-box.h / 2} width={box.w} height={box.h} />
              <line x1={0} y1={-box.h / 2} x2={0} y2={-box.h / 2 - r * 4} />
              <circle className="rotate" cx={0} cy={-box.h / 2 - r * 4} r={r} onPointerDown={(e) => transform(e, active, "rotate")} />
              {[-1, 1].flatMap((sx) =>
                [-1, 1].map((sy) => (
                  <circle key={`${sx}${sy}`} className={sx * sy > 0 ? "corner nwse" : "corner nesw"} cx={(sx * box.w) / 2} cy={(sy * box.h) / 2} r={r} onPointerDown={(e) => transform(e, active, "scale")} />
                )),
              )}
            </g>
          )}
          {active &&
            masks.map((m) => {
              const grip = (sx: number, sy: number, cls: string) => (
                <rect
                  key={`${sx}${sy}`}
                  className={`grip ${cls}`}
                  x={(sx * m.w) / 2 - r * 0.8}
                  y={(sy * m.h) / 2 - r * 0.8}
                  width={r * 1.6}
                  height={r * 1.6}
                  onPointerDown={(e) => maskDrag(e, active, m, "size", sx, sy)}
                />
              );
              return (
                <g key={m.id} transform={`translate(${m.cx} ${m.cy}) rotate(${m.angle})`} className="mask-handles">
                  {m.ellipse ? (
                    <ellipse className="outline" rx={m.w / 2} ry={m.h / 2} onPointerDown={(e) => maskDrag(e, active, m, "move")} />
                  ) : (
                    <rect className="outline" x={-m.w / 2} y={-m.h / 2} width={m.w} height={m.h} onPointerDown={(e) => maskDrag(e, active, m, "move")} />
                  )}
                  <line x1={0} y1={-m.h / 2} x2={0} y2={-m.h / 2 - r * 3} />
                  <circle className="rotate" cx={0} cy={-m.h / 2 - r * 3} r={r * 0.8} onPointerDown={(e) => maskDrag(e, active, m, "rotate")} />
                  {grip(-1, -1, "nwse")}
                  {grip(1, 1, "nwse")}
                  {grip(1, -1, "nesw")}
                  {grip(-1, 1, "nesw")}
                  {grip(1, 0, "ew")}
                  {grip(-1, 0, "ew")}
                  {grip(0, 1, "ns")}
                  {grip(0, -1, "ns")}
                </g>
              );
            })}
          {picking && (
            <g className="area-pick">
              <rect className="catch" x={0} y={0} width={W} height={H} onPointerDown={drawArea} />
              {area && (
                <rect className="area" x={Math.min(area[0], area[2])} y={Math.min(area[1], area[3])} width={Math.abs(area[2] - area[0])} height={Math.abs(area[3] - area[1])} />
              )}
            </g>
          )}
        </svg>
        {picking && <p className="pick-hint">{pickView ? picking.hint : "Zur Stelle im Clip spulen, an der der Bereich zu sehen ist."} (Esc bricht ab)</p>}
        {fullscreen && (
          <button type="button" className="exit-full" data-tip="Vollbild beenden (Esc)" aria-label="Vollbild beenden" onClick={() => void document.exitFullscreen()}>
            <Close size={14} /> Beenden
          </button>
        )}
        {p.empty && <p className="empty">Importiere ein Video und ziehe es auf die Timeline, oder bitte Claude darum.</p>}
        {p.note && !fullscreen && <p className="claude-did" key={p.note.id}>Claude: {p.note.text}</p>}
      </div>
      <div className="transport">
        <div className="side">
          {typing === null ? (
            <button type="button" className="timecode" data-tip="Zeit eintippen" onClick={() => setTyping(timecode(frame, fps))}>
              {timecode(frame, fps)} <span>/ {timecode(length, fps)}</span>
            </button>
          ) : (
            <input
              className="timecode"
              autoFocus
              value={typing}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setTyping(e.target.value)}
              onBlur={goto}
              onKeyDown={(e) => {
                if (e.key === "Enter") goto();
                if (e.key === "Escape") setTyping(null);
              }}
            />
          )}
          {playing && p.rate !== 1 && <span className="rate">{p.rate}×</span>}
          <Meter playing={playing} levels={p.levels} />
        </div>
        <div className="buttons">
          {button("Zum Anfang", "Pos1", () => seek(0), <ToStart />)}
          {button("Voriger Schnitt", "Pfeil hoch", () => p.jumpCut(-1), <CutBack />)}
          {button("Ein Bild zurück", "Pfeil links", () => seek(frame - 1), <FrameBack />)}
          {button(playing ? "Pause" : "Abspielen", "Leertaste", p.togglePlay, playing ? <Pause size={18} /> : <Play size={18} />, "play primary")}
          {button("Ein Bild vor", "Pfeil rechts", () => seek(frame + 1), <FrameNext />)}
          {button("Nächster Schnitt", "Pfeil runter", () => p.jumpCut(1), <CutNext />)}
          {button("Zum Ende", "Ende", () => seek(Math.max(0, length - 1)), <ToEnd />)}
        </div>
        <div className="side end">
          {button("Anfang des Bereichs setzen", "I", () => p.setRange("in"), <MarkIn />)}
          {button("Ende des Bereichs setzen", "O", () => p.setRange("out"), <MarkOut />)}
          {button(p.loop ? "Wiederholen ausschalten" : "Wiederholen", "Umschalt+L", () => p.setLoop(!p.loop), <Loop />, p.loop ? "on" : "")}
          <Dropdown className="quality" tip="Auflösung der Vorschau" label={p.quality === "auto" ? "Auto" : `${Math.round(p.quality * 100)} %`}>
            {(close) => <MenuList items={qualityItems} close={close} />}
          </Dropdown>
          <Dropdown className={anyOverlay ? "icon on" : "icon"} tip="Hilfslinien und Ausschnitte" label={<Grid />}>
            {(close) => <MenuList items={overlayItems} close={close} />}
          </Dropdown>
          {button("Vollbild", "F", () => void (document.fullscreenElement ? document.exitFullscreen() : frameBox.current!.requestFullscreen()), <Full />)}
        </div>
      </div>
    </section>
  );
}
