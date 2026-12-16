/** Claude Code, running in the folder of the open project, with what one needs to talk to it. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { fail } from "../core";
import { Dropdown, MenuList } from "./Menu";
import { contextMenu } from "./Popups";

/** Always dark: Claude Code's own colours are made for a dark terminal. */
const colors = {
  background: "#131b26",
  foreground: "#f3f6f9",
  cursor: "#5b8fce",
  selectionBackground: "#5b8fce66",
};

/** Things one often asks for. They are put into the input line, not sent. */
const QUICK: [string, string][] = [
  ["Sprechpausen herausschneiden", "Schneide die Sprechpausen aus dem Video heraus."],
  ["Untertitel erzeugen", "Erzeuge Untertitel für das Video und korrigiere offensichtliche Fehler."],
  ["Auf den Takt schneiden", "Erkenne den Takt der Musik und lege die Schnitte auf die Schläge."],
  ["Musik leiser bei Sprache", "Mach die Musik leiser, solange gesprochen wird."],
  ["Titel und Bauchbinde", "Setz an den Anfang einen Titel und dort, wo jemand zum ersten Mal spricht, eine Bauchbinde."],
  ["Einheitlichen Look geben", "Gib dem ganzen Film mit einer Einstellungsebene einen einheitlichen Look."],
  ["Kurzfassung fürs Handy", "Mach aus dem Material eine Kurzfassung von 30 Sekunden im Format 9:16."],
  ["Film prüfen", "Sieh dir den Film an und sag mir, was noch nicht gut ist. Ändere noch nichts."],
];

/** What Claude Code is doing, read off its own screen. */
type State = "starting" | "working" | "asking" | "idle" | "ended";
const STATES: Record<State, string> = {
  starting: "Claude startet …",
  working: "Claude arbeitet …",
  asking: "Claude fragt dich etwas",
  idle: "Claude wartet auf dich",
  ended: "Claude ist beendet",
};

function stateOf(term: Xterm): State {
  const buffer = term.buffer.active;
  let screen = "";
  for (let row = 0; row < term.rows; row++) screen += `${buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? ""}\n`;
  if (/esc to interrupt/i.test(screen)) return "working";
  if (/Do you want|Enter to confirm|Would you like to proceed/i.test(screen)) return "asking";
  return screen.trim() ? "idle" : "starting";
}

/** The text of a picture file as the core takes it. */
async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

let sessions = 0;

interface Props {
  autoAllow: boolean;
  /** What is selected or marked, in words Claude can act on; empty if nothing is. */
  selection: () => string;
  /** The picture at the playhead and where that is. */
  still: () => Promise<{ image: Blob; at: string }>;
  /** What Claude changed last. */
  last: string | null;
  wide: boolean;
  setWide: (wide: boolean) => void;
}

