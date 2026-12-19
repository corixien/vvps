/** Everything about the selected clip: movement, picture, sound, speed, effects, transition. */
import { open } from "../platform";
import { useState, type ReactNode } from "react";
import { call, run } from "../core";
import { middles } from "../engine/bounds";
import { commandsFor, localFrame, type Change, type Draft } from "../engine/draft";
import { effectInfo, EFFECTS, GROUPS, hasPicture, type ParamInfo } from "../engine/effects";
import type { GraphicInfo } from "../engine/graphics";
import { valueAt } from "../engine/keyframes";
import { TRANSITIONS } from "../engine/transitions";
import { CLIP_COLORS } from "../labels";
import { clipEnd, type Blend, type Clip, type Effect, type Media, type Track, type Transition } from "../types";
import { ColorPicker, Segmented, Select, Slider, Toggle } from "./controls";
import { Chevron, Curve, Diamond, Down, Left, Plus, Reset, Right, Trash, Up } from "./Icons";
import { Dropdown, MenuList, type Item } from "./Menu";

export interface ClipPanelProps {
  clip: Clip;
  track: Track;
  media: Media | undefined;
  info: GraphicInfo | undefined;
  frame: number;
  fps: number;
  /** Processed sound of clips with audio effects. */
  processed: Record<string, string | null>;
  seek: (frame: number) => void;
  preview: (draft: Draft | null) => void;
  /** Properties whose curve is shown in the timeline. */
  curves: string[];
  toggleCurve: (prop: string) => void;
}

/** The properties of a clip as the sliders show them. */
export const PROPS: Record<string, { label: string; min: number; max: number; step: number; factor?: number; unit?: string; base: number }> = {
  x: { label: "Waagerecht", min: -1, max: 1, step: 0.005, factor: 100, unit: " %", base: 0 },
  y: { label: "Senkrecht", min: -1, max: 1, step: 0.005, factor: 100, unit: " %", base: 0 },
  scale: { label: "Größe", min: 0.1, max: 4, step: 0.01, factor: 100, unit: " %", base: 1 },
  rotation: { label: "Drehung", min: -180, max: 180, step: 1, unit: "°", base: 0 },
  opacity: { label: "Deckkraft", min: 0, max: 1, step: 0.01, factor: 100, unit: " %", base: 1 },
  volume: { label: "Lautstärke", min: 0, max: 2, step: 0.01, factor: 100, unit: " %", base: 1 },
  pan: { label: "Balance", min: -1, max: 1, step: 0.01, factor: 100, base: 0 },
  speed: { label: "Tempo", min: 0.1, max: 4, step: 0.05, unit: "×", base: 1 },
  brightness: { label: "Helligkeit", min: -0.5, max: 0.5, step: 0.005, factor: 100, base: 0 },
  contrast: { label: "Kontrast", min: 0.5, max: 1.8, step: 0.01, factor: 100, unit: " %", base: 1 },
  saturation: { label: "Sättigung", min: 0, max: 2, step: 0.01, factor: 100, unit: " %", base: 1 },
  cropLeft: { label: "Links", min: 0, max: 0.9, step: 0.005, factor: 100, unit: " %", base: 0 },
  cropTop: { label: "Oben", min: 0, max: 0.9, step: 0.005, factor: 100, unit: " %", base: 0 },
  cropRight: { label: "Rechts", min: 0, max: 0.9, step: 0.005, factor: 100, unit: " %", base: 0 },
  cropBottom: { label: "Unten", min: 0, max: 0.9, step: 0.005, factor: 100, unit: " %", base: 0 },
};

/** Readable name of a property or `fx:` curve. */
export function propLabel(clip: Clip, prop: string): string {
  const [, id, key] = prop.match(/^fx:(.+)\.(\w+)$/) ?? [];
  if (!id) return PROPS[prop]?.label ?? prop;
  const effect = clip.effects.find((e) => e.id === id);
  if (!effect) return prop;
  const info = effectInfo(effect.kind);
  return `${info.name}: ${info.params.find((p) => p.key === key)?.label ?? key}`;
}

