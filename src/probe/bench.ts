/** Measures on the current machine what preview and export can really do. */
import { Compositor } from "../engine/compositor";
import { demoScenes } from "../engine/demoScenes";
import { byId, TRANSITIONS } from "../engine/transitions";
import { decodeSpeed, encodeMp4, openClip, type Clip } from "./media";

export interface BenchRow {
  label: string;
  value: string;
  /** Whether the value is good enough for 30 fps editing. */
  ok: boolean;
}

export interface BenchResult {
  gpu: string;
  rows: BenchRow[];
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Plays two clips through every transition and returns render cost per frame. */
async function renderCost(clips: [Clip, Clip], width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const compositor = new Compositor(canvas);
  const results: { name: string; ms: number }[] = [];
  for (const transition of TRANSITIONS) {
    compositor.prepare(transition);
    const times: number[] = [];
    for (let i = 0; i < 24; i++) {
      await nextFrame();
      const start = performance.now();
      compositor.render(transition, clips[0].picture(), clips[1].picture(), 0.2 + (i / 24) * 0.6);
      compositor.finish();
      times.push(performance.now() - start);
    }
    results.push({ name: transition.name, ms: median(times) });
  }
  return { results, gpu: compositor.gpuName() };
}

/** Frames per second the screen actually gets while both clips play. */
async function playbackRate(clips: [Clip, Clip], width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const compositor = new Compositor(canvas);
  const transition = byId("reissschwenk");
  compositor.prepare(transition);
  const dropped = () => clips.reduce((n, c) => n + c.video.getVideoPlaybackQuality().droppedVideoFrames, 0);
  const droppedBefore = dropped();
  let frames = 0;
  const start = await nextFrame();
  let now = start;
  while (now - start < 4000) {
    compositor.render(transition, clips[0].picture(), clips[1].picture(), ((now - start) % 1000) / 1000);
    compositor.finish();
    frames++;
    now = await nextFrame();
  }
  return { fps: frames / ((now - start) / 1000), dropped: dropped() - droppedBefore };
}

export async function runBench(step: (message: string) => void): Promise<BenchResult> {
  const rows: BenchRow[] = [];
  let gpu = "";

  for (const [label, height] of [["Proxy 540p", 540], ["Original 1080p", 1080]] as const) {
    const width = (height * 16) / 9;
    const urls = ["a", "b"].map((n) => `/testmedia/${n}-${height}.mp4`);

    step(`${label}: Dekodieren`);
    const blobs = await Promise.all(
      urls.map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url} fehlt. Erst "npm run testmedia" ausführen.`);
        return response.blob();
      }),
    );
    const speeds = await Promise.all(blobs.map(decodeSpeed));
    const slowest = Math.min(...speeds);
    rows.push({ label: `${label}: zwei Videos gleichzeitig dekodieren`, value: `${slowest.toFixed(0)} Bilder/s je Video`, ok: slowest >= 45 });

    const clips = (await Promise.all(urls.map((u, i) => openClip(u, `Test ${i + 1}`)))) as [Clip, Clip];

    step(`${label}: Abspielen`);
    const play = await playbackRate(clips, width, height);
    rows.push({ label: `${label}: Übergang beim Abspielen`, value: `${play.fps.toFixed(0)} Bilder/s, ${play.dropped} ausgelassen`, ok: play.fps >= 28 });

    step(`${label}: alle Übergänge`);
    const cost = await renderCost(clips, width, height);
    gpu = cost.gpu;
    for (const r of cost.results) {
      rows.push({ label: `${label}: ${r.name}`, value: `${r.ms.toFixed(1)} ms je Bild`, ok: r.ms <= 33 });
    }
    clips.forEach((c) => c.dispose());
  }

  step("Export 1080p");
  const canvas = new OffscreenCanvas(1920, 1080);
  const compositor = new Compositor(canvas);
  const [from, to] = demoScenes();
  const transition = byId("zoom-punch");
  const { fps } = await encodeMp4(canvas, 90, 30, (i) => {
    compositor.render(transition, from(i / 30), to(i / 30), i / 89);
  });
  rows.push({ label: "Export 1080p30 mit Übergang", value: `${fps.toFixed(0)} Bilder/s (${(fps / 30).toFixed(1)}× Echtzeit)`, ok: fps >= 15 });

  return { gpu, rows };
}
