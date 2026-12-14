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
  QUALITY_HIGH,
  StreamTarget,
  UrlSource,
  VideoSampleSink,
  type VideoSample,
} from "mediabunny";
import { projectLength, type Media, type Project } from "../types";
import { Compositor, type DrawLayer, type Picture, type Source } from "./compositor";
import { graphicFor } from "./graphics";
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

/** Turns layers into drawable layers, then closes the decoded frames. */
async function draw(
  compositor: Compositor,
  layers: Layer[],
  picture: (view: View) => Promise<Picture | null>,
) {
  const pictures = new Map<View, Picture | null>();
  for (const view of layers.flatMap(viewsOf)) pictures.set(view, await picture(view));
  const source = (view: View | null): Source | null => {
    const found = view && pictures.get(view);
    return view && found ? { picture: found, look: view.look } : null;
  };
  const drawn: DrawLayer[] = layers.flatMap((layer): DrawLayer[] => {
    if (layer.kind === "transition") {
      const { id, progress } = layer;
      return [{ kind: "transition", id, progress, from: source(layer.from), to: source(layer.to) }];
    }
    const s = source(layer.view);
    return s ? [{ kind: "clip", source: s }] : [];
  });
  compositor.render(drawn);
  for (const found of pictures.values()) {
    if (found?.image instanceof VideoFrame || found?.image instanceof ImageBitmap) found.image.close();
  }
}

async function drawGraphic(view: View, width: number, height: number): Promise<Picture> {
  const { time: t, duration } = view;
  const image = await graphicFor(view.media).render({ t, duration, params: view.clip.params, width, height });
  return { image, width, height };
}

function toPicture(sample: VideoSample | null): Picture | null {
  if (!sample) return null;
  const frame = sample.toVideoFrame();
  sample.close();
  return { image: frame, width: frame.displayWidth, height: frame.displayHeight };
}

/** One frame of the timeline as JPEG, at most `size` pixels on the long side. */
export async function renderStill(project: Project, seconds: number, size = 960): Promise<Blob> {
  const factor = Math.min(1, size / Math.max(project.width, project.height));
  const canvas = new OffscreenCanvas(
    Math.round(project.width * factor),
    Math.round(project.height * factor),
  );
  const videos = new Map<string, Video>();
  try {
    await draw(new Compositor(canvas), layersAt(project, seconds * project.fps), async (view) => {
      if (view.media.kind === "image") return openImage(view.media);
      if (view.media.kind === "graphic") return drawGraphic(view, canvas.width, canvas.height);
      let video = videos.get(view.media.id);
      if (!video) {
        video = await openVideo(view.media, "preview");
        videos.set(view.media.id, video);
      }
      return toPicture(await video.sink.getSample(video.first + view.time));
    });
    return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  } finally {
    for (const video of videos.values()) video.input.dispose();
  }
}

/** Renders the silent picture as MP4 and hands it over in chunks. */
export async function renderVideo(
  project: Project,
  write: (position: number, data: Uint8Array) => Promise<void>,
  progress: (done: number) => void,
) {
  const fps = project.fps;
  const frames = projectLength(project);
  const canvas = new OffscreenCanvas(project.width, project.height);
  const compositor = new Compositor(canvas);

  // Ask each clip's decoder for all its frames at once: it then decodes in one pass.
  const times = new Map<string, { media: Media; list: number[] }>();
  for (let frame = 0; frame < frames; frame++) {
    for (const view of layersAt(project, frame).flatMap(viewsOf)) {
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
    if (view.media.kind === "graphic") return drawGraphic(view, canvas.width, canvas.height);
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
    bitrate: QUALITY_HIGH,
    hardwareAcceleration: "prefer-hardware",
  });
  output.addVideoTrack(source, { frameRate: fps });
  try {
    await output.start();
    for (let frame = 0; frame < frames; frame++) {
      await draw(compositor, layersAt(project, frame), picture);
      await source.add(frame / fps, 1 / fps);
      if (frame % 10 === 0) progress(frame / frames);
    }
    await output.finalize();
  } finally {
    for (const id of [...streams.keys()]) await close(id);
  }
}

/** A graphic on its own over grey, at `seconds` of a four second clip. */
export async function renderGraphic(project: Project, media: Media, seconds = 2): Promise<Blob> {
  const factor = 960 / Math.max(project.width, project.height);
  const width = Math.round(project.width * factor);
  const height = Math.round(project.height * factor);
  const bitmap = await graphicFor(media).render({ t: seconds, duration: 4, params: {}, width, height });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4a5568";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
}
