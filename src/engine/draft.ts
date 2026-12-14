/**
 * Changes to one clip: shown live while the mouse is down (a draft), then sent
 * as commands. A property with keyframes gets one at the playhead instead of a
 * new fixed value.
 */
import type { Clip, Effect, Key, Project } from "../types";

export interface Change {
  /** Properties of the clip, by their name in the project. */
  props?: Record<string, number>;
  /** Parameters of one effect. */
  effect?: { id: string; params: Record<string, string | number> };
  /** Texts and values of a graphic. */
  params?: Record<string, string | number>;
}

export interface Draft extends Change {
  clip: string;
}

export const localFrame = (clip: Clip, frame: number) => Math.min(clip.duration, Math.max(0, Math.round(frame) - clip.start));

function keyed(keys: Key[], t: number, v: number): Key[] {
  const found = keys.find((k) => k.t === t);
  const before = [...keys].reverse().find((k) => k.t < t);
  const next = { t, v, e: found?.e ?? before?.e ?? ("smooth" as const) };
  return [...keys.filter((k) => k.t !== t), next].sort((a, b) => a.t - b.t);
}

function changed(clip: Clip, change: Change, frame: number): Clip {
  const t = localFrame(clip, frame);
  const next: Clip = { ...clip, keys: { ...clip.keys } };
  for (const [prop, value] of Object.entries(change.props ?? {})) {
    if (next.keys[prop]?.length) next.keys[prop] = keyed(next.keys[prop], t, value);
    else (next as unknown as Record<string, number>)[prop] = value;
  }
  if (change.effect) {
    const { id, params } = change.effect;
    next.effects = clip.effects.map((e): Effect => {
      if (e.id !== id) return e;
      const fixed = { ...e.params };
      for (const [key, value] of Object.entries(params)) {
        const curve = `fx:${id}.${key}`;
        if (typeof value === "number" && next.keys[curve]?.length) next.keys[curve] = keyed(next.keys[curve], t, value);
        else fixed[key] = value;
      }
      return { ...e, params: fixed };
    });
  }
  if (change.params) next.params = { ...clip.params, ...change.params };
  return next;
}

/** The project as it looks while something is being dragged. */
export function applyDraft(project: Project, draft: Draft | null, frame: number): Project {
  if (!draft) return project;
  return {
    ...project,
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === draft.clip ? changed(c, draft, frame) : c)),
    })),
  };
}

type Command = { cmd: string } & Record<string, unknown>;

/** `cropLeft` is written `crop_left` in commands. */
const field = (prop: string) => prop.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export function commandsFor(clip: Clip, change: Change, frame: number, fps: number): Command[] {
  const at = localFrame(clip, frame) / fps;
  const commands: Command[] = [];
  const fixed: Record<string, unknown> = {};
  for (const [prop, value] of Object.entries(change.props ?? {})) {
    if (clip.keys[prop]?.length) commands.push({ cmd: "set_key", clip: clip.id, prop, at, value });
    else fixed[field(prop)] = value;
  }
  if (change.params) fixed.params = change.params;
  if (Object.keys(fixed).length) commands.push({ cmd: "set_clip", clip: clip.id, ...fixed });
  if (change.effect) {
    const { id, params } = change.effect;
    const rest: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "number" && clip.keys[`fx:${id}.${key}`]?.length) {
        commands.push({ cmd: "set_key", clip: clip.id, prop: `fx:${id}.${key}`, at, value });
      } else rest[key] = value;
    }
    if (Object.keys(rest).length) commands.push({ cmd: "set_effect", clip: clip.id, effect: id, params: rest });
  }
  return commands;
}
