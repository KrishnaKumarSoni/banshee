// Possession Lab config: ranges, clamping and the reducer slice (Req 7.1,
// requirements Assumption 8). Pure: no DOM, no React, no possession logic.
// The engine's GRID_POSSESSIONS does the corruption; this module only keeps the
// chosen parameters inside the ranges the Lab offers.

import { GRID_POSSESSIONS } from "../engine/index";
import type { PossessionConfig, PossessionFamily } from "../data/possessionTypes";

/** The Lab's possession state. `channel` is null until a record supplies channels. */
export type LabPossession = Omit<PossessionConfig, "channel"> & { channel: string | null };

/** Assumption 8 ranges. `step` is the control step; only startSec is snapped to it. */
export const POSSESSION_RANGES = {
  /** Seconds from record start: Onset - 30 s (0) to Onset (30). */
  startSec: { min: 0, max: 30, step: 0.5 },
  strength: { min: 0, max: 1, step: 0.05 },
  rateBpm: { min: 30, max: 200, step: 1 },
  jitter: { min: 0, max: 0.2, step: 0.01 },
} as const;

/** The four Grid_Possessions in engine order. Pulse-shaped noise is Horde-only. */
export const LAB_FAMILIES: readonly PossessionFamily[] = GRID_POSSESSIONS.map((f) => f.family);

/** Seed used at the start of every session (Assumption 8: fixed per session). */
export const SESSION_SEED = 13;

export const initialPossession: LabPossession = {
  channel: null,
  family: "noise",
  startSec: 15,
  strength: 1,
  ghost: { rateBpm: 72, jitter: 0.05 },
  seed: SESSION_SEED,
};

/** Clamp to [min, max]. NaN keeps `previous`; ±Infinity goes to the nearer bound. */
function clampTo(x: number, min: number, max: number, previous: number): number {
  if (typeof x !== "number" || Number.isNaN(x)) return previous;
  return Math.min(max, Math.max(min, x));
}

const R = POSSESSION_RANGES;

/** Start time snapped to the 0.5 s grid, then clamped to [0, 30]. */
export function clampStartSec(sec: number, previous: number = initialPossession.startSec): number {
  if (typeof sec !== "number" || Number.isNaN(sec)) return previous;
  const snapped = Number.isFinite(sec) ? Math.round(sec / R.startSec.step) * R.startSec.step : sec;
  // `+ 0` turns -0 into 0.
  return clampTo(snapped, R.startSec.min, R.startSec.max, previous) + 0;
}

export const clampStrength = (x: number, previous: number = initialPossession.strength): number =>
  clampTo(x, R.strength.min, R.strength.max, previous) + 0;

export const clampRateBpm = (x: number, previous: number = initialPossession.ghost.rateBpm): number =>
  clampTo(x, R.rateBpm.min, R.rateBpm.max, previous);

export const clampJitter = (x: number, previous: number = initialPossession.ghost.jitter): number =>
  clampTo(x, R.jitter.min, R.jitter.max, previous) + 0;

/** Seeds are unsigned 32-bit integers. Non-finite input keeps `previous`. */
export function normalizeSeed(x: number, previous: number = SESSION_SEED): number {
  if (typeof x !== "number" || !Number.isFinite(x)) return previous;
  return Math.trunc(x) >>> 0;
}

/**
 * Next seed for "reroll": a deterministic 32-bit integer hash of the current
 * seed, so a session's sequence of seeds is reproducible. Never returns `seed`.
 */
export function rerollSeed(seed: number): number {
  let z = (normalizeSeed(seed) + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  return z === normalizeSeed(seed) ? (z + 1) >>> 0 : z;
}

/** Keep the chosen channel if the record has it, else pick the record's first channel. */
export function reconcileChannel(current: string | null, names: readonly string[]): string | null {
  if (current !== null && names.includes(current)) return current;
  return names[0] ?? null;
}

export type PossessionAction =
  | { type: "possession/channel"; channel: string }
  /** The current record's channel names changed (record switch). */
  | { type: "possession/channels"; names: readonly string[] }
  | { type: "possession/family"; family: PossessionFamily }
  | { type: "possession/start"; sec: number }
  | { type: "possession/strength"; value: number }
  | { type: "possession/rate"; bpm: number }
  | { type: "possession/jitter"; value: number }
  | { type: "possession/reroll" }
  /** Set the seed directly (Horde counterexample hand-off, Req 9.7). Normalised to uint32. */
  | { type: "possession/seed"; seed: number };

export function isPossessionAction(a: { type: string }): a is PossessionAction {
  return a.type.startsWith("possession/");
}

/** Possession slice reducer. Every output stays inside Assumption 8 ranges. */
export function possessionReducer(s: LabPossession, a: PossessionAction): LabPossession {
  switch (a.type) {
    case "possession/channel":
      return typeof a.channel === "string" && a.channel !== s.channel ? { ...s, channel: a.channel } : s;
    case "possession/channels": {
      const channel = reconcileChannel(s.channel, a.names);
      return channel === s.channel ? s : { ...s, channel };
    }
    case "possession/family":
      return LAB_FAMILIES.includes(a.family) && a.family !== s.family ? { ...s, family: a.family } : s;
    case "possession/start": {
      const startSec = clampStartSec(a.sec, s.startSec);
      return startSec === s.startSec ? s : { ...s, startSec };
    }
    case "possession/strength": {
      const strength = clampStrength(a.value, s.strength);
      return strength === s.strength ? s : { ...s, strength };
    }
    case "possession/rate": {
      const rateBpm = clampRateBpm(a.bpm, s.ghost.rateBpm);
      return rateBpm === s.ghost.rateBpm ? s : { ...s, ghost: { ...s.ghost, rateBpm } };
    }
    case "possession/jitter": {
      const jitter = clampJitter(a.value, s.ghost.jitter);
      return jitter === s.ghost.jitter ? s : { ...s, ghost: { ...s.ghost, jitter } };
    }
    case "possession/reroll":
      return { ...s, seed: rerollSeed(s.seed) };
    case "possession/seed": {
      const seed = normalizeSeed(a.seed, s.seed);
      return seed === s.seed ? s : { ...s, seed };
    }
  }
}

/** The config to hand to the analysis adapter, or null while no channel is chosen. */
export function toPossessionConfig(s: LabPossession): PossessionConfig | null {
  return s.channel === null ? null : { ...s, channel: s.channel, ghost: { ...s.ghost } };
}
