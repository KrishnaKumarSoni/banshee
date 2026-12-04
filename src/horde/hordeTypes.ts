// Structural view of the engine's Horde types, as read by the UI model.
//
// The engine's types (src/engine/horde.ts) are strict supersets of these: engine
// HordeCounterexample adds verdict/ruleId and makes label/rate/jitter required,
// engine HordeProgress makes perFamily required, engine HordeResult adds
// budget/cancelled/summary. Every engine value is therefore assignable to these
// shapes, and the worker/client pass engine values through unchanged. The UI keeps
// the looser shapes so its model tests can build partial fixtures.
//
// Source: .kiro/specs/alibi-engine/design.md, "Horde_Runner (horde.ts)".

import type { AttackFamilyName } from "../engine";

/** The property a Counterexample violates. */
export type HordeProperty = "P1" | "P2";

/** One attack that violated P1 or P2, as reported by the engine. */
export interface HordeCounterexample {
  recordId: string;
  family: AttackFamilyName;
  channel: string;
  startSec: number;
  strength: number;
  /** Ghost_Pulse only. */
  rate?: number;
  /** Ghost_Pulse only, 0-0.20. */
  jitter?: number;
  seed: number;
  property: HordeProperty;
  /** Expert label, if the engine echoes it. Otherwise the UI looks it up in the manifest. */
  label?: boolean;
}

/** Progress reported by runHorde's onBatch callback. */
export interface HordeProgress {
  attacksTried: number;
  trueAlarmsSilenced: number;
  p2Violations: number;
  counterexamples: readonly HordeCounterexample[];
  /** Attacks tried per family. Optional: the UI hides the row when absent. */
  perFamily?: Partial<Record<AttackFamilyName, number>>;
}

/** Final result resolved by runHorde. Same totals as the last progress event. */
export type HordeResult = HordeProgress;
