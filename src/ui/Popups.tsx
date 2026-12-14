/**
 * Everything that pops up: questions, right click menus and tooltips, all in the
 * app's own look. The webview's grey menus and tooltips are never used.
 */
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fail } from "../core";
import { Floating, MenuList, type Item } from "./Menu";

interface Question {
  title: string;
  text?: string;
  ok?: string;
  danger?: boolean;
  /** With an input, `ask` returns what was typed. */
  input?: { value: string; placeholder?: string; long?: boolean };
  answer: (value: string | null) => void;
}

let showQuestion: (q: Question) => void = () => {};
let showMenu: (x: number, y: number, items: Item[]) => void = () => {};

export const ask = (title: string, options: { value?: string; placeholder?: string; ok?: string; long?: boolean; text?: string } = {}) =>
  new Promise<string | null>((answer) =>
    showQuestion({ title, text: options.text, ok: options.ok, input: { value: options.value ?? "", placeholder: options.placeholder, long: options.long }, answer }),
  );

export const confirm = (title: string, options: { text?: string; ok?: string; danger?: boolean } = {}) =>
  new Promise<boolean>((answer) => showQuestion({ title, ...options, answer: (v) => answer(v !== null) }));

/** Opens a right click menu at the pointer. */
export function contextMenu(e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void }, items: Item[]) {
  e.preventDefault();
  e.stopPropagation();
  showMenu(e.clientX, e.clientY, items);
}

/** The dialog frame of the app. */
export function Dialog({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", escape);
    return () => removeEventListener("keydown", escape);
  }, [close]);
  return (
    <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className={wide ? "dialog wide" : "dialog"} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function QuestionDialog({ q, done }: { q: Question; done: (value: string | null) => void }) {
  const [value, setValue] = useState(q.input?.value ?? "");
  const ready = !q.input || value.trim() !== "";
  const submit = () => ready && done(value.trim());
  return (
    <Dialog title={q.title} close={() => done(null)}>
      {q.text && <p className="hint">{q.text}</p>}
      {q.input &&
        (q.input.long ? (
          <textarea
            autoFocus
            rows={4}
            value={value}
            placeholder={q.input.placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
        ) : (
          <input
            autoFocus
            value={value}
            placeholder={q.input.placeholder}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
        ))}
      <div className="row end">
        <button onClick={() => done(null)}>Abbrechen</button>
        <button className={q.danger ? "danger-button" : "primary"} disabled={!ready} autoFocus={!q.input} onClick={submit}>
          {q.ok ?? "OK"}
        </button>
      </div>
    </Dialog>
  );
}

/** Cut, copy, paste for text fields. */
function fieldMenu(field: HTMLInputElement | HTMLTextAreaElement): Item[] {
  const from = field.selectionStart ?? 0;
  const to = field.selectionEnd ?? 0;
  const marked = field.value.slice(from, to);
  const replace = (text: string) => {
    field.focus();
    field.setSelectionRange(from, to);
    // Goes through the input event, so React notices and Strg+Z works.
    document.execCommand(text ? "insertText" : "delete", false, text);
  };
  return [
    { label: "Ausschneiden", keys: "Strg+X", disabled: !marked, run: () => void writeText(marked).then(() => replace(""), fail) },
    { label: "Kopieren", keys: "Strg+C", disabled: !marked, run: () => void writeText(marked).catch(fail) },
    { label: "Einfügen", keys: "Strg+V", run: () => void readText().then((t) => t && replace(t), () => {}) },
    "line",
    { label: "Alles auswählen", keys: "Strg+A", run: () => field.select() },
  ];
}

interface Tip {
  text: string;
  box: DOMRect;
}

/** Shows `data-tip` of whatever the pointer rests on. */
function Tooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    const hide = () => {
      clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      const target = (e.target as Element).closest?.("[data-tip]") ?? null;
      if (target === current) return;
      hide();
      if (!target || e.buttons) return;
      current = target;
      timer = window.setTimeout(() => {
        const text = target.getAttribute("data-tip");
        if (text && target.isConnected) setTip({ text, box: target.getBoundingClientRect() });
      }, 450);
    };
    addEventListener("pointerover", over);
    addEventListener("pointerdown", hide, true);
    addEventListener("keydown", hide, true);
    addEventListener("wheel", hide, true);
    addEventListener("blur", hide);
    return () => {
      hide();
      removeEventListener("pointerover", over);
      removeEventListener("pointerdown", hide, true);
      removeEventListener("keydown", hide, true);
      removeEventListener("wheel", hide, true);
      removeEventListener("blur", hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el || !tip) return;
    const { width, height } = el.getBoundingClientRect();
    const below = tip.box.bottom + 6 + height < innerHeight;
    el.style.left = `${Math.max(6, Math.min(innerWidth - width - 6, tip.box.left + tip.box.width / 2 - width / 2))}px`;
    el.style.top = `${below ? tip.box.bottom + 6 : tip.box.top - height - 6}px`;
  }, [tip]);

  return tip && <div className="tooltip" role="tooltip" ref={bubble}>{tip.text}</div>;
}

export function Popups() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; items: Item[] } | null>(null);

  useEffect(() => {
    showQuestion = (q) => setQuestions((list) => [...list, q]);
    showMenu = (x, y, items) => setMenu({ x, y, items });
    // Nothing shows the webview's own menu.
    const context = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const target = e.target as HTMLElement;
      const field = target.closest("input:not([type=range]):not([type=checkbox]), textarea");
      if (field && !target.closest(".terminal")) setMenu({ x: e.clientX, y: e.clientY, items: fieldMenu(field as HTMLInputElement) });
    };
    addEventListener("contextmenu", context);
    return () => removeEventListener("contextmenu", context);
  }, []);

  const q = questions[0];
  return (
    <>
      {q && (
        <QuestionDialog
          key={questions.length}
          q={q}
          done={(value) => {
            q.answer(value);
            setQuestions((list) => list.slice(1));
          }}
        />
      )}
      {menu && (
        <Floating anchor={new DOMRect(menu.x, menu.y - 6, 0, 0)} close={() => setMenu(null)} className="panel context">
          <MenuList items={menu.items} close={() => setMenu(null)} />
        </Floating>
      )}
      <Tooltip />
    </>
  );
}