const BLENDS: { value: Blend; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "multiply", label: "Multiplizieren" },
  { value: "screen", label: "Negativ multiplizieren" },
  { value: "add", label: "Addieren" },
  { value: "overlay", label: "Ineinanderkopieren" },
  { value: "softlight", label: "Weiches Licht" },
  { value: "darken", label: "Abdunkeln" },
  { value: "lighten", label: "Aufhellen" },
  { value: "difference", label: "Differenz" },
];

function Section({ id, title, reset, children, closed }: { id: string; title: string; reset?: () => void; children: ReactNode; closed?: boolean }) {
  const [open, setOpen] = useState(() => {
    const stored = localStorage.getItem(`section:${id}`);
    return stored === null ? !closed : stored === "1";
  });
  const toggle = () => {
    localStorage.setItem(`section:${id}`, open ? "0" : "1");
    setOpen(!open);
  };
  return (
    <section className={open ? "section open" : "section"}>
      <div className="section-head">
        <button type="button" className="section-title" aria-expanded={open} onClick={toggle}>
          <Chevron size={12} />
          {title}
        </button>
        {open && reset && (
          <button type="button" className="bare" data-tip="Zurücksetzen" aria-label="Zurücksetzen" onClick={reset}>
            <Reset size={13} />
          </button>
        )}
      </div>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

/** Jump between keyframes and set or remove one at the playhead. */
function KeyControls({ p, prop, value }: { p: ClipPanelProps; prop: string; value: number }) {
  const { clip, frame, fps, seek } = p;
  const keys = clip.keys[prop] ?? [];
  const t = localFrame(clip, frame);
  const here = keys.some((k) => k.t === t);
  const before = [...keys].reverse().find((k) => k.t < t);
  const after = keys.find((k) => k.t > t);
  const jump = (to: number) => seek(clip.start + Math.min(to, clip.duration - 1));
  const toggle = () =>
    void run(
      here
        ? { cmd: "remove_key", clip: clip.id, prop, at: t / fps }
        : { cmd: "set_key", clip: clip.id, prop, at: t / fps, value },
    );
  return (
    <span className={keys.length ? "keys-ctl keyed" : "keys-ctl"}>
      <button type="button" className="bare step" disabled={!before} aria-label="Voriger Keyframe" onClick={() => jump(before!.t)}>
        <Left size={11} />
      </button>
      <button
        type="button"
        className={here ? "bare diamond on" : "bare diamond"}
        data-tip={here ? "Keyframe entfernen" : "Keyframe an der Abspielposition setzen"}
        aria-label="Keyframe"
        onClick={toggle}
      >
        <Diamond filled={here} />
      </button>
      <button type="button" className="bare step" disabled={!after} aria-label="Nächster Keyframe" onClick={() => jump(after!.t)}>
        <Right size={11} />
      </button>
    </span>
  );
}

function CurveToggle({ p, prop, label }: { p: ClipPanelProps; prop: string; label: string }) {
  if (!p.clip.keys[prop]?.length) return <span className="prop-label">{label}</span>;
  return (
    <button type="button" className={p.curves.includes(prop) ? "prop-label graph on" : "prop-label graph"} data-tip="Kurve in der Timeline zeigen" onClick={() => p.toggleCurve(prop)}>
      <Curve size={12} />
      {label}
    </button>
  );
}

const current = (p: ClipPanelProps, prop: string) =>
  valueAt(p.clip.keys[prop], localFrame(p.clip, p.frame), (p.clip as unknown as Record<string, number>)[prop]!);

/**
 * A graphic grows and turns around the middle of what it draws, not the middle of the picture:
 * size and angle get the position that keeps that middle where it is. Curves are left alone.
 */
function aroundItself(p: ClipPanelProps, change: Change): Change {
  const m = middles.get(p.clip.id);
  const props = change.props;
  if (!m || !props || !p.clip.media.startsWith("g:") || (props.scale === undefined && props.rotation === undefined)) return change;
  if (["x", "y", "scale", "rotation"].some((prop) => p.clip.keys[prop]?.length)) return change;
  const { x, y, scale, rotation } = p.clip;
  // In picture widths, so turning does not squash.
  const offset = (s: number, angle: number) => {
    const [ox, oy, a] = [(m.x - 0.5) * s, (m.y - 0.5) * s * m.aspect, (angle * Math.PI) / 180];
    return [ox * Math.cos(a) - oy * Math.sin(a), ox * Math.sin(a) + oy * Math.cos(a)] as const;
  };
  const [was, now] = [offset(scale, rotation), offset(props.scale ?? scale, props.rotation ?? rotation)];
  return { ...change, props: { ...props, x: x + was[0] - now[0], y: y + (was[1] - now[1]) / m.aspect } };
}

const send = (p: ClipPanelProps, change: Change) =>
  void run(...commandsFor(p.clip, aroundItself(p, change), p.frame, p.fps)).finally(() => p.preview(null));

const show = (p: ClipPanelProps, change: Change) => p.preview({ clip: p.clip.id, ...aroundItself(p, change) });

/** One animatable property of the clip. */
function Prop({ p, prop }: { p: ClipPanelProps; prop: string }) {
  const info = PROPS[prop]!;
  const value = current(p, prop);
  return (
    <div className="prop">
      <CurveToggle p={p} prop={prop} label={info.label} />
      <Slider
        value={value}
        min={info.min}
        max={info.max}
        step={info.step}
        factor={info.factor}
        unit={info.unit}
        reset={p.clip.keys[prop]?.length ? undefined : info.base}
        preview={(v) => show(p, { props: { [prop]: v } })}
        commit={(v) => send(p, { props: { [prop]: v } })}
      />
      <KeyControls p={p} prop={prop} value={value} />
    </div>
  );
}

/** Back to the plain value, curves removed. */
const reset = (p: ClipPanelProps, props: string[]) => () => {
  const fixed = Object.fromEntries(props.map((prop) => [prop.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), PROPS[prop]!.base]));
  void run({ cmd: "set_clip", clip: p.clip.id, ...fixed });
};

interface KeyList {
  at: number;
  value: number;
  ease?: string;
}

/** Ready made movements, written as ordinary keyframes. */
function animations(p: ClipPanelProps): Item[] {
  const { clip, fps, frame } = p;
  const end = clip.duration / fps;
  const scale = current(p, "scale");
  const keys = (prop: string, list: KeyList[]) => ({ cmd: "set_keys", clip: clip.id, prop, keys: list });
  const ramp = (prop: string, from: number, to: number, ease = "smooth") => keys(prop, [{ at: 0, value: from, ease }, { at: end, value: to }]);
  const apply = (label: string, ...commands: ReturnType<typeof keys>[]): Item => ({
    label,
    run: () => void run(...commands),
  });
  // Flying in ends where the clip is, flying out starts there.
  const [x, y] = [current(p, "x"), current(p, "y")];
  const flyIn = (label: string, prop: "x" | "y", away: number, rest: number, ease = "out") => apply(label, keys(prop, [{ at: 0, value: away, ease }, { at: entry, value: rest }]));
  const flyOut = (label: string, prop: "x" | "y", rest: number, away: number) => apply(label, keys(prop, [{ at: end - entry, value: rest, ease: "in" }, { at: end, value: away }]));
  const pan = Math.max(scale, 1.2);
  const entry = Math.min(0.6, end / 3);
  const here = Math.min(Math.max(0, localFrame(clip, frame) / fps), Math.max(0, end - 0.3));
  // A shaky hand: small offsets that glide into each other.
  const wobbleStep = Math.max(0.4, end / 40);
  const wobble = (prop: string, seed: number) =>
    keys(prop, Array.from({ length: Math.floor(end / wobbleStep) + 1 }, (_, i) => ({ at: Math.min(end, i * wobbleStep), value: Math.sin(i * 12.9898 + seed) * 0.014, ease: "smooth" })));
  // A beat of the picture: a quick zoom that settles, again and again.
  const pulseStep = Math.max(0.5, end / 40);
  const pulses = keys(
    "scale",
    Array.from({ length: Math.floor(end / pulseStep) }, (_, i) => [
      { at: i * pulseStep, value: scale * 1.09, ease: "out" },
      { at: i * pulseStep + Math.min(0.4, pulseStep * 0.8), value: scale, ease: "smooth" },
    ]).flat(),
  );
  return [
    { heading: "Über den ganzen Clip" },
    apply("Zoom-Puls im Takt", pulses),
    apply("Handkamera", wobble("x", 1), wobble("y", 7), ramp("scale", Math.max(scale, 1.06), Math.max(scale, 1.06))),
    apply("Zoom rein", ramp("scale", scale, scale * 1.25)),
    apply("Zoom raus", ramp("scale", scale * 1.25, scale)),
    apply("Schwenk nach links", ramp("x", 0.08, -0.08), ramp("scale", pan, pan)),
    apply("Schwenk nach rechts", ramp("x", -0.08, 0.08), ramp("scale", pan, pan)),
    apply("Schwenk nach oben", ramp("y", 0.08, -0.08), ramp("scale", pan, pan)),
    "line",
    { heading: "Ab der Abspielposition" },
    apply("Schneller Punch-in", keys("scale", [{ at: here, value: scale, ease: "out" }, { at: here + 0.25, value: scale * 1.2 }])),
    "line",
    { heading: "Am Anfang" },
    flyIn("Von links hereinfliegen", "x", -1, x),
    flyIn("Von rechts hereinfliegen", "x", 1, x),
    flyIn("Von oben hereinfliegen", "y", -1, y, "back"),
    flyIn("Von unten hereinfliegen", "y", 1, y, "back"),
    apply("Aufploppen", keys("scale", [{ at: 0, value: 0.01, ease: "back" }, { at: entry, value: scale }])),
    apply("Hereindrehen", keys("rotation", [{ at: 0, value: -15, ease: "back" }, { at: entry, value: 0 }]), keys("scale", [{ at: 0, value: scale * 0.6, ease: "back" }, { at: entry, value: scale }])),
    apply("Herunterfallen", keys("y", [{ at: 0, value: -1, ease: "bounce" }, { at: Math.min(end, entry * 1.5), value: y }])),
    apply("Hereinzoomen", keys("scale", [{ at: 0, value: scale * 1.6, ease: "out" }, { at: entry, value: scale }])),
    "line",
    { heading: "Am Ende" },
    flyOut("Nach links hinausfliegen", "x", x, -1),
    flyOut("Nach rechts hinausfliegen", "x", x, 1),
    flyOut("Nach oben hinausfliegen", "y", y, -1),
    flyOut("Nach unten hinausfliegen", "y", y, 1),
    apply("Wegschrumpfen", keys("scale", [{ at: end - entry, value: scale, ease: "in" }, { at: end, value: 0.01 }])),
    apply("Wegdrehen", keys("rotation", [{ at: end - entry, value: 0, ease: "in" }, { at: end, value: 15 }]), keys("scale", [{ at: end - entry, value: scale, ease: "in" }, { at: end, value: scale * 0.6 }])),
    apply("Hinauszoomen", keys("scale", [{ at: end - entry, value: scale, ease: "in" }, { at: end, value: scale * 1.6 }])),
    "line",
    { label: "Bewegung entfernen", run: () => void run(keys("x", []), keys("y", []), keys("scale", []), keys("rotation", [])) },
  ];
}

function speedRamps(p: ClipPanelProps): Item[] {
  const { clip, fps } = p;
  const end = clip.duration / fps;
  const ramp = (label: string, list: [number, number][]): Item => ({
    label,
    run: () => void run({ cmd: "set_keys", clip: clip.id, prop: "speed", keys: list.map(([at, value]) => ({ at: at * end, value })) }),
  });
  return [
    ramp("Zeitlupe in der Mitte", [[0, 1.5], [0.35, 0.35], [0.65, 0.35], [1, 1.5]]),
    ramp("Beschleunigen", [[0, 0.5], [1, 2.5]]),
    ramp("Abbremsen", [[0, 2.5], [1, 0.5]]),
    ramp("Vorspulen dazwischen", [[0, 1], [0.2, 4], [0.8, 4], [1, 1]]),
    "line",
    { label: "Rampe entfernen", disabled: !clip.keys.speed, run: () => void run({ cmd: "set_keys", clip: clip.id, prop: "speed", keys: [] }) },
  ];
}

function EffectParam({ p, effect, info }: { p: ClipPanelProps; effect: Effect; info: ParamInfo }) {
  const value = effect.params[info.key] ?? info.default;
  const set = (v: string | number) => send(p, { effect: { id: effect.id, params: { [info.key]: v } } });
  const live = (v: string | number) => show(p, { effect: { id: effect.id, params: { [info.key]: v } } });

  if (info.file) {
    const choose = async () => {
      const path = await open({ title: "Farb-Look wählen", filters: [{ name: "Farb-Look", extensions: ["cube"] }] });
      if (!path) return;
      const name = await call<string>("import_lut", { path });
      if (name) set(name);
    };
    return (
      <div className="prop">
        <span className="prop-label">{info.label}</span>
        <button type="button" className="file" onClick={() => void choose()}>{String(value) || "Datei wählen …"}</button>
      </div>
    );
  }
  if (typeof info.default === "string") {
    return (
      <div className="prop">
        <span className="prop-label">{info.label}</span>
        <ColorPicker value={String(value)} preview={live} commit={set} />
      </div>
    );
  }
  if (info.choices) {
    return (
      <div className="prop">
        <span className="prop-label">{info.label}</span>
        <Select value={Number(value)} options={info.choices.map((label, i) => ({ value: i, label }))} onChange={set} />
      </div>
    );
  }
  const curve = `fx:${effect.id}.${info.key}`;
  const now = valueAt(p.clip.keys[curve], localFrame(p.clip, p.frame), Number(value));
  const range = info.max! - info.min!;
  const percent = info.min! >= -1 && info.max! <= 1;
  const animatable = hasPicture(effect.kind) && effect.kind !== "backdrop";
  return (
    <div className="prop">
      {animatable ? <CurveToggle p={p} prop={curve} label={info.label} /> : <span className="prop-label">{info.label}</span>}
      <Slider
        value={now}
        min={info.min!}
        max={info.max!}
        step={range <= 5 ? 0.01 : range <= 100 ? 0.5 : 1}
        factor={percent ? 100 : 1}
        reset={p.clip.keys[curve]?.length ? undefined : Number(info.default)}
        preview={live}
        commit={set}
      />
      {animatable && <KeyControls p={p} prop={curve} value={now} />}
    </div>
  );
}

function EffectCard({ p, effect, first, last }: { p: ClipPanelProps; effect: Effect; first: boolean; last: boolean }) {
  const info = effectInfo(effect.kind);
  const command = (cmd: string, extra: Record<string, unknown> = {}) => void run({ cmd, clip: p.clip.id, effect: effect.id, ...extra });
  return (
    <div className={effect.on ? "effect" : "effect off"}>
      <div className="effect-head">
        <Toggle on={effect.on} onChange={(on) => command("set_effect", { on })} tip={effect.on ? "Effekt ausschalten" : "Effekt einschalten"} />
        <span>{info.name}</span>
        <button type="button" className="bare" disabled={first} aria-label="Nach oben" data-tip="Früher anwenden" onClick={() => command("move_effect", { up: true })}>
          <Up size={13} />
        </button>
        <button type="button" className="bare" disabled={last} aria-label="Nach unten" data-tip="Später anwenden" onClick={() => command("move_effect", { up: false })}>
          <Down size={13} />
        </button>
        <button type="button" className="bare" aria-label="Effekt entfernen" data-tip="Effekt entfernen" onClick={() => command("remove_effect")}>
          <Trash size={13} />
        </button>
      </div>
      {info.params.map((param) => (
        <EffectParam key={param.key} p={p} effect={effect} info={param} />
      ))}
      {info.group === "ton" && p.processed[p.clip.id] === null && <p className="hint">Ton wird berechnet …</p>}
    </div>
  );
}

/** One input per parameter of a graphic; sent when the field is left or Enter pressed. */
function GraphicParams({ p, info }: { p: ClipPanelProps; info: GraphicInfo }) {
  return Object.entries(info.params).map(([key, fallback]) => {
    const value = p.clip.params[key] ?? fallback;
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    const set = (next: string | number) => {
      if (next !== value) send(p, { params: { [key]: next } });
    };
    const commit = (text: string) => {
      const next = typeof fallback === "number" ? Number(text.replace(",", ".")) : text;
      if (!Number.isNaN(next)) set(next);
    };
    const color = typeof fallback === "string" && /^#[0-9a-f]{6}$/i.test(fallback);
    const control = info.controls?.[key];
    const name = info.labels?.[key] ?? label;
    if (control?.options) {
      return (
        <div className="prop wide" key={`${p.clip.id}:${key}`}>
          <span className="prop-label">{name}</span>
          <Select value={String(value)} options={Object.entries(control.options).map(([v, l]) => ({ value: v, label: l }))} onChange={set} />
        </div>
      );
    }
    if (control?.toggle) {
      return (
        <div className="prop wide" key={`${p.clip.id}:${key}`}>
          <Toggle on={Number(value) !== 0} onChange={(on) => set(on ? 1 : 0)} label={name} />
        </div>
      );
    }
    if (control?.min !== undefined && control.max !== undefined) {
      return (
        <div className="prop wide" key={`${p.clip.id}:${key}`}>
          <span className="prop-label">{name}</span>
          <Slider
            value={Number(value)}
            min={control.min}
            max={control.max}
            step={control.step ?? 1}
            factor={control.percent ? 100 : 1}
            unit={control.percent ? " %" : (control.unit ?? "")}
            reset={Number(fallback)}
            preview={(v) => show(p, { params: { [key]: v } })}
            commit={set}
          />
        </div>
      );
    }
    return (
      <div className="prop wide" key={`${p.clip.id}:${key}:${value}`}>
        <span className="prop-label">{name}</span>
        {color ? (
          <ColorPicker value={String(value)} preview={(v) => show(p, { params: { [key]: v } })} commit={set} />
        ) : typeof fallback === "string" && String(fallback).includes("\n") ? (
          // Several lines (a credits list): Enter makes a new line, leaving the field sends it.
          <textarea
            className="graphic-text"
            rows={Math.min(12, Math.max(4, String(value).split("\n").length))}
            defaultValue={String(value)}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.ctrlKey && commit(e.currentTarget.value)}
          />
        ) : (
          <input
            inputMode={typeof fallback === "number" ? "decimal" : "text"}
            defaultValue={String(value)}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
          />
        )}
      </div>
    );
  });
}

