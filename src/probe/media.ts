/** Video sources, decode measurement and MP4 export for the probe. */
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  VideoSampleSink,
} from "mediabunny";
import type { Picture } from "../engine/compositor";

export interface Clip {
  name: string;
  video: HTMLVideoElement;
  picture: () => Picture;
  dispose: () => void;
}

export function openClip(src: string, name: string): Promise<Clip> {
  const video = document.createElement("video");
  video.src = src;
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  return new Promise((resolve, reject) => {
    video.onerror = () => reject(new Error(`${name} kann nicht abgespielt werden`));
    video.onloadeddata = () => {
      void video.play().catch(reject);
      resolve({
        name,
        video,
        picture: () => ({ image: video, width: video.videoWidth, height: video.videoHeight }),
        dispose: () => {
          video.pause();
          video.removeAttribute("src");
          video.load();
          if (src.startsWith("blob:")) URL.revokeObjectURL(src);
        },
      });
    };
  });
}

/** Decodes a whole file as fast as possible and returns frames per second. */
export async function decodeSpeed(blob: Blob): Promise<number> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("Keine Videospur");
  const sink = new VideoSampleSink(track);
  let frames = 0;
  const start = performance.now();
  for await (const sample of sink.samples()) {
    sample.close();
    frames++;
  }
  input.dispose();
  return frames / ((performance.now() - start) / 1000);
}

export interface Encoded {
  bytes: Uint8Array<ArrayBuffer>;
  fps: number;
}

/**
 * Renders `frames` frames through `draw` into the canvas and encodes them as
 * H.264, preferring the hardware encoder.
 */
export async function encodeMp4(
  canvas: OffscreenCanvas | HTMLCanvasElement,
  frames: number,
  frameRate: number,
  draw: (frame: number) => void,
  onProgress?: (done: number) => void,
): Promise<Encoded> {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new CanvasSource(canvas, {
    codec: "avc",
    bitrate: QUALITY_HIGH,
    hardwareAcceleration: "prefer-hardware",
  });
  output.addVideoTrack(source, { frameRate });
  await output.start();
  const start = performance.now();
  for (let i = 0; i < frames; i++) {
    draw(i);
    await source.add(i / frameRate, 1 / frameRate);
    onProgress?.((i + 1) / frames);
  }
  await output.finalize();
  const fps = frames / ((performance.now() - start) / 1000);
  return { bytes: new Uint8Array(target.buffer!), fps };
}
