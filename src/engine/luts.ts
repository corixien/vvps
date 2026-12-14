/** Fetches the looks a frame needs before it is drawn. */
import { invoke } from "@tauri-apps/api/core";
import { loadLut } from "./effects";
import { viewsOf, type Layer } from "./timeline";

export function loadLuts(layers: Layer[]): Promise<void>[] {
  return layers
    .flatMap(viewsOf)
    .flatMap((v) => v.effects)
    .filter((fx) => fx.file)
    .map((fx) => loadLut(fx.file, () => invoke<string>("read_lut", { name: fx.file })));
}
