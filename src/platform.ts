/**
 * Where the editor runs: in its own Tauri window, or as a page in a browser (for example the
 * browser pane of Claude Desktop) that talks to the same Rust core over HTTP on 127.0.0.1.
 * Everything the window needs from Tauri goes through here, so the rest of the code does not
 * care which of the two it is.
 */
import { convertFileSrc as tauriFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readText as tauriReadText, writeText as tauriWriteText } from "@tauri-apps/plugin-clipboard-manager";
import { open as tauriOpen } from "@tauri-apps/plugin-dialog";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
/** The editor is a page in a browser: no terminal, files are chosen by the core. */
export const inBrowser = typeof window !== "undefined" && !inTauri;
/** The window the core opens for itself, out of sight, to draw pictures and exports. */
export const renderWindow =
  inTauri && (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label === "render";
/** Claude works in the chat (or nowhere): the terminal is not shown. */
export const noTerminal = inBrowser || renderWindow;

// ---------------------------------------------------------------- the connection of a page

const TOKEN_KEY = "vvps-token";

/** The token comes in the address (after #), is kept for the tab and taken out of the address. */
function readToken(): string {
  const given = new URLSearchParams(location.hash.slice(1)).get("t");
  if (given) {
    sessionStorage.setItem(TOKEN_KEY, given);
    history.replaceState(null, "", location.pathname + location.search);
  }
  return sessionStorage.getItem(TOKEN_KEY) ?? "";
}

const token = inBrowser ? readToken() : "";
const clientId = inBrowser ? (crypto.randomUUID?.() ?? `${Date.now()}${Math.random().toString(16).slice(2)}`) : "window";
/** Without it nothing works: the page was opened without the address of the editor. */
export const missingToken = inBrowser && token === "";

const visible = () => (document.visibilityState === "visible" ? "1" : "0");

type Handler = (payload: never) => void;
const handlers = new Map<string, Set<Handler>>();

function dispatch(name: string, payload: unknown) {
  handlers.get(name)?.forEach((handle) => {
    try {
      (handle as (p: unknown) => void)(payload);
    } catch (error) {
      console.error(name, error);
    }
  });
}

async function post<T>(command: string, args?: unknown, headers?: Record<string, string>): Promise<T> {
  const raw = args instanceof Uint8Array || args instanceof ArrayBuffer;
  const sent: Record<string, string> = {
    "x-vvps-token": token,
    "x-vvps-client": clientId,
    "x-vvps-visible": visible(),
    "content-type": raw ? "application/octet-stream" : "application/json",
    ...headers,
  };
  const body = raw ? (args as BodyInit) : JSON.stringify(args ?? {});
  let response: Response;
  try {
    response = await fetch(`/api/${command}`, { method: "POST", headers: sent, body });
  } catch {
    throw new Error("Keine Verbindung zum VVPS-Kern. Läuft das Programm noch?");
  }
  if (!response.ok) throw new Error((await response.text()) || `Fehler ${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

interface Start {
  seq: number;
  epoch: number;
  state: unknown;
  export: unknown;
  job: unknown;
}

let polling = false;
let since = 0;
let epoch = 0;
let lost = false;

/** News of the core arrive by asking: the call waits until there is something (or 20 seconds). */
async function pollLoop() {
  let failures = 0;
  for (;;) {
    try {
      const response = await fetch(`/poll?client=${clientId}&since=${since}&epoch=${epoch}&visible=${visible()}`, { headers: { "x-vvps-token": token } });
      if (!response.ok) throw new Error(String(response.status));
      const news = (await response.json()) as { seq: number; events: { name: string; payload: unknown }[]; reset: boolean };
      failures = 0;
      if (lost || news.reset) {
        // What happened meanwhile is not known: take over the whole state again.
        lost = false;
        const start = await post<Start>("init");
        since = start.seq;
        epoch = start.epoch;
        dispatch("state", start.state);
        dispatch("export", start.export);
        dispatch("job", start.job);
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      since = news.seq;
      for (const event of news.events) dispatch(event.name, event.payload);
    } catch {
      failures++;
      lost = true;
      if (failures === 3) dispatch("problem", "Die Verbindung zum VVPS-Kern ist abgebrochen. Es wird weiter versucht.");
      await new Promise((resolve) => setTimeout(resolve, Math.min(5000, 500 * failures)));
    }
  }
}

function startPolling(from: number, run: number) {
  if (polling) return;
  polling = true;
  since = from;
  epoch = run;
  void pollLoop();
}

if (inBrowser) {
  // A file dropped on the page must not replace the editor with the file.
  for (const name of ["dragover", "drop"]) window.addEventListener(name, (e) => e.preventDefault());
  // The core prefers a page that is visible to draw pictures: tell it when this one is not.
  document.addEventListener("visibilitychange", () => void post("ping").catch(() => {}));
  window.addEventListener("drop", () =>
    dispatch("problem", "Dateien aus dem Explorer kann der Browser nicht übergeben. Bitte „Importieren“ im Menü benutzen."),
  );
}

// ---------------------------------------------------------------- what the code uses

type Args = Record<string, unknown> | number[] | ArrayBuffer | Uint8Array;

/** Calls a command of the core. */
export async function invoke<T = unknown>(command: string, args?: Args, options?: { headers?: Record<string, string> }): Promise<T> {
  if (inTauri) return tauriInvoke<T>(command, args, options?.headers ? { headers: options.headers } : undefined);
  const answer = await post<T>(command, args, options?.headers);
  if (command === "init") startPolling((answer as Start).seq, (answer as Start).epoch);
  return answer;
}

/** Listens to what the core tells. Returns the way to stop listening. */
export function listen<T>(name: string, handler: (event: { payload: T }) => void): Promise<() => void> {
  if (inTauri) return tauriListen<T>(name, handler);
  const call: Handler = ((payload: T) => handler({ payload })) as Handler;
  const set = handlers.get(name) ?? new Set<Handler>();
  handlers.set(name, set);
  set.add(call);
  return Promise.resolve(() => void set.delete(call));
}

/** The address under which the page can load a file of the core's computer. */
export function convertFileSrc(path: string): string {
  if (inTauri) return tauriFileSrc(path);
  return `/file?p=${encodeURIComponent(path)}&t=${encodeURIComponent(token)}`;
}

interface OpenOptions {
  title?: string;
  directory?: boolean;
  multiple?: boolean;
  defaultPath?: string;
  filters?: { name: string; extensions: string[] }[];
}

/** The file dialog. In a browser the core opens it on the computer. */
export function open(options: OpenOptions & { multiple: true }): Promise<string[] | null>;
export function open(options?: OpenOptions & { multiple?: false }): Promise<string | null>;
export async function open(options: OpenOptions = {}): Promise<string | string[] | null> {
  if (inTauri) return (await tauriOpen(options)) as string | string[] | null;
  return invoke<string | string[] | null>("pick", options as Record<string, unknown>);
}

export async function readText(): Promise<string> {
  if (inTauri) return tauriReadText();
  return navigator.clipboard.readText();
}

export async function writeText(text: string): Promise<void> {
  if (inTauri) return tauriWriteText(text);
  await navigator.clipboard.writeText(text);
}

export interface DragDrop {
  type: "enter" | "over" | "drop" | "leave";
  paths: string[];
}

/** Files dragged from the Explorer onto the window. A browser does not get their paths. */
export function onFileDrop(handler: (event: DragDrop) => void): Promise<() => void> {
  if (inTauri) {
    return getCurrentWebview().onDragDropEvent((e) => {
      const payload = e.payload;
      handler({ type: payload.type, paths: payload.type === "drop" || payload.type === "enter" ? payload.paths : [] });
    });
  }
  return Promise.resolve(() => {});
}
