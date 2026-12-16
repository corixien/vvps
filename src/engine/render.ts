/**
 * Frame exact rendering with WebCodecs, for the export and for the stills that
 * Claude looks at. Uses the same compositor as the preview.
 */
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ALL_FORMATS,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  UrlSource,
  VideoSampleSink,
  type VideoSample,
} from "mediabunny";
import type { ExportPlan, Media, Project } from "../types";
import { drawCaption, shownCaptions, type Shown } from "./captions";
import { Compositor, type DrawLayer, type Picture, type Source } from "./compositor";
import type { Design } from "./design";
import { graphicFor } from "./graphics";
import { loadLuts } from "./luts";
import { layersAt, viewsOf, type Layer, type View } from "./timeline";

type Quality = "full" | "preview";

interface Video {
  input: Input;
  sink: VideoSampleSink;
  /** Some files do not start at zero. */
  first: number;
}

async function openVideo(media: Media, quality: Quality): Promise<Video> {
  const file = media[quality];
  if (!file) throw new Error(`${media.name} ist noch nicht vorbereitet`);
  const input = new Input({ source: new UrlSource(convertFileSrc(file)), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error(`${media.name}: keine Videospur`);
  return { input, sink: new VideoSampleSink(track), first: await track.getFirstTimestamp() };
}

async function openImage(media: Media): Promise<Picture> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = convertFileSrc(media.full ?? media.path);
  await image.decode();
  return { image, width: image.naturalWidth, height: image.naturalHeight };
}

/** Draws subtitles into their own picture, to lie on top of everything. */
class Captions {
  private list: Shown[];
  private canvas: OffscreenCanvas;

  constructor(
    private project: Project,
    width: number,
    height: number,
  ) {
    this.list = shownCaptions(project);
    this.canvas = new OffscreenCanvas(width, height);
  }

  layer(time: number): DrawLayer[] {
    const found = this.list.filter((c) => c.from <= time && time < c.to).pop();
    if (!found) return [];
    const { width, height } = this.canvas;
    drawCaption(this.canvas.getContext("2d")!, found, this.project.captionStyle, time);
    const look = { fit: "contain" as const, scale: 1, x: 0, y: 0, rotation: 0, brightness: 0, contrast: 1, saturation: 1, crop: [0, 0, 0, 0] as [number, number, number, number], alpha: 1 };
    return [{ kind: "clip", source: { picture: { image: this.canvas, width, height }, look } }];
  }
}

/** Turns layers into drawable layers, then closes the decoded frames. */
async function draw(
  compositor: Compositor,
  layers: Layer[],
  time: number,
  picture: (view: View) => Promise<Picture | null>,
  captions: Captions | null,
) {
  await Promise.all(loadLuts(layers));
  const pictures = new Map<View, Picture | null>();
  for (const view of layers.flatMap(viewsOf)) pictures.set(view, view.media.kind === "adjustment" ? null : await picture(view));
  const source = (view: View | null): Source | null => {
    const found = view && pictures.get(view);
    return view && found ? { picture: found, look: view.look, effects: view.effects, blend: view.blend } : null;
  };
  const drawn: DrawLayer[] = layers.flatMap((layer): DrawLayer[] => {
    if (layer.kind === "transition") {
      const { id, progress } = layer;
      return [{ kind: "transition", id, progress, from: source(layer.from), to: source(layer.to) }];
    }
    if (layer.kind === "adjust") {
      const { look, effects, blend } = layer.view;
      return [{ kind: "adjust", look, effects, blend }];
    }
    const s = source(layer.view);
    return s ? [{ kind: "clip", source: s }] : [];
  });
  compositor.render([...drawn, ...(captions?.layer(time) ?? [])], time);
  for (const found of pictures.values()) {
    if (found?.image instanceof VideoFrame || found?.image instanceof ImageBitmap) found.image.close();
  }
}

async function drawGraphic(view: View, width: number, height: number, design?: Design): Promise<Picture> {
  const { time: t, duration } = view;
  const image = await graphicFor(view.media).render({ t, duration, params: view.clip.params, width, height, design });
  return { image, width, height };
}

function toPicture(sample: VideoSample | null): Picture | null {
  if (!sample) return null;
  const frame = sample.toVideoFrame();
  sample.close();
  return { image: frame, width: frame.displayWidth, height: frame.displayHeight };
}

// All stills share one canvas: every new one would cost a WebGL context, and
// after about sixteen the browser takes away the one of the preview.
let still: { canvas: OffscreenCanvas; compositor: Compositor } | null = null;
let waiting: Promise<unknown> = Promise.resolve();

/** One frame of the timeline as JPEG, at most `size` pixels on the long side. */
export function renderStill(project: Project, seconds: number, size = 960): Promise<Blob> {
  // One after the other, so nobody draws over a picture that is being read.
  const next = waiting.then(() => drawStill(project, seconds, size));
  waiting = next.catch(() => {});
  return next;
}

async function drawStill(project: Project, seconds: number, size: number): Promise<Blob> {
  const factor = Math.min(1, size / Math.max(project.width, project.height));
  if (!still) {
    const fresh = new OffscreenCanvas(2, 2);
    still = { canvas: fresh, compositor: new Compositor(fresh) };
  }
  const { canvas, compositor } = still;
  canvas.width = Math.round(project.width * factor);
  canvas.height = Math.round(project.height * factor);
  const videos = new Map<string, Video>();
  const captions = project.captionStyle.visible ? new Captions(project, canvas.width, canvas.height) : null;
  const picture = async (view: View) => {
    if (view.media.kind === "image") return openImage(view.media);
    if (view.media.kind === "graphic") return drawGraphic(view, canvas.width, canvas.height, project.design);
    let video = videos.get(view.media.id);
    if (!video) {
      video = await openVideo(view.media, size > 960 ? "full" : "preview");
      videos.set(view.media.id, video);
    }
    return toPicture(await video.sink.getSample(video.first + view.time));
  };
  try {
    await draw(compositor, layersAt(project, seconds * project.fps), seconds, picture, captions);
    return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  } finally {
    for (const video of videos.values()) video.input.dispose();
  }
}

/** Renders the silent picture as MP4 and hands it over in chunks. */
export async function renderVideo(
  project: Project,
  plan: ExportPlan,
  write: (position: number, data: Uint8Array) => Promise<void>,
  progress: (done: number) => Promise<void>,
) {
  const fps = plan.fps;
  const frames = Math.max(1, Math.round((plan.to - plan.from) * fps));
  const canvas = new OffscreenCanvas(plan.renderWidth, plan.renderHeight);
  const compositor = new Compositor(canvas);
  const captions = plan.burnCaptions ? new Captions(project, canvas.width, canvas.height) : null;
  // Position on the timeline of the n-th exported frame, in timeline frames.
  const at = (n: number) => (plan.from + n / fps) * project.fps + 1e-6;

  // Ask each clip's decoder for all its frames at once: it then decodes in one pass.
  const times = new Map<string, { media: Media; list: number[] }>();
  for (let n = 0; n < frames; n++) {
    for (const view of layersAt(project, at(n)).flatMap(viewsOf)) {
      if (view.media.kind !== "video") continue;
      let entry = times.get(view.clip.id);
      if (!entry) times.set(view.clip.id, (entry = { media: view.media, list: [] }));
      entry.list.push(view.time);
    }
  }
  // Decoders are scarce, so each one is closed after its clip's last frame.
  type Stream = { video: Video; samples: AsyncGenerator<VideoSample | null>; left: number };
  const streams = new Map<string, Stream>();
  const close = async (id: string) => {
    const stream = streams.get(id);
    if (!stream) return;
    streams.delete(id);
    await stream.samples.return(undefined);
    stream.video.input.dispose();
  };
  const images = new Map<string, Picture>();

  const picture = async (view: View) => {
    if (view.media.kind === "graphic") return drawGraphic(view, canvas.width, canvas.height, project.design);
    if (view.media.kind === "image") {
      let image = images.get(view.media.id);
      if (!image) images.set(view.media.id, (image = await openImage(view.media)));
      return image;
    }
    let stream = streams.get(view.clip.id);
    if (!stream) {
      const { media, list } = times.get(view.clip.id)!;
      const video = await openVideo(media, "full");
      const samples = video.sink.samplesAtTimestamps(list.map((t) => video.first + t));
      stream = { video, samples, left: list.length };
      streams.set(view.clip.id, stream);
    }
    const next = await stream.samples.next();
    const found = toPicture(next.done ? null : next.value);
    if (--stream.left === 0) await close(view.clip.id);
    return found;
  };

  const target = new StreamTarget(
    new WritableStream({ write: (chunk) => write(chunk.position, chunk.data) }),
    { chunked: true, chunkSize: 4 * 1024 * 1024 },
  );
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const source = new CanvasSource(canvas, {
    codec: "avc",
    bitrate: plan.bitrate,
    hardwareAcceleration: "prefer-hardware",
  });
  output.addVideoTrack(source, { frameRate: fps });
  try {
    await output.start();
    for (let n = 0; n < frames; n++) {
      await draw(compositor, layersAt(project, at(n)), plan.from + n / fps, picture, captions);
      await source.add(n / fps, 1 / fps);
      if (n % 10 === 0) await progress(n / frames);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    for (const id of [...streams.keys()]) await close(id);
    compositor.dispose();
  }
}

/** A graphic on its own over grey, at `seconds` of a four second clip. */
export async function renderGraphic(project: Project, media: Media, seconds = 2): Promise<Blob> {
  const factor = 960 / Math.max(project.width, project.height);
  const width = Math.round(project.width * factor);
  const height = Math.round(project.height * factor);
  const bitmap = await graphicFor(media).render({ t: seconds, duration: 4, params: {}, width, height, design: project.design });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4a5568";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
}
