import { useEffect, useRef, useState } from "react";
import { Compositor, type Picture } from "./engine/compositor";
import { demoScenes } from "./engine/demoScenes";
import { byId, TRANSITIONS, type TransitionGroup } from "./engine/transitions";
import { runBench, type BenchResult } from "./probe/bench";
import { autotest, done, save } from "./probe/host";
import { openClip, type Clip } from "./probe/media";
import { renderContactSheet, renderReel } from "./probe/showcase";

const HOLD = 0.8;
const GROUPS: [TransitionGroup, string][] = [
  ["ruhig", "Ruhig"],
  ["edit", "Edit"],
];

type Theme = "light" | "dark";

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState<Theme>(() => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [selected, setSelected] = useState("reissschwenk");
  const [speed, setSpeed] = useState(1);
  const [clips, setClips] = useState<(Clip | null)[]>([null, null]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [bench, setBench] = useState<BenchResult | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Preview loop: hold, transition, hold, then the other way round.
  useEffect(() => {
    if (busy || !canvas.current) return;
    const compositor = new Compositor(canvas.current);
    const transition = byId(selected);
    const scenes = demoScenes();
    const duration = transition.duration / speed;
    const cycle = HOLD + duration;
    let handle = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const t = Math.max(0, now - start) / 1000;
      const turn = Math.floor(t / cycle) % 2;
      const picture = (i: number): Picture | null => {
        const clip = clips[i];
        if (!clip) return scenes[i]!(t);
        return clip.video.readyState >= 2 ? clip.picture() : null;
      };
      const from = picture(turn);
      const to = picture(1 - turn);
      if (from && to) compositor.render(transition, from, to, ((t % cycle) - HOLD) / duration);
      handle = requestAnimationFrame(draw);
    };
    handle = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(handle);
  }, [selected, speed, clips, busy]);

  async function pickClip(slot: number, file: File | undefined) {
    if (!file) return;
    try {
      const clip = await openClip(URL.createObjectURL(file), file.name);
      setClips((old) => {
        old[slot]?.dispose();
        return old.map((c, i) => (i === slot ? clip : c));
      });
      setStatus("");
    } catch (error) {
      setStatus(String(error));
    }
  }

  async function task(run: () => Promise<void>) {
    setBusy(true);
    try {
      await run();
    } catch (error) {
      setStatus(String(error));
      throw error;
    } finally {
      setBusy(false);
    }
  }

  const measure = () =>
    task(async () => {
      setBench(null);
      const result = await runBench(setStatus);
      setBench(result);
      setStatus("Messung fertig");
      await save("report.json", JSON.stringify(result, null, 2));
    });

  const reel = () =>
    task(async () => {
      const { bytes } = await renderReel((p) => setStatus(`Probe-Video: ${Math.round(p * 100)} %`));
      setStatus(await save("uebergaenge.mp4", bytes));
    });

  // Unattended run for development: measure, render, save, quit.
  useEffect(() => {
    void autotest().then(async (on) => {
      if (!on) return;
      try {
        await save("kontaktbogen.png", await renderContactSheet());
        await reel();
        await measure();
      } catch (error) {
        await save("fehler.txt", String(error instanceof Error ? error.stack : error));
      }
      await done();
    });
    // Runs once on start.
  }, []);

  return (
    <div className="app">
      <header>
        <h1>Visual Video Production Suite</h1>
        <span className="tag">Probe: Übergänge und Vorschau</span>
        <button className="ghost" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? "Hell" : "Dunkel"}
        </button>
      </header>

      <main>
        <section className="stage">
          <canvas ref={canvas} width={960} height={540} />
          <div className="bar">
            {[0, 1].map((slot) => (
              <label className="button" key={slot}>
                {clips[slot]?.name ?? `Eigenes Video ${slot + 1}`}
                <input type="file" accept="video/*" hidden onChange={(e) => void pickClip(slot, e.target.files?.[0])} />
              </label>
            ))}
            <label className="speed">
              Tempo {speed.toFixed(2)}×
              <input type="range" min="0.25" max="2" step="0.25" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
            </label>
          </div>
        </section>

        <aside>
          {GROUPS.map(([group, title]) => (
            <div key={group}>
              <h2>{title}</h2>
              <div className="chips">
                {TRANSITIONS.filter((t) => t.group === group).map((t) => (
                  <button key={t.id} className={t.id === selected ? "chip active" : "chip"} onClick={() => setSelected(t.id)}>
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => void measure()}>
              Laptop messen
            </button>
            <button disabled={busy} onClick={() => void reel()}>
              Probe-Video speichern
            </button>
            <p className="status" role="status">{status}</p>
          </div>
        </aside>

        {bench && (
          <section className="results">
            <h2>Messung</h2>
            <p>{bench.gpu}</p>
            <table>
              <tbody>
                {bench.rows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td className={row.ok ? "good" : "bad"}>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </div>
  );
}