export function ClipPanel(p: ClipPanelProps) {
  const { clip, media, track, info, fps } = p;
  const adjustment = media?.kind === "adjustment";
  const picture = track.kind === "video" && media?.kind !== "audio";
  const sound = !!media?.hasAudio;
  const timed = media?.kind === "video" || media?.kind === "audio";
  const set = (props: Record<string, unknown>) => void run({ cmd: "set_clip", clip: clip.id, ...props });
  const index = track.clips.findIndex((c) => c.id === clip.id);
  const touchesBefore = index > 0 && clipEnd(track.clips[index - 1]!) === clip.start;
  const touchesAfter = index >= 0 && index + 1 < track.clips.length && clipEnd(clip) === track.clips[index + 1]!.start;
  const transition = (side: "in" | "out", id: string | null, change: { duration?: number; offset?: number } = {}) =>
    void run({ cmd: "set_transition", clip: clip.id, side, transition: id, ...change });
  /** A graphic comes with its own entrance and exit; a transition takes their place. */
  const ownMotion = media?.kind === "graphic";
  const transitionBlock = (side: "in" | "out", current: Transition | null | undefined, joined: boolean) => {
    const key = side === "in" ? "_ein" : "_aus";
    const ownOn = Number(clip.params[key] ?? 1) !== 0;
    const choose = (id: string) => {
      if (!ownMotion) return transition(side, id || null);
      // "eigene": the transition goes and the graphic's own motion is back; "": nothing at all.
      if (id === "eigene") return transition(side, null);
      if (id) return transition(side, id);
      void run({ cmd: "set_transition", clip: clip.id, side, transition: null }, { cmd: "set_clip", clip: clip.id, params: { [key]: 0 } });
    };
    return (
    <div className="transition-edit" key={side}>
      <span className="prop-label">{side === "in" ? "Eingang" : "Ausgang"}</span>
      <Select
        value={current?.id ?? (ownMotion && ownOn ? "eigene" : "")}
        options={[
          ...(ownMotion ? [{ value: "eigene", label: side === "in" ? "Eigene Animation (Standard)" : "Eigenes Ausblenden (Standard)" }] : []),
          { value: "", label: ownMotion ? "Keine Animation" : "Harter Schnitt" },
          ...TRANSITIONS.map((t) => ({ value: t.id, label: t.name, group: t.group === "ruhig" ? "Ruhig" : "Edit" })),
        ]}
        onChange={choose}
      />
      {current && (
        <>
          <div className="prop">
            <span className="prop-label">Länge</span>
            <Slider value={current.duration / fps} min={0.1} max={3} step={0.05} unit=" s" commit={(duration) => transition(side, current.id, { duration })} />
          </div>
          {joined && (
            <div className="prop">
              <span className="prop-label">Lage</span>
              <Slider value={current.offset ?? 0} min={-1} max={1} step={0.05} factor={100} unit=" %" reset={0} commit={(offset) => transition(side, current.id, { offset })} />
            </div>
          )}
        </>
      )}
      <p className="hint">
        {joined
          ? "Gilt für beide Clips am Schnitt. Lage: −100 % ganz davor, 0 mittig, 100 % ganz danach."
          : current
            ? "Hier liegt kein Nachbar an: der Clip blendet gegen Schwarz bzw. das Bild darunter."
            : ownMotion && ownOn
              ? "Die Grafik bringt ihre eigene Animation mit. Ein Übergang ersetzt sie."
              : "Kein Nachbar am Schnitt."}
      </p>
    </div>
    );
  };

  const addable = EFFECTS.filter((e) => (e.group === "ton" ? sound : picture) && !(adjustment && e.kind === "backdrop"));
  const effectItems = GROUPS.flatMap((group): Item[] => {
    const list = addable.filter((e) => e.group === group.id);
    if (!list.length) return [];
    return [
      { heading: group.name },
      ...list.map((e): Item => ({ label: e.name, run: () => void run({ cmd: "add_effect", clip: clip.id, kind: e.kind }) })),
    ];
  });

  return (
    <aside className="clip-panel" aria-label="Clip">
      <header>
        <span data-tip={media?.path}>{info?.name ?? media?.name ?? clip.media}</span>
        <small>{(clip.duration / fps).toFixed(2).replace(".", ",")} s</small>
      </header>
      <div className="clip-label">
        <input
          key={clip.id + (clip.label ?? "")}
          defaultValue={clip.label ?? ""}
          placeholder="Eigener Name"
          maxLength={60}
          aria-label="Name des Clips in der Timeline"
          onBlur={(e) => e.target.value.trim() !== (clip.label ?? "") && void run({ cmd: "set_label", clips: [clip.id], label: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <span className="color-dots">
          {CLIP_COLORS.map((c) => (
            <button
              type="button"
              key={c.hex}
              className={clip.color === c.hex ? "dot on" : "dot"}
              style={{ background: c.hex }}
              data-tip={clip.color === c.hex ? `${c.name} entfernen` : c.name}
              aria-label={c.name}
              onClick={() => void run({ cmd: "set_label", clips: [clip.id], color: clip.color === c.hex ? "" : c.hex })}
            />
          ))}
        </span>
      </div>
      {track.locked && <p className="hint">Die Spur ist gesperrt.</p>}
      <fieldset disabled={track.locked}>
        {info && (
          <Section id="content" title="Inhalt">
            <GraphicParams p={p} info={info} />
          </Section>
        )}
        {adjustment && (
          <Section id="adjust" title="Ebene" reset={reset(p, ["opacity"])}>
            <Prop p={p} prop="opacity" />
            <div className="prop">
              <span className="prop-label">Mischen</span>
              <Select value={clip.blend} options={BLENDS} onChange={(blend) => set({ blend })} />
            </div>
            <p className="hint">Farbe und Effekte dieser Ebene gelten für alles, was darunter liegt.</p>
          </Section>
        )}
        {picture && !adjustment && (
          <Section id="motion" title="Bewegung" reset={reset(p, ["x", "y", "scale", "rotation", "opacity"])}>
            {["x", "y", "scale", "rotation", "opacity"].map((prop) => (
              <Prop key={prop} p={p} prop={prop} />
            ))}
            <div className="row between">
              <Segmented value={clip.fit} options={[{ value: "cover", label: "Füllen" }, { value: "contain", label: "Ganz zeigen" }]} onChange={(fit) => set({ fit })} />
              <Dropdown label="Animation">{(close) => <MenuList items={animations(p)} close={close} />}</Dropdown>
            </div>
            <div className="prop">
              <span className="prop-label">Mischen</span>
              <Select value={clip.blend} options={BLENDS} onChange={(blend) => set({ blend })} />
            </div>
          </Section>
        )}
        {(picture || sound) && (
          <Section id="fade" title="Ein- und Ausblenden">
            {(["fadeIn", "fadeOut"] as const).map((side) => (
              <div className="prop" key={side}>
                <span className="prop-label">{side === "fadeIn" ? "Einblenden" : "Ausblenden"}</span>
                <Slider value={clip[side] / fps} min={0} max={Math.min(5, clip.duration / fps)} step={0.05} unit=" s" reset={0} commit={(v) => set({ [side === "fadeIn" ? "fade_in" : "fade_out"]: v })} />
              </div>
            ))}
          </Section>
        )}
        {sound && (
          <Section id="sound" title="Ton" reset={reset(p, ["volume", "pan"])}>
            <Prop p={p} prop="volume" />
            <Prop p={p} prop="pan" />
            {track.kind === "video" && (
              <button type="button" onClick={() => void run({ cmd: "detach_audio", clip: clip.id })}>Ton auf eigene Spur legen</button>
            )}
          </Section>
        )}
        {picture && !adjustment && (
          <Section id="crop" title="Zuschneiden" closed reset={reset(p, ["cropLeft", "cropTop", "cropRight", "cropBottom"])}>
            {["cropLeft", "cropTop", "cropRight", "cropBottom"].map((prop) => (
              <Prop key={prop} p={p} prop={prop} />
            ))}
          </Section>
        )}
        {picture && (
          <Section id="colour" title="Farbe" closed reset={reset(p, ["brightness", "contrast", "saturation"])}>
            {["brightness", "contrast", "saturation"].map((prop) => (
              <Prop key={prop} p={p} prop={prop} />
            ))}
            <p className="hint">Mehr unter Effekte: Farbräder, Kurven, Looks.</p>
          </Section>
        )}
        {timed && (
          <Section id="speed" title="Tempo" closed={!clip.keys.speed && clip.speed === 1} reset={reset(p, ["speed"])}>
            <Prop p={p} prop="speed" />
            <div className="row">
              {[0.25, 0.5, 1, 1.5, 2, 4].map((speed) => (
                <button type="button" key={speed} className={clip.speed === speed && !clip.keys.speed ? "chip active" : "chip"} onClick={() => set({ speed })}>
                  {String(speed).replace(".", ",")}×
                </button>
              ))}
            </div>
            <div className="row">
              <Dropdown label="Tempo-Rampe">{(close) => <MenuList items={speedRamps(p)} close={close} />}</Dropdown>
              {media?.kind === "video" && (
                <button type="button" data-tip="Das Bild an der Abspielposition anhalten" onClick={() => void call("freeze_frame", { clip: clip.id, at: p.frame / fps, seconds: 2 })}>
                  Standbild
                </button>
              )}
              <button type="button" data-tip="Erzeugt eine rückwärts laufende Kopie" onClick={() => void call("reverse_clip", { clip: clip.id })}>
                Rückwärts
              </button>
            </div>
          </Section>
        )}
        <Section id="effects" title="Effekte">
          {clip.effects.map((effect, i) => (
            <EffectCard key={effect.id} p={p} effect={effect} first={i === 0} last={i === clip.effects.length - 1} />
          ))}
          <Dropdown
            className="add"
            label={
              <>
                <Plus size={13} /> Effekt
              </>
            }
          >
            {(close) => <MenuList items={effectItems} close={close} />}
          </Dropdown>
        </Section>
        {picture && !adjustment && (
          <Section id="transition" title="Übergänge" closed={!clip.transition && !clip.transitionOut}>
            {transitionBlock("in", clip.transition ?? (touchesBefore ? track.clips[index - 1]!.transitionOut : null), touchesBefore)}
            {transitionBlock("out", clip.transitionOut ?? (touchesAfter ? track.clips[index + 1]!.transition : null), touchesAfter)}
          </Section>
        )}
      </fieldset>
    </aside>
  );
}
