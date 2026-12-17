/** Transitions with a sound: the matching effect from the library lands on a sound track. */
import { call, run } from "./core";
import { byId } from "./engine/transitions";
import { clipEnd, type Clip, type LibraryItem, type Project } from "./types";

/** Kept in the same key as the switch in the Übergänge menu. */
export const SOUND_KEY = "transitionSound";
export const transitionSoundOn = () => localStorage.getItem(SOUND_KEY) !== "false";

const pseudo = (text: string) => [...text].reduce((sum, c) => sum + c.charCodeAt(0), 0);

/** Sets (or removes, with `null`) the transition of clips; with the switch on, a sound goes with it. */
export async function setTransitions(project: Project, clips: Clip[], side: "in" | "out", id: string | null) {
  const said = await run(...clips.map((c) => ({ cmd: "set_transition", clip: c.id, side, transition: id })));
  const category = id ? byId(id).sound : undefined;
  if (!said || !category || !transitionSoundOn()) return said;
  const found = await call<LibraryItem[]>("library_search", { query: { kind: "sfx", category, limit: 12 } });
  const good = (found ?? []).filter((i) => i.quality >= 70 && i.rating >= 0);
  const best = good.filter((i) => i.tags.includes("empfohlen"));
  const pool = best.length ? best : good;
  for (const clip of clips) {
    if (!pool.length) break;
    // Different cuts get different sounds.
    const item = pool[pseudo(clip.id) % pool.length]!;
    const cut = (side === "in" ? clip.start : clipEnd(clip)) / project.fps;
    // A build-up ends on the cut, everything else has its peak just before it.
    const at = Math.max(0, category === "riser" ? cut + 0.2 - item.duration : cut - item.duration * 0.3);
    await call("library_use", { id: item.id, at, volume: 0.8 });
  }
  return said;
}
