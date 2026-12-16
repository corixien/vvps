/** Calls into the Rust core. Errors are shown to the user, not swallowed. */
import { invoke } from "@tauri-apps/api/core";

type Listener = (message: string) => void;
let report: Listener = console.error;
export const onError = (listener: Listener) => {
  report = listener;
};
export const fail = (error: unknown) => report(error instanceof Error ? error.message : String(error));

export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T | undefined> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    fail(error);
    return undefined;
  }
}

/** Counts the states the window has taken over from the core. */
let states = 0;
const waiting = new Set<() => void>();
export function stateApplied() {
  states++;
  waiting.forEach((w) => w());
}
/** Resolves once the window has a newer state than `since`, or after a moment if the core sent none. */
const newerThan = (since: number) =>
  new Promise<void>((resolve) => {
    if (states > since) return resolve();
    const done = () => {
      clearTimeout(timer);
      waiting.delete(check);
      resolve();
    };
    const check = () => states > since && done();
    const timer = setTimeout(done, 400);
    waiting.add(check);
  });

/**
 * Times in commands are seconds; all of them form one undo step.
 * The answer comes after the new state is in the window, so a caller that drops what it drew
 * during a drag does not show the old position for a moment.
 */
export const run = async (...commands: ({ cmd: string } & Record<string, unknown>)[]) => {
  const since = states;
  const said = await call<string[]>("run", { commands });
  if (said) await newerThan(since);
  return said;
};
