/** Tools for the selected clip, tucked into dropdowns. */
import { run } from "../core";
import type { GraphicInfo } from "../engine/graphics";
import { TRANSITIONS } from "../engine/transitions";
import type { Clip, Media } from "../types";
import { Dropdown } from "./Menu";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show?: (v: number) => string;
  commit: (v: number) => void;
}

/** Changes are sent on release, so one drag is one undo step. */
function Slider({ label, value, min, max, step, show = (v) => v.toFixed(2), commit }: SliderProps) {
  const done = (e: React.SyntheticEvent<HTMLInputElement>) => {
    const next = Number(e.currentTarget.value);
    if (Math.abs(next - value) > 1e-6) commit(next);
  };
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        key={value}
        type="range"
        min={min}
        max={max}
        step={step}
        defaultValue={value}
        onInput={(e) => {
          e.currentTarget.nextElementSibling!.textContent = show(Number(e.currentTarget.value));
        }}
        onPointerUp={done}
        onKeyUp={done}
      />
      <output>{show(value)}</output>
    </label>
  );
}

const percent = (v: number) => `${Math.round(v * 100)} %`;
const seconds = (v: number) => `${v.toFixed(1)} s`;

/** One input per parameter of a graphic; sent when the field is left or Enter pressed. */
function Params({ clip, info, set }: { clip: Clip; info: GraphicInfo; set: (params: Record<string, string | number>) => void }) {
  return Object.entries(info.params).map(([key, fallback]) => {
    const value = clip.params[key] ?? fallback;
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    const commit = (text: string) => {
      const next = typeof fallback === "number" ? Number(text.replace(",", ".")) : text;
      if (next !== value && !Number.isNaN(next)) set({ [key]: next });
    };
    const color = typeof fallback === "string" && /^#[0-9a-f]{6}$/i.test(fallback);
    return (
      <label className="field" key={`${clip.id}:${key}:${value}`}>
        <span>{label}</span>
        {color ? (
          <input type="color" defaultValue={String(value)} onBlur={(e) => commit(e.target.value)} />
        ) : (
          <input
            type={typeof fallback === "number" ? "number" : "text"}
            step={typeof fallback === "number" && Math.abs(fallback) <= 1 ? 0.05 : 1}
            defaultValue={String(value)}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget.value)}
          />
        )}
      </label>
    );
  });
}

export function Inspector({ clip, media, info, fps }: { clip: Clip; media: Media | undefined; info: GraphicInfo | undefined; fps: number }) {
  const set = (props: Record<string, unknown>) => void run({ cmd: "set_clip", clip: clip.id, ...props });
  const transition = (id: string | null, duration?: number) =>
    void run({ cmd: "set_transition", clip: clip.id, transition: id, duration });
  const picture = media?.kind !== "audio";
  const current = TRANSITIONS.find((t) => t.id === clip.transition?.id);

  return (
    <div className="inspector">
      <span className="clip-name" title={media?.path}>{info?.name ?? media?.name ?? clip.media}</span>
      {info && (
        <Dropdown label="Inhalt" className="primary">
          {() => <Params clip={clip} info={info} set={(params) => set({ params })} />}
        </Dropdown>
      )}
      {media?.hasAudio && (
        <Dropdown label="Ton">
          {() => (
            <>
              <Slider label="Lautstärke" value={clip.volume} min={0} max={2} step={0.05} show={percent} commit={(volume) => set({ volume })} />
              <Slider label="Einblenden" value={clip.fadeIn / fps} min={0} max={5} step={0.1} show={seconds} commit={(fade_in) => set({ fade_in })} />
              <Slider label="Ausblenden" value={clip.fadeOut / fps} min={0} max={5} step={0.1} show={seconds} commit={(fade_out) => set({ fade_out })} />
            </>
          )}
        </Dropdown>
      )}
      {picture && (
        <Dropdown label="Bild">
          {() => (
            <>
              <Slider label="Größe" value={clip.scale} min={0.1} max={4} step={0.01} show={percent} commit={(scale) => set({ scale })} />
              <Slider label="Links / rechts" value={clip.x} min={-1} max={1} step={0.01} show={percent} commit={(x) => set({ x })} />
              <Slider label="Hoch / runter" value={clip.y} min={-1} max={1} step={0.01} show={percent} commit={(y) => set({ y })} />
              <Slider label="Drehung" value={clip.rotation} min={-180} max={180} step={1} show={(v) => `${v}°`} commit={(rotation) => set({ rotation })} />
              <Slider label="Deckkraft" value={clip.opacity} min={0} max={1} step={0.01} show={percent} commit={(opacity) => set({ opacity })} />
              <div className="row">
                <button className={clip.fit === "cover" ? "chip active" : "chip"} onClick={() => set({ fit: "cover" })}>Bild füllen</button>
                <button className={clip.fit === "contain" ? "chip active" : "chip"} onClick={() => set({ fit: "contain" })}>Ganz zeigen</button>
              </div>
            </>
          )}
        </Dropdown>
      )}
      {picture && (
        <Dropdown label="Farbe">
          {() => (
            <>
              <Slider label="Helligkeit" value={clip.brightness} min={-0.5} max={0.5} step={0.01} commit={(brightness) => set({ brightness })} />
              <Slider label="Kontrast" value={clip.contrast} min={0.5} max={1.8} step={0.01} show={percent} commit={(contrast) => set({ contrast })} />
              <Slider label="Sättigung" value={clip.saturation} min={0} max={2} step={0.01} show={percent} commit={(saturation) => set({ saturation })} />
            </>
          )}
        </Dropdown>
      )}
      {media && media.kind !== "image" && media.kind !== "graphic" && (
        <Dropdown label={clip.speed === 1 ? "Tempo" : `Tempo ${clip.speed}×`}>
          {() => (
            <div className="row">
              {[0.25, 0.5, 1, 1.5, 2, 4].map((speed) => (
                <button key={speed} className={clip.speed === speed ? "chip active" : "chip"} onClick={() => set({ speed })}>
                  {speed}×
                </button>
              ))}
            </div>
          )}
        </Dropdown>
      )}
      {picture && (
        <Dropdown label={current ? `Übergang: ${current.name}` : "Übergang"}>
          {(close) => (
            <>
              {(["ruhig", "edit"] as const).map((group) => (
                <div key={group}>
                  <div className="heading">{group === "ruhig" ? "Ruhig" : "Edit"}</div>
                  <div className="row">
                    {TRANSITIONS.filter((t) => t.group === group).map((t) => (
                      <button key={t.id} className={t.id === current?.id ? "chip active" : "chip"} onClick={() => transition(t.id)}>
                        {t.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {clip.transition && (
                <>
                  <Slider label="Länge" value={clip.transition.duration / fps} min={0.1} max={3} step={0.05} show={seconds} commit={(d) => transition(clip.transition!.id, d)} />
                  <button onClick={() => { transition(null); close(); }}>Übergang entfernen</button>
                </>
              )}
            </>
          )}
        </Dropdown>
      )}
    </div>
  );
}
