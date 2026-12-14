/** Claude Code, running in the folder of the open project. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { fail } from "../core";

/** Always dark: Claude Code's own colours are made for a dark terminal. */
const colors = {
  background: "#131b26",
  foreground: "#f3f6f9",
  cursor: "#5b8fce",
  selectionBackground: "#5b8fce66",
};

let sessions = 0;

export function Terminal({ autoAllow }: { autoAllow: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    setEnded(false);
    // Unique across reloads, so output of an old process is never shown.
    const session = (Math.floor(Date.now() / 1000) % 1_000_000) * 100 + (sessions++ % 100);
    const term = new Xterm({
      fontFamily: "'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      theme: colors,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();
    term.attachCustomKeyEventHandler((e) => {
      // Ctrl+C copies when something is selected, otherwise it goes to Claude.
      if (e.type === "keydown" && e.ctrlKey && e.key === "c" && term.hasSelection()) {
        void navigator.clipboard.writeText(term.getSelection());
        term.clearSelection();
        return false;
      }
      return !(e.ctrlKey && e.key === "v");
    });
    const input = term.onData((data) => void invoke("pty_write", { data }).catch(fail));

    let disposed = false;
    const offs: (() => void)[] = [];
    void (async () => {
      offs.push(
        await listen<[number, string]>("pty-data", ({ payload: [id, data] }) => {
          if (id === session) term.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
        }),
        await listen<number>("pty-exit", ({ payload }) => {
          if (payload === session) setEnded(true);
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
    observer.observe(host.current!);

    return () => {
      disposed = true;
      observer.disconnect();
      offs.forEach((off) => off());
      input.dispose();
      term.dispose();
    };
  }, [run, autoAllow]);

  return (
    <div className="terminal">
      <div className="screen" ref={host} />
      {ended && (
        <button className="primary restart" onClick={() => setRun(run + 1)}>
          Claude neu starten
        </button>
      )}
    </div>
  );
}