export function Terminal({ autoAllow, selection, still, last, wide, setWide }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const xterm = useRef<Xterm | null>(null);
  const [run, setRun] = useState(0);
  const [state, setState] = useState<State>("starting");

  useEffect(() => {
    const off = listen("restart-terminal", () => setRun((n) => n + 1));
    return () => void off.then((f) => f());
  }, []);

  /** Puts text into Claude's input line; sending stays with the person. */
  const type = (text: string) => {
    xterm.current?.paste(text);
    xterm.current?.focus();
  };
  const attach = async (image: Blob, lead: string) => {
    try {
      const path = await invoke<string>("save_picture", { data: await base64(image), kind: image.type === "image/png" ? "png" : "jpg" });
      type(`${lead} ${path} `);
    } catch (error) {
      fail(error);
    }
  };

  useEffect(() => {
    let ended = false;
    setState("starting");
    // Unique across reloads, so output of an old process is never shown.
    const session = (Math.floor(Date.now() / 1000) % 1_000_000) * 100 + (sessions++ % 100);
    const term = new Xterm({
      fontFamily: "'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      theme: colors,
    });
    xterm.current = term;
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();
    term.attachCustomKeyEventHandler((e) => {
      // Ctrl+C copies when something is selected, otherwise it goes to Claude.
      if (e.type === "keydown" && e.ctrlKey && e.key === "c" && term.hasSelection()) {
        void writeText(term.getSelection()).catch(fail);
        term.clearSelection();
        return false;
      }
      return !(e.ctrlKey && e.key === "v");
    });
    const input = term.onData((data) => void invoke("pty_write", { data }).catch(fail));
    // A picture in the clipboard is saved with the project and handed to Claude as a file.
    const pasted = (e: ClipboardEvent) => {
      const picture = [...(e.clipboardData?.items ?? [])].find((i) => i.type === "image/png" || i.type === "image/jpeg")?.getAsFile();
      if (!picture) return;
      e.preventDefault();
      e.stopPropagation();
      void attach(picture, "Sieh dir dieses Bild an:");
    };
    const screen = host.current!;
    screen.addEventListener("paste", pasted, true);
    const watch = setInterval(() => !ended && setState(stateOf(term)), 400);

    let disposed = false;
    const offs: (() => void)[] = [];
    void (async () => {
      offs.push(
        await listen<[number, string]>("pty-data", ({ payload: [id, data] }) => {
          if (id === session) term.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
        }),
        await listen<number>("pty-exit", ({ payload }) => {
          if (payload !== session) return;
          ended = true;
          setState("ended");
        }),
      );
      if (disposed) return offs.forEach((off) => off());
      await invoke("pty_start", { session, cols: term.cols, rows: term.rows, autoAllow }).catch(fail);
    })();

    const observer = new ResizeObserver(() => {
      if (!host.current?.clientWidth) return;
      fit.fit();
      void invoke("pty_resize", { cols: term.cols, rows: term.rows }).catch(fail);
    });
    observer.observe(screen);

    return () => {
      disposed = true;
      clearInterval(watch);
      screen.removeEventListener("paste", pasted, true);
      observer.disconnect();
      offs.forEach((off) => off());
      input.dispose();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, autoAllow]);

  const menu = (e: React.MouseEvent) => {
    const term = xterm.current!;
    contextMenu(e, [
      { label: "Kopieren", keys: "Strg+C", disabled: !term.hasSelection(), run: () => void writeText(term.getSelection()).catch(fail) },
      {
        label: "Einfügen",
        keys: "Strg+V",
        run: () =>
          void readText().then((text) => {
            if (text) term.paste(text);
            term.focus();
          }, () => {}),
      },
      { label: "Alles auswählen", run: () => term.selectAll() },
      "line",
      { label: "Claude neu starten", run: () => setRun(run + 1) },
    ]);
  };

  const chosen = () => {
    const text = selection();
    if (text) type(`${text} `);
  };

  return (
    <div className="terminal">
      <div className="status" role="status">
        <i className={state} />
        <span>
          {STATES[state]}
          {last && state !== "ended" && <small> Zuletzt: {last}</small>}
        </span>
        {state === "working" && (
          <button type="button" data-tip="Claude anhalten (Esc)" onClick={() => void invoke("pty_write", { data: "\u001b" }).catch(fail)}>
            Stopp
          </button>
        )}
        {state === "ended" && (
          <button type="button" className="primary" onClick={() => setRun(run + 1)}>
            Neu starten
          </button>
        )}
      </div>
      <div className="screen" ref={host} onContextMenu={menu} />
      <div className="quick">
        <Dropdown label="Vorschläge">{(close) => <MenuList items={QUICK.map(([label, text]) => ({ label, run: () => type(text) }))} close={close} />}</Dropdown>
        <button type="button" data-tip="Ausgewählte Clips oder markierten Bereich ins Eingabefeld schreiben" onClick={chosen}>
          Auswahl
        </button>
        <button type="button" data-tip="Das Bild an der Abspielposition an Claude geben. Bilder aus der Zwischenablage: Strg+V" onClick={() => void still().then(({ image, at }) => attach(image, `Sieh dir das Bild bei ${at} an:`), fail)}>
          Bild
        </button>
        <span className="grow" />
        <button type="button" aria-pressed={wide} data-tip={wide ? "Wieder schmaler" : "Claude breiter"} onClick={() => setWide(!wide)}>
          {wide ? "Schmaler" : "Breiter"}
        </button>
      </div>
    </div>
  );
}
