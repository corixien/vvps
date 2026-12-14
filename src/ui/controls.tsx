/** Sliders, number fields, selects and the colour picker in the app's own look. */
import { useEffect, useRef, useState } from "react";
import { rgb } from "../engine/effects";
import { Chevron } from "./Icons";
import { Dropdown } from "./Menu";

/** Follows the pointer until it is released. */
export function drag(e: React.PointerEvent | PointerEvent, move: (e: PointerEvent) => void, up?: (e: PointerEvent) => void) {
  const stop = (end: PointerEvent) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", stop);
    removeEventListener("pointercancel", stop);
    up?.(end);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", stop);
  addEventListener("pointercancel", stop);
  e.preventDefault();
}

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  /** How the number is shown and typed; 100 shows 0.5 as 50. */
  factor?: number;
  unit?: string;
  /** While dragging, for a live picture. */
  preview?: (value: number) => void;
  commit: (value: number) => void;
  /** Double click on the slider goes back to it. */
  reset?: number;
}

const round = (v: number, step: number) => {
  const digits = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number(v.toFixed(Math.min(6, digits + 1)));
};

/** A slider with a number that can also be typed. One drag is one undo step. */
export function Slider({ value, min, max, step = 0.01, factor = 1, unit = "", preview, commit, reset }: SliderProps) {
  const [live, setLive] = useState<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const shown = live ?? value;
  useEffect(() => setLive(null), [value]);

  const set = (v: number) => {
    setLive(v);
    preview?.(v);
  };
  const send = (v: number) => {
    if (Math.abs(v - value) > 1e-9) commit(v);
    else {
      setLive(null);
      preview?.(value);
    }
  };
  const typed = () => {
    if (typing === null) return;
    const number = Number(typing.replace(",", ".").replace(/[^\d.+-]/g, ""));
    setTyping(null);
    // Typed values may go beyond the slider; the core has the real limits.
    if (typing.trim() && !Number.isNaN(number)) send(number / factor);
  };
  const share = Math.min(1, Math.max(0, (shown - min) / (max - min)));

  return (
    <div className="slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        style={{ "--share": share } as React.CSSProperties}
        onChange={(e) => set(Number(e.target.value))}
        onPointerUp={(e) => send(Number(e.currentTarget.value))}
        onKeyUp={(e) => send(Number(e.currentTarget.value))}
        onDoubleClick={() => reset !== undefined && commit(reset)}
      />
      {typing === null ? (
        <button type="button" className="number" data-tip="Klicken und Zahl eintippen" onClick={() => setTyping(String(round(shown * factor, step * factor)))}>
          {Number((shown * factor).toFixed(factor === 1 && step < 1 ? 2 : 0)).toLocaleString("de-DE")}
          {unit}
        </button>
      ) : (
        <input
          className="number"
          autoFocus
          value={typing}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={typed}
          onKeyDown={(e) => {
            if (e.key === "Enter") typed();
            if (e.key === "Escape") setTyping(null);
          }}
        />
      )}
    </div>
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  tip,
  nested,
  disabled,
}: {
  value: T;
  options: { value: T; label: string; hint?: string; group?: string }[];
  onChange: (value: T) => void;
  tip?: string;
  nested?: boolean;
  disabled?: boolean;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Dropdown
      className="select"
      tip={tip}
      nested={nested}
      disabled={disabled}
      label={
        <>
          <span>{current?.label ?? String(value)}</span>
          <Chevron size={12} />
        </>
      }
    >
      {(close) => (
        <div className="menu" role="listbox">
          {options.map((o, i) => (
            <div key={o.value}>
              {o.group && o.group !== options[i - 1]?.group && <div className="heading">{o.group}</div>}
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                onClick={() => {
                  close();
                  onChange(o.value);
                }}
              >
                <span className="check">{o.value === value ? "✓" : ""}</span>
                <span className="text">{o.label}</span>
                {o.hint && <span className="keys">{o.hint}</span>}
              </button>
            </div>
          ))}
        </div>
      )}
    </Dropdown>
  );
}

export function Toggle({ on, onChange, label, tip }: { on: boolean; onChange: (on: boolean) => void; label?: string; tip?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={on ? "switch on" : "switch"} data-tip={tip} onClick={() => onChange(!on)}>
      <i />
      {label && <span>{label}</span>}
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string; tip?: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} key={o.value} className={o.value === value ? "active" : ""} data-tip={o.tip} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;

/** Hue 0..360, saturation and value 0..1. */
function toHsv(color: string): [number, number, number] {
  const [r, g, b] = rgb(color);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max === 0 ? 0 : d / max, max];
}

function fromHsv(h: number, s: number, v: number): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return hex(channel(5), channel(3), channel(1));
}

const SWATCHES = ["#ffffff", "#000000", "#5b8fce", "#1d4e89", "#f3f6f9", "#ffd43b", "#ff6b6b", "#51cf66", "#00b140", "#0047bb"];

function Picker({ value, preview, commit }: { value: string; preview?: (v: string) => void; commit: (v: string) => void }) {
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [text, setText] = useState(value);
  const color = fromHsv(...hsv);
  const last = useRef(value);

  const set = (next: [number, number, number]) => {
    setHsv(next);
    const c = fromHsv(...next);
    last.current = c;
    setText(c);
    preview?.(c);
  };
  const send = () => commit(last.current);
  const choose = (c: string) => {
    setHsv(toHsv(c));
    setText(c);
    last.current = c;
    commit(c);
  };
  const area = (e: React.PointerEvent, apply: (x: number, y: number) => [number, number, number]) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = (p: { clientX: number; clientY: number }) =>
      set(apply(Math.min(1, Math.max(0, (p.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (p.clientY - box.top) / box.height))));
    at(e);
    drag(e, at, send);
  };

  return (
    <div className="picker">
      <div className="shade" style={{ "--hue": fromHsv(hsv[0], 1, 1) } as React.CSSProperties} onPointerDown={(e) => area(e, (x, y) => [hsv[0], x, 1 - y])}>
        <i style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: color }} />
      </div>
      <div className="hue" onPointerDown={(e) => area(e, (x) => [Math.min(359.9, x * 360), hsv[1], hsv[2]])}>
        <i style={{ left: `${(hsv[0] / 360) * 100}%`, background: fromHsv(hsv[0], 1, 1) }} />
      </div>
      <div className="swatches">
        {SWATCHES.map((s) => (
          <button type="button" key={s} style={{ background: s }} aria-label={s} onClick={() => choose(s)} />
        ))}
      </div>
      <input
        value={text}
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) choose(e.target.value.toLowerCase());
        }}
      />
    </div>
  );
}

export function ColorPicker({ value, preview, commit, nested }: { value: string; preview?: (v: string) => void; commit: (v: string) => void; nested?: boolean }) {
  return (
    <Dropdown className="swatch" tip={value} nested={nested} label={<i style={{ background: value }} />}>
      {() => <Picker value={value} preview={preview} commit={commit} />}
    </Dropdown>
  );
}
