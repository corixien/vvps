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

/** Times in commands are seconds; all of them form one undo step. */
export const run = (...commands: ({ cmd: string } & Record<string, unknown>)[]) =>
  call<string[]>("run", { commands });
