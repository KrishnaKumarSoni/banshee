// Possession Lab config shared by the reducer, the controls and the analysis
// adapter (design "Data Models: App state", `possession`). Types only, plus a
// stable memo key. No possession logic lives here: the engine owns it.

import type { GhostParams, GridPossessionName } from "../engine/index";

/** One of the four engine `GRID_POSSESSIONS` (the Lab never offers pulse-shaped noise). */
export type PossessionFamily = GridPossessionName;

/**
 * A fully chosen possession. Matches `AppState["possession"]` with the channel
 * picked. Ranges (Assumption 8) are enforced by the reducer, not here.
 */
export interface PossessionConfig {
  /** Target channel name in the current record. */
  channel: string;
  family: PossessionFamily;
  /** Seconds from record start, 0..30 (Onset - 30 s .. Onset), 0.5 s steps. */
  startSec: number;
  /** 0..1. */
  strength: number;
  /** Ghost pulse rate (30..200 bpm) and jitter (0..0.20). Read by ghostPulse only. */
  ghost: GhostParams;
  /** The seed shown in the Lab. */
  seed: number;
}

/**
 * Memo key covering every field of the config, so two configs share a key only
 * when they are field-for-field equal. Field order is fixed; numbers use their
 * full JS string form (no rounding), and the channel name is JSON-quoted so a
 * name containing the separator cannot collide with another config.
 */
export function possessionKey(c: PossessionConfig): string {
  return [
    "possessed",
    JSON.stringify(c.channel),
    c.family,
    String(c.startSec),
    String(c.strength),
    String(c.ghost.rateBpm),
    String(c.ghost.jitter),
    String(c.seed),
  ].join("|");
}
