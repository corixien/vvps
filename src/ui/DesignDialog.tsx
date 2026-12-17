/** The editor of the video design: pick one of the designs, then change colours, fonts, shapes and motion. */
import { useEffect, useMemo, useRef, useState } from "react";
import { run } from "../core";
import { core, effective, elementsOf, KINDS, PRESETS, STYLES, type Colors, type Design, type DesignElement, type GraphicKind, type Placed } from "../engine/design";
import { FONTS, loadWindowFonts, SYSTEM_FONT } from "../engine/fonts";
import type { Project } from "../types";
import { ColorPicker, drag, Segmented, Select, Slider, Toggle } from "./controls";
import { Plus, Trash } from "./Icons";
import { ask, confirm, contextMenu, Dialog } from "./Popups";

const OWN_KEY = "vvps.designs";

export const ownDesigns = (): Design[] => {
  try {
    const list = JSON.parse(localStorage.getItem(OWN_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const saveOwn = (list: Design[]) => localStorage.setItem(OWN_KEY, JSON.stringify(list));

const COLOR_NAMES: { id: keyof Colors; label: string }[] = [
  { id: "accent", label: "Hauptfarbe" },
  { id: "accent2", label: "Zweite Farbe" },
  { id: "bg", label: "Hintergrund" },
  { id: "panel", label: "Karte" },
  { id: "text", label: "Text" },
  { id: "muted", label: "Zweiter Text" },
  { id: "onPanel", label: "Text auf Karte" },
  { id: "onAccent", label: "Text auf Hauptfarbe" },
];

const FONT_OPTIONS = [{ value: SYSTEM_FONT, label: "Windows (Segoe UI)" }, ...FONTS.map((f) => ({ value: f.family, label: f.family, hint: f.about }))];
const ELEMENT_FONTS = [{ value: "heading", label: "Überschrift-Schrift" }, { value: "body", label: "Text-Schrift" }, ...FONT_OPTIONS.map((f) => ({ ...f, group: "Eine bestimmte" }))];

const ANIMS = [
  { value: "none", label: "Steht sofort" },
  { value: "fade", label: "Einblenden" },
  { value: "up", label: "Von unten" },
  { value: "down", label: "Von oben" },
  { value: "left", label: "Von links" },
  { value: "right", label: "Von rechts" },
  { value: "scale", label: "Wachsen" },
  { value: "pop", label: "Aufpoppen" },
  { value: "wipe", label: "Aufziehen" },
  { value: "growX", label: "Breite wächst" },
  { value: "growY", label: "Höhe wächst" },
  { value: "scroll", label: "Durchlaufen" },
  { value: "focus", label: "Scharfstellen" },
  { value: "spread", label: "Buchstaben ziehen zusammen" },
  { value: "flicker", label: "Flackern" },
  { value: "rise", label: "Hinter Linie aufsteigen" },
  { value: "swing", label: "Einschwingen" },
];

const TYPE_NAMES: Record<string, string> = {
  rect: "Rechteck", ellipse: "Kreis", shade: "Schatten", line: "Linie", text: "Text", bullets: "Punkteliste", chart: "Diagramm", spoken: "Gesprochene Wörter", ring: "Kreis um die Stelle", tag: "Schild", progress: "Fortschrittsbalken",
};

const TOKEN_COLORS = [
  { value: "@accent", label: "Hauptfarbe" },
  { value: "@accent2", label: "Zweite Farbe" },
  { value: "@bg", label: "Hintergrund" },
  { value: "@panel", label: "Karte" },
  { value: "@text", label: "Text" },
  { value: "@muted", label: "Zweiter Text" },
  { value: "@onPanel", label: "Text auf Karte" },
  { value: "@onAccent", label: "Text auf Hauptfarbe" },
];


export function DesignDialog({ project, close }: { project: Project; close: () => void }) {
  const [draft, setDraft] = useState<Design>(() => structuredClone(effective(project.design)));
  const [kind, setKind] = useState<GraphicKind>("bauchbinde");
  const [time, setTime] = useState(KINDS[0]!.at);
  const [tab, setTab] = useState<"design" | "elements">("design");
  const [selected, setSelected] = useState<string | null>(null);
  const [own, setOwn] = useState(ownDesigns);
  const [fontsReady, setFontsReady] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const placed = useRef<Map<string, Placed>>(new Map());

  const sample = KINDS.find((k) => k.id === kind)!;
  const portrait = project.height > project.width;
  const ratio = project.width / project.height;
  // The picture takes the width its column has, whatever the window.
  const stage = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(520);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom(Math.floor(el.clientWidth)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const wide = Math.max(240, Math.min(820, room));
  const cw = portrait ? Math.round(wide * 0.42) : wide;
  const ch = Math.round(cw / ratio);
  const scale = Math.min(cw, ch) / 1080;
  const duration = 5;
  const elements = useMemo(() => elementsOf(draft, kind), [draft, kind]);
  const edited = (id: GraphicKind) => Boolean(draft.layouts?.[id]?.length);

  useEffect(() => {
    void loadWindowFonts().then(() => setFontsReady((n) => n + 1));
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#4b5668";
    ctx.fillRect(0, 0, cw, ch);
    // A soft pattern so see-through and dark panels can be told apart from the background.
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    for (let y = 0; y < ch; y += 40) for (let x = (y / 40) % 2 ? 0 : 40; x < cw; x += 80) ctx.fillRect(x, y, 40, 40);
    ctx.save();
    ctx.scale(scale, scale);
    const info = { width: cw / scale, height: ch / scale, duration, portrait: ch > cw };
    try {
      core().draw(ctx, time, sample.params, info, kind, draft);
      placed.current = core().layout(ctx, elements, sample.params, info, draft, duration);
    } catch (error) {
      console.error(error);
    }
    ctx.restore();
  }, [draft, kind, time, fontsReady, cw, ch, scale, sample, elements]);

  const change = (patch: Partial<Design>) => setDraft((d) => ({ ...d, ...patch }));
  const setElements = (next: DesignElement[]) => setDraft((d) => ({ ...d, layouts: { ...d.layouts, [kind]: next } }));
  const patchElement = (id: string, patch: Record<string, unknown>) =>
    setElements(elements.map((e) => (e.id === id ? ({ ...e, ...patch } as DesignElement) : e)));
  const current = elements.find((e) => e.id === selected) ?? null;

  const pick = (design: Design) => {
    setDraft(structuredClone(design));
    setSelected(null);
  };

  const choose = (k: GraphicKind) => {
    setKind(k);
    setTime(KINDS.find((x) => x.id === k)!.at);
    setSelected(null);
  };

  // --- picking and dragging on the picture
  const hit = (x: number, y: number): DesignElement | null => {
    const list = [...placed.current.values()].reverse();
    // Elements that cover the whole picture are only picked when nothing else is there.
    const small = list.find(({ hidden, rect }) => !hidden && Number.isFinite(rect.x) && rect.w < cw / scale * 0.97 && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
    if (small) return small.el;
    const big = list.find(({ hidden, rect }) => !hidden && Number.isFinite(rect.x) && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
    return big?.el ?? null;
  };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const toLogical = (ev: { clientX: number; clientY: number }) => [(ev.clientX - box.left) / scale, (ev.clientY - box.top) / scale] as const;
    const [x, y] = toLogical(e);
    const found = hit(x, y);
    setSelected(found?.id ?? null);
    setTab(found ? "elements" : tab);
    if (!found) return;
    let [lastX, lastY] = [x, y];
    let work = elements;
    drag(
      e,
      (move) => {
        const [nx, ny] = toLogical(move);
        const dx = nx - lastX;
        const dy = ny - lastY;
        [lastX, lastY] = [nx, ny];
        work = work.map((el) => (el.id === found.id ? { ...el, dx: Math.round(((el.dx || 0) + dx) * 10) / 10, dy: Math.round(((el.dy || 0) + dy) * 10) / 10 } : el));
        setElements(work);
      },
    );
  };

  const resize = (e: React.PointerEvent, el: DesignElement, rect: { w: number; h: number }) => {
    e.stopPropagation();
    let [lastX, lastY] = [e.clientX, e.clientY];
    let work = elements;
    drag(e, (move) => {
      const dx = (move.clientX - lastX) / scale;
      const dy = (move.clientY - lastY) / scale;
      [lastX, lastY] = [move.clientX, move.clientY];
      work = work.map((item) => {
        if (item.id !== el.id) return item;
        if (item.type === "text") {
          const next = { ...item, size: Math.max(12, Math.min(600, Math.round((item.size as number) * (1 + dx / Math.max(40, rect.w)) * 10) / 10)) };
          return next;
        }
        const next: Record<string, unknown> = { ...item, w: Math.max(4, Math.round(((item.wr ? item.wr * (cw / scale) : (placed.current.get(item.id)?.rect.w ?? item.w)) + dx) * 10) / 10), h: Math.max(4, Math.round(((item.hr ? item.hr * (ch / scale) : (placed.current.get(item.id)?.rect.h ?? item.h)) + dy) * 10) / 10) };
        delete next.wr;
        delete next.hr;
        delete next.fitW;
        delete next.fitH;
        return next as DesignElement;
      });
      setElements(work);
    });
  };

  // --- adding and removing
  const freshId = (type: string) => {
    let n = elements.length + 1;
    while (elements.some((e) => e.id === `${type}${n}`)) n++;
    return `${type}${n}`;
  };
  const add = (type: "rect" | "ellipse" | "line" | "text") => {
    const base = { ax: 0.5, ay: 0.5, px: 0.5, py: 0.5, dx: 0, dy: 0, alpha: 1, anim: { kind: "fade", delay: 0.2, dur: 0.5 } };
    const el: Record<string, unknown> =
      type === "text"
        ? { ...base, id: freshId(type), type, name: "Text", text: "Neuer Text", font: "heading", size: 72, color: "@text", align: "center", w: 0, h: 0, shadow: true }
        : type === "line"
          ? { ...base, id: freshId(type), type, name: "Linie", w: 400, h: 8, fill: "@accent" }
          : { ...base, id: freshId(type), type, name: type === "rect" ? "Rechteck" : "Kreis", w: 320, h: type === "rect" ? 140 : 320, fill: "@accent", radius: type === "rect" ? draft.radius : 0 };
    setElements([...elements, el as unknown as DesignElement]);
    setSelected(el.id as string);
    setTab("elements");
  };
  const remove = (id: string) => {
    const gone = elements.find((e) => e.id === id);
    setElements(
      elements
        .filter((e) => e.id !== id)
        .map((e) => {
          const next: Record<string, unknown> = { ...e };
          if (e.parent === id) next.parent = gone?.parent;
          for (const key of ["fitW", "fitH"] as const) {
            const fit = e[key];
            if (fit) {
              const to = fit.to.filter((t) => t !== id);
              if (to.length) next[key] = { ...fit, to };
              else delete next[key];
            }
          }
          return next as DesignElement;
        }),
    );
    setSelected(null);
  };
  const move = (id: string, by: number) => {
    const i = elements.findIndex((e) => e.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= elements.length) return;
    const next = [...elements];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setElements(next);
  };
  const resetKind = () =>
    setDraft((d) => {
      const layouts = { ...d.layouts };
      delete layouts[kind];
      return { ...d, layouts };
    });

  // --- own designs
  const saveAs = async () => {
    const name = await ask("Design speichern", { text: "Unter diesem Namen steht es später im Menü Video Design bereit.", value: draft.name, ok: "Speichern", placeholder: "Name" });
    if (!name) return;
    const copy: Design = { ...structuredClone(draft), id: `eigen-${Date.now().toString(36)}`, name };
    const list = [...own, copy];
    saveOwn(list);
    setOwn(list);
    setDraft(copy);
  };
  const forget = async (design: Design) => {
    if (!(await confirm(`„${design.name}“ löschen?`, { text: "Das gespeicherte Design verschwindet aus der Liste. Videos, die es benutzen, behalten ihr Aussehen.", ok: "Löschen", danger: true }))) return;
    const list = own.filter((d) => d.id !== design.id);
    saveOwn(list);
    setOwn(list);
  };

  const apply = async () => {
    await run({ cmd: "set_design", design: draft.id === PRESETS[0]!.id && JSON.stringify(draft) === JSON.stringify(PRESETS[0]) ? null : draft });
    close();
  };

  const selectedRect = selected ? placed.current.get(selected)?.rect : undefined;
  const showBox = selectedRect && Number.isFinite(selectedRect.x) && selectedRect.w > 0;

  return (
    <Dialog title="Video Design" close={close} wide>
      <div className="design-dialog">
        <aside className="design-list">
          <div className="heading">Designs</div>
          {PRESETS.map((d) => (
            <button type="button" key={d.id} className={draft.id === d.id ? "design-card active" : "design-card"} onClick={() => pick(d)}>
              <Swatches design={d} />
              <span>{d.name}</span>
            </button>
          ))}
          {own.length > 0 && <div className="heading">Eigene</div>}
          {own.map((d) => (
            <button
              type="button"
              key={d.id}
              className={draft.id === d.id ? "design-card active" : "design-card"}
              onClick={() => pick(d)}
              onContextMenu={(e) => contextMenu(e, [{ label: "Löschen", danger: true, run: () => void forget(d) }])}
            >
              <Swatches design={d} />
              <span>{d.name}</span>
            </button>
          ))}
        </aside>

        <section className="design-stage" ref={stage}>
          <div className="row design-kinds">
            {KINDS.map((k) => (
              <button type="button" key={k.id} className={kind === k.id ? "chip active" : "chip"} onClick={() => choose(k.id)}>
                {k.label}
                {edited(k.id) && <i className="dot" data-tip="Hier habe ich Teile verändert" />}
              </button>
            ))}
          </div>
          <div className="design-canvas" style={{ width: cw, height: ch }} onPointerDown={down}>
            <canvas ref={canvas} width={cw} height={ch} />
            {showBox && selectedRect && current && (
              <div className="design-box" style={{ left: selectedRect.x * scale, top: selectedRect.y * scale, width: selectedRect.w * scale, height: selectedRect.h * scale }}>
                <i className="grip" onPointerDown={(e) => resize(e, current, selectedRect)} data-tip={current.type === "text" ? "Ziehen: Schrift größer oder kleiner" : "Ziehen: Größe ändern"} />
              </div>
            )}
          </div>
          <label className="design-time">
            <span>Zeitpunkt</span>
            <input type="range" min={0} max={duration} step={0.05} value={time} onChange={(e) => setTime(Number(e.target.value))} />
            <span className="num">{time.toFixed(1)} s</span>
          </label>
          <p className="hint">Klicke ein Teil im Bild an und ziehe es. Die Bauchbinde, der Titel und die anderen Grafiken im Video richten sich danach.</p>
        </section>

        <section className="design-side">
          <Segmented value={tab} onChange={setTab} options={[{ value: "design", label: "Design" }, { value: "elements", label: "Teile dieser Grafik" }]} />
          {tab === "design" ? (
            <Tokens draft={draft} change={change} />
          ) : (
            <Elements
              elements={elements}
              selected={selected}
              current={current}
              pick={setSelected}
              add={add}
              remove={remove}
              move={move}
              patch={patchElement}
              reset={resetKind}
              edited={edited(kind)}
              draft={draft}
            />
          )}
        </section>
      </div>
      <div className="row between">
        <button type="button" onClick={() => void saveAs()}>
          Als eigenes Design speichern …
        </button>
        <div className="row">
          <button type="button" onClick={close}>
            Abbrechen
          </button>
          <button type="button" className="primary" onClick={() => void apply()}>
            Übernehmen
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Swatches({ design }: { design: Design }) {
  const { bg, accent, accent2, text } = design.colors;
  return (
    <span className="swatches" style={{ background: bg }}>
      <i style={{ background: accent }} />
      <i style={{ background: accent2 }} />
      <i style={{ background: text }} />
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <span>{label}</span>
      {children}
    </div>
  );
}

function Tokens({ draft, change }: { draft: Design; change: (patch: Partial<Design>) => void }) {
  return (
    <div className="design-form">
      <Field label="Name">
        <input value={draft.name} maxLength={40} onChange={(e) => change({ name: e.target.value })} />
      </Field>
      <Field label="Stil der Flächen">
        <Select value={draft.style} options={STYLES.map((s) => ({ value: s.id, label: s.label, hint: s.about }))} onChange={(style) => change({ style })} />
      </Field>
      <div className="heading">Farben</div>
      <div className="design-colors">
        {COLOR_NAMES.map((c) => (
          <label key={c.id}>
            <ColorPicker value={draft.colors[c.id]} commit={(v) => change({ colors: { ...draft.colors, [c.id]: v } })} nested />
            <span>{c.label}</span>
          </label>
        ))}
      </div>
      <div className="heading">Schriften</div>
      <Field label="Überschriften">
        <Select value={draft.fonts.heading} options={FONT_OPTIONS} onChange={(heading) => change({ fonts: { ...draft.fonts, heading } })} />
      </Field>
      <Field label="Texte">
        <Select value={draft.fonts.body} options={FONT_OPTIONS} onChange={(body) => change({ fonts: { ...draft.fonts, body } })} />
      </Field>
      <Field label="Stärke der Überschriften">
        <Select
          value={draft.weight}
          options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))}
          onChange={(weight) => change({ weight })}
        />
      </Field>
      <Toggle on={draft.upper} onChange={(upper) => change({ upper })} label="Überschriften in Großbuchstaben" />
      <div className="heading">Form und Bewegung</div>
      <Field label="Rundung">
        <Slider value={draft.radius} min={0} max={60} step={1} commit={(radius) => change({ radius })} />
      </Field>
      <Field label="Bewegung">
        <Segmented
          value={draft.motion.style}
          onChange={(style) => change({ motion: { ...draft.motion, style } })}
          options={[{ value: "weich", label: "Weich" }, { value: "schnell", label: "Schnell" }, { value: "federnd", label: "Federnd" }, { value: "linear", label: "Gleich" }]}
        />
      </Field>
      <Field label="Tempo">
        <Slider value={draft.motion.speed} min={0.5} max={2} step={0.05} unit="×" commit={(speed) => change({ motion: { ...draft.motion, speed } })} reset={1} />
      </Field>
      <p className="hint">Farben, Schriften und Rundung gelten für alle Grafiken. Teile, die du im Bild verschoben oder verändert hast, bleiben dabei, wie sie sind.</p>
    </div>
  );
}

function ColorField({ value, onChange, none }: { value: unknown; onChange: (v: string | null) => void; none?: boolean }) {
  const text = typeof value === "string" ? value : null;
  const isToken = text?.startsWith("@") ?? false;
  const options = [...(none ? [{ value: "none", label: "Keine" }] : []), ...TOKEN_COLORS, { value: "custom", label: "Eigene Farbe" }];
  return (
    <div className="row">
      <Select
        value={text === null ? "none" : isToken ? text : "custom"}
        options={options}
        nested
        onChange={(v) => onChange(v === "none" ? null : v === "custom" ? (text && !isToken ? text : "#ffffff") : v)}
      />
      {text && !isToken && <ColorPicker value={text} commit={onChange} nested />}
    </div>
  );
}

function Num({ value, onChange, step = 1 }: { value: number; onChange: (v: number) => void; step?: number }) {
  return <input type="number" className="num-input" value={Math.round(value * 100) / 100} step={step} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(e.target.valueAsNumber)} />;
}

function Elements(props: {
  elements: DesignElement[];
  selected: string | null;
  current: DesignElement | null;
  pick: (id: string | null) => void;
  add: (type: "rect" | "ellipse" | "line" | "text") => void;
  remove: (id: string) => void;
  move: (id: string, by: number) => void;
  patch: (id: string, patch: Record<string, unknown>) => void;
  reset: () => void;
  edited: boolean;
  draft: Design;
}) {
  const { elements, current, patch } = props;
  const set = (patchValues: Record<string, unknown>) => current && patch(current.id, patchValues);
  const anim = current?.anim ?? { kind: "fade" as const };
  const shape = current && ["rect", "ellipse", "line"].includes(current.type);
  return (
    <div className="design-form">
      <div className="design-elements">
        {elements.map((el) => (
          <button type="button" key={el.id} className={el.id === props.selected ? "active" : ""} onClick={() => props.pick(el.id)}>
            <span>{el.name ?? TYPE_NAMES[el.type] ?? el.type}</span>
            <small>{TYPE_NAMES[el.type]}</small>
          </button>
        ))}
      </div>
      <div className="row">
        <button type="button" onClick={() => props.add("text")}><Plus size={14} /> Text</button>
        <button type="button" onClick={() => props.add("rect")}><Plus size={14} /> Rechteck</button>
        <button type="button" onClick={() => props.add("ellipse")}><Plus size={14} /> Kreis</button>
        <button type="button" onClick={() => props.add("line")}><Plus size={14} /> Linie</button>
      </div>
      {props.edited && (
        <button type="button" onClick={props.reset}>
          Diese Grafik zurücksetzen
        </button>
      )}
      {current ? (
        <>
          <div className="heading">{TYPE_NAMES[current.type]}</div>
          <Field label="Name">
            <input value={current.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          {current.type === "text" && (
            <>
              <Field label="Text">
                <input value={String(current.text ?? "")} onChange={(e) => set({ text: e.target.value })} />
              </Field>
              <p className="hint">In geschweiften Klammern steht ein Feld der Grafik, zum Beispiel {"{name}"}.</p>
              <Field label="Schrift">
                <Select value={String(current.font ?? "heading")} options={ELEMENT_FONTS} onChange={(font) => set({ font })} />
              </Field>
              <Field label="Größe">
                <Slider value={Number(current.size ?? 60)} min={12} max={400} step={1} commit={(size) => set({ size })} />
              </Field>
              <Field label="Stärke">
                <Select value={Number(current.weight ?? props.draft.weight)} options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))} onChange={(weight) => set({ weight })} />
              </Field>
              <Field label="Ausrichtung">
                <Segmented value={String(current.align ?? "left")} onChange={(align) => set({ align })} options={[{ value: "left", label: "Links" }, { value: "center", label: "Mitte" }, { value: "right", label: "Rechts" }]} />
              </Field>
              <Field label="Farbe">
                <ColorField value={current.color} onChange={(color) => set({ color })} />
              </Field>
              <Toggle on={Boolean(current.shadow)} onChange={(shadow) => set({ shadow })} label="Schatten" />
              <Field label="Buchstabenabstand">
                <Slider value={Number(current.spacing ?? 0)} min={-5} max={30} step={0.5} commit={(spacing) => set({ spacing })} />
              </Field>
            </>
          )}
          {shape && (
            <>
              <Field label="Füllung">
                <ColorField value={current.fill} none onChange={(fill) => set({ fill })} />
              </Field>
              {current.type === "rect" && (
                <Field label="Rundung">
                  <Slider value={Number(current.radius ?? 0)} min={0} max={80} step={1} commit={(radius) => set({ radius })} />
                </Field>
              )}
              {current.type !== "line" && (
                <>
                  <Field label="Rand">
                    <ColorField value={current.stroke} none onChange={(stroke) => set({ stroke })} />
                  </Field>
                  {current.stroke && (
                    <Field label="Randdicke">
                      <Slider value={Number(current.strokeW ?? 3)} min={1} max={20} step={1} commit={(strokeW) => set({ strokeW })} />
                    </Field>
                  )}
                </>
              )}
            </>
          )}
          {current.type === "bullets" && (
            <>
              <Field label="Textfarbe"><ColorField value={current.color} onChange={(color) => set({ color })} /></Field>
              <Field label="Punkte"><ColorField value={current.dot} onChange={(dot) => set({ dot })} /></Field>
              <Field label="Größe"><Slider value={Number(current.size ?? 46)} min={20} max={90} step={1} commit={(size) => set({ size, lineH: Math.round(size * 1.3) })} /></Field>
            </>
          )}
          {current.type === "chart" && (
            <>
              <Field label="Balken"><ColorField value={current.barColor} onChange={(barColor) => set({ barColor })} /></Field>
              <Field label="Höchster Balken"><ColorField value={current.topColor} onChange={(topColor) => set({ topColor })} /></Field>
              <Field label="Zahlen"><ColorField value={current.labelColor} onChange={(labelColor) => set({ labelColor, nameColor: labelColor })} /></Field>
              <Field label="Rundung"><Slider value={Number(current.radius ?? 0)} min={0} max={60} step={1} commit={(radius) => set({ radius })} /></Field>
            </>
          )}
          {current.type === "spoken" && (
            <>
              <Field label="Markierung"><ColorField value={current.highlight} onChange={(highlight) => set({ highlight })} /></Field>
              <Field label="Textfarbe"><ColorField value={current.color} onChange={(color) => set({ color })} /></Field>
              <Field label="Rand"><ColorField value={current.outline} onChange={(outline) => set({ outline })} /></Field>
              <Field label="Rundung"><Slider value={Number(current.radius ?? 24)} min={0} max={40} step={1} commit={(radius) => set({ radius })} /></Field>
            </>
          )}
          {current.type === "ring" && <Field label="Farbe"><ColorField value={current.color} onChange={(color) => set({ color })} /></Field>}
          {current.type === "tag" && (
            <>
              <Field label="Fläche"><ColorField value={current.fill} onChange={(fill) => set({ fill })} /></Field>
              <Field label="Text"><ColorField value={current.color} onChange={(color) => set({ color })} /></Field>
              <Field label="Rundung"><Slider value={Number(current.radius ?? 22)} min={0} max={44} step={1} commit={(radius) => set({ radius })} /></Field>
            </>
          )}
          {current.type !== "ring" && current.type !== "tag" && current.type !== "spoken" && (
            <>
              <div className="heading">Platz</div>
              <div className="design-pos">
                <label>Rechts<Num value={current.dx || 0} onChange={(dx) => set({ dx })} /></label>
                <label>Runter<Num value={current.dy || 0} onChange={(dy) => set({ dy })} /></label>
                {current.type !== "text" && (
                  <>
                    <label>Breite<Num value={current.wr ? 0 : current.w || 0} onChange={(w) => { const next: Record<string, unknown> = { w }; set({ ...next, wr: undefined, fitW: undefined }); }} /></label>
                    <label>Höhe<Num value={current.hr ? 0 : current.h || 0} onChange={(h) => set({ h, hr: undefined, fitH: undefined })} /></label>
                  </>
                )}
              </div>
            </>
          )}
          <Field label="Deckkraft">
            <Slider value={current.alpha ?? 1} min={0} max={1} step={0.05} factor={100} unit=" %" commit={(alpha) => set({ alpha })} reset={1} />
          </Field>
          <div className="heading">Bewegung</div>
          <Field label="Erscheint">
            <Select value={anim.kind} options={ANIMS} onChange={(kind) => set({ anim: { ...anim, kind } })} />
          </Field>
          <Field label="Nach">
            <Slider value={anim.delay ?? 0} min={0} max={3} step={0.05} unit=" s" commit={(delay) => set({ anim: { ...anim, delay } })} />
          </Field>
          <Field label="Dauer">
            <Slider value={anim.dur ?? 0.5} min={0.1} max={2} step={0.05} unit=" s" commit={(dur) => set({ anim: { ...anim, dur } })} />
          </Field>
          <div className="row">
            <button type="button" onClick={() => props.move(current.id, 1)}>Nach vorn</button>
            <button type="button" onClick={() => props.move(current.id, -1)}>Nach hinten</button>
            <button type="button" className="danger" onClick={() => props.remove(current.id)}>
              <Trash size={14} /> Entfernen
            </button>
          </div>
        </>
      ) : (
        <p className="hint">Wähle ein Teil in der Liste oder klicke es im Bild an. Mit „Text“, „Rechteck“, „Kreis“ und „Linie“ fügst du neue hinzu.</p>
      )}
    </div>
  );
}
