/** Saves results through Tauri, or as a browser download during development. */
import { invoke, isTauri } from "@tauri-apps/api/core";

export const autotest = async () => (isTauri() ? invoke<boolean>("probe_autotest") : false);

export async function save(name: string, data: Uint8Array | Blob | string): Promise<string> {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
  if (isTauri()) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return invoke<string>("probe_save", bytes, { headers: { "x-name": name } });
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return `Download: ${name}`;
}

export const done = () => (isTauri() ? invoke("probe_done") : Promise.resolve());
