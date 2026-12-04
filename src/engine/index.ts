// Public engine API (design: "Public API (src/engine/index.ts)").
// The haunted-ward UI spec imports exactly these names; keep them stable.
//
// Pending, added by later tasks (not stubbed here):
//   task 14: runHorde, HordeProgress, HordeResult

import { SPEC } from "./thresholds";

export { decode } from "./codec";
export { decide, decideJson, DISPLAY_LABELS } from "./decision";
export type { Decision, DecisionRuleId, DecideOptions } from "./decision";
export { naiveFilter } from "./naive";
export type { NaiveResult, NaiveChannelReport } from "./naive";
export { detectBeats } from "./beats";
export {
  disconnect,
  noise,
  freeze,
  ghostPulse,
  pulseShapedNoise,
  GRID_POSSESSIONS,
  ATTACK_FAMILIES,
  GRID_CONDITION,
  DEFAULT_GHOST_PARAMS,
  gridTargetChannel,
  applyGridPossession,
} from "./possess";
export type {
  AttackFamilyName,
  GhostParams,
  GridPossessionName,
  NamedPossession,
  Possession,
} from "./possess";
export { computeMetrics } from "./metrics";
export type {
  Channel,
  ChannelReport,
  DecisionRule,
  EngineInput,
  Explanation,
  ProcessedRecord,
  Role,
  Split,
  Verdict,
} from "./types";

// Constants. SPEC is the single source; the names below are aliases for it.
export { SPEC };

/** Onset in seconds from record start (end of the Processed_Record). */
export const ONSET_SEC: number = SPEC.ONSET_SEC;
/** Sample rate in Hz. */
export const FS_HZ: number = SPEC.FS_HZ;
/** Samples per channel (125 Hz x 30 s). */
export const SAMPLES_PER_CHANNEL: number = SPEC.SAMPLES_PER_CHANNEL;
/** Full_Coverage needs Longest_Gap below this; a Silent_Witness has a gap at or above it. */
export const GAP_LIMIT_SEC: number = SPEC.GAP_LIMIT_SEC;
/** Beat detector refractory period in seconds. */
export const REFRACTORY_SEC: number = SPEC.REFRACTORY_SEC;

/** Evidence_Window [startSec, endSec): the last 16.0 s before Onset. */
export const EVIDENCE_WINDOW: Readonly<{ startSec: number; endSec: number }> = Object.freeze({
  startSec: SPEC.EVIDENCE_WINDOW_START_SEC,
  endSec: SPEC.EVIDENCE_WINDOW_END_SEC,
});
/** Reference_Segment [startSec, endSec): the first 10 s of the record. */
export const REFERENCE_SEGMENT: Readonly<{ startSec: number; endSec: number }> = Object.freeze({
  startSec: SPEC.REFERENCE_START_SEC,
  endSec: SPEC.REFERENCE_END_SEC,
});

/** Design-glossary aliases ("Onset", "fs"). */
export const Onset: number = ONSET_SEC;
export const fs: number = FS_HZ;
