/** Loads graphics (titles, diagrams …) into workers and asks them for frames. */
import { invoke } from "@tauri-apps/api/core";
import type { Media } from "../types";
import type { Design } from "./design";
import core from "./designCore.js?raw";
import { fontData } from "./fonts";
import runtime from "./graphicRuntime.js?raw";

export interface GraphicInfo {
  name: string;
  description: string;
  params: Record<string, string | number>;
  /** Names to show instead of the keys. */
  labels?: Record<string, string>;
  /** How a parameter is edited: a choice, a switch or a slider; otherwise a field or colour. */
  controls?: Record<string, GraphicControl>;
}

export interface GraphicControl {
  options?: Record<string, string>;
  toggle?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Show 0 to 1 as 0 to 100 %. */
  percent?: boolean;
}

/** Every font family a design draws with. */
export function fontsOf(design: Design): string[] {
  const families = new Set([design.fonts.heading, design.fonts.body]);
  for (const list of Object.values(design.layouts ?? {})) {
    for (const el of list ?? []) if (typeof el.font === "string" && el.font !== "heading" && el.font !== "body") families.add(el.font);
  }
  return [...families];
}

export interface GraphicFrame {
  /** Seconds since the start of the graphic. */
  t: number;
  duration: number;
  params: Record<string, unknown>;
  width: number;
  height: number;
  /** The look of the project; without one the standard design is used. */
  design?: Design | null;
}

/** A graphic that takes longer than this is stuck and gets stopped. */
const TIMEOUT = 5000;

type Reply =
  | { type: "info"; name: string; description: string; params: GraphicInfo["params"]; labels?: GraphicInfo["labels"]; controls?: GraphicInfo["controls"] }
  | { type: "frame"; id: number; bitmap: ImageBitmap }
  | { type: "font-ready"; family: string; error?: string }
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
  /** Fonts the worker has, or is getting. */
  private fonts = new Map<string, Promise<void>>();
  private fontWaiting = new Map<string, () => void>();

  constructor(code: Promise<string>, private label: string) {
    this.info = code.then((source) => this.start(source));
    // Failures surface where the info or a frame is asked for.
    this.info.catch(() => {});
  }

  private start(source: string): Promise<GraphicInfo> {
    const url = URL.createObjectURL(
      new Blob([runtime, "\n", core, "\n;{\n", source, "\n}\n"], { type: "text/javascript" }),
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
          resolve({ name: data.name, description: data.description, params: data.params, labels: data.labels, controls: data.controls });
          return;
        }
        if (data.type === "font-ready") {
          this.fontWaiting.get(data.family)?.();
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

  /** Sends a font to the worker once and waits until it is usable. */
  private font(family: string): Promise<void> {
    let ready = this.fonts.get(family);
    if (!ready) {
      const data = fontData(family);
      // Fonts of the system need nothing.
      ready = data
        ? data.then(
            (buffer) =>
              new Promise<void>((resolve) => {
                this.fontWaiting.set(family, resolve);
                const font = family;
                this.worker?.postMessage({ type: "font", family: font, data: buffer.slice(0) });
              }),
          )
        : Promise.resolve();
      this.fonts.set(family, ready);
    }
    return ready;
  }

  async render(frame: GraphicFrame): Promise<ImageBitmap> {
    await this.info;
    if (this.broken) throw this.broken;
    if (frame.design) await Promise.all(fontsOf(frame.design).map((f) => this.font(f)));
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
