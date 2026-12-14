/** Loads graphics (titles, diagrams …) into workers and asks them for frames. */
import { invoke } from "@tauri-apps/api/core";
import type { Media } from "../types";
import runtime from "./graphicRuntime.js?raw";

export interface GraphicInfo {
  name: string;
  description: string;
  params: Record<string, string | number>;
}

export interface GraphicFrame {
  /** Seconds since the start of the graphic. */
  t: number;
  duration: number;
  params: Record<string, unknown>;
  width: number;
  height: number;
}

/** A graphic that takes longer than this is stuck and gets stopped. */
const TIMEOUT = 5000;

type Reply =
  | { type: "info"; name: string; description: string; params: GraphicInfo["params"] }
  | { type: "frame"; id: number; bitmap: ImageBitmap }
  | { type: "error"; id?: number; message: string };

interface Waiting {
  resolve: (bitmap: ImageBitmap) => void;
  reject: (error: Error) => void;
  timer: number;
}

class Graphic {
  readonly info: Promise<GraphicInfo>;
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private next = 0;
  private broken: Error | null = null;

  constructor(code: Promise<string>, private label: string) {
    this.info = code.then((source) => this.start(source));
    // Failures surface where the info or a frame is asked for.
    this.info.catch(() => {});
  }

  private start(source: string): Promise<GraphicInfo> {
    const url = URL.createObjectURL(
      new Blob([runtime, "\n;{\n", source, "\n}\n"], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    this.worker = worker;
    return new Promise((resolve, reject) => {
      const give = (message: string) => {
        this.stop(new Error(`${this.label}: ${message}`));
        reject(this.broken);
      };
      const timer = setTimeout(() => give("lädt nicht (Endlosschleife?)"), TIMEOUT);
      worker.onerror = (e) => {
        clearTimeout(timer);
        give(`${e.message} (Zeile ${Math.max(1, e.lineno - runtime.split("\n").length - 1)})`);
      };
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.type === "info") {
          clearTimeout(timer);
          URL.revokeObjectURL(url);
          resolve({ name: data.name, description: data.description, params: data.params });
          return;
        }
        if (data.type === "error" && data.id === undefined) {
          clearTimeout(timer);
          give(data.message);
          return;
        }
        const waiting = this.waiting.get(data.id!);
        if (!waiting) return;
        this.waiting.delete(data.id!);
        clearTimeout(waiting.timer);
        if (data.type === "frame") waiting.resolve(data.bitmap);
        else waiting.reject(new Error(`${this.label}: ${data.message}`));
      };
    });
  }

  async render(frame: GraphicFrame): Promise<ImageBitmap> {
    await this.info;
    if (this.broken) throw this.broken;
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(
        () => this.stop(new Error(`${this.label}: Bild dauert zu lange`)),
        TIMEOUT,
      );
      this.waiting.set(id, { resolve, reject, timer });
      this.worker!.postMessage({ id, ...frame });
    });
  }

  stop(reason = new Error("beendet")) {
    this.broken = reason;
    this.worker?.terminate();
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(reason);
    }
    this.waiting.clear();
  }
}

const loaded = new Map<string, { revision: number; graphic: Graphic }>();

/** The running graphic for this media entry; saved changes get a new worker. */
export function graphicFor(media: Media): Graphic {
  let entry = loaded.get(media.path);
  if (!entry || entry.revision !== media.revision) {
    entry?.graphic.stop();
    const code = invoke<string>("graphic_source", { id: media.id });
    entry = { revision: media.revision, graphic: new Graphic(code, media.name) };
    loaded.set(media.path, entry);
  }
  return entry.graphic;
}
