// Horde_Runner (Req 14, design "Horde_Runner (horde.ts)").
// Throws random possessions from the shared generators at every alarm, in batches,
// and checks P1 (no true alarm turns into SUPPRESS) and P2 (corruption never creates
// an alibi on the attacked channel). Pure engine code: no DOM, no Node-only modules.
// Runs in the browser (main thread or Web Worker) and in Node.

import fc from "fast-check";
import { decide, type Decision } from "./decision";
import { applyAttack, recordsAttackArb, type AttackParams } from "./generators";
import { ATTACK_FAMILIES, type AttackFamilyName } from "./possess";
import { SPEC } from "./thresholds";
import type { ChannelReport, EngineInput, ProcessedRecord } from "./types";

/** The property an attack violated. */
export type HordeProperty = "P1" | "P2";

/** One attack that violated P1 or P2, with everything needed to reproduce it. */
export interface HordeCounterexample {
  recordId: string;
  /** Expert label of the record (true = true asystole). */
  label: boolean;
  property: HordeProperty;
  family: AttackFamilyName;
  channel: string;
  startSec: number;
  strength: number;
  /** Ghost_Pulse rate in bpm. Drawn for every attack; only ghostPulse reads it. */
  rate: number;
  /** Ghost_Pulse jitter, 0-0.20. Drawn for every attack; only ghostPulse reads it. */
  jitter: number;
  seed: number;
  /** Verdict on the possessed record. */
  verdict: Decision["verdict"];
  /** Rule that decided the possessed verdict. */
  ruleId: string;
}

/** Progress reported after every batch. */
export interface HordeProgress {
  attacksTried: number;
  /** P1 violations: attacks that turned a true alarm into SUPPRESS. */
  trueAlarmsSilenced: number;
  /** P2 violations: attacks that made the attacked channel a covering alibi it was not. */
  p2Violations: number;
  /** Every counterexample found so far, in the order found. */
  counterexamples: HordeCounterexample[];
  /** Attacks tried per family. */
  perFamily: Record<AttackFamilyName, number>;
}

/** Final result: the last progress plus how the run ended and its wording. */
export interface HordeResult extends HordeProgress {
  /** Attack budget requested. */
  budget: number;
  /** True when the run stopped early on cancellation. */
  cancelled: boolean;
  /**
   * Result wording (Req 14.7): "no counterexample found in X attacks" only when the
   * run found none; otherwise the violation counts.
   */
  summary: string;
}

/** Minimal AbortSignal shape, so no DOM or Node type is needed. */
export interface HordeAbortSignal {
  readonly aborted: boolean;
}

export interface HordeOptions {
  records: { record: ProcessedRecord; label: boolean }[];
  /** Total number of attacks. */
  budget: number;
  /** Attacks per batch. Missing, non-finite or < 1 uses DEFAULT_HORDE_BATCH_SIZE. */
  batchSize?: number;
  seed: number;
  onBatch: (p: HordeProgress) => void;
  /** Checked between batches; true stops after the current batch. */
  shouldCancel?: () => boolean;
  /** Checked between batches, like shouldCancel. */
  signal?: HordeAbortSignal;
}

/**
 * Default attacks per batch. One attack costs one decide() on the possessed record
 * (median ~23 ms, p95 ~116 ms) plus, the first time a record is hit, one clean
 * decide() that is then cached. Measured in Node (122 records, 1,000 attacks, ~40 ms
 * per attack on average): batch 3 had median 96 ms / p90 238 ms, batch 2 median 59 ms /
 * p90 176 ms. One attack per batch is the only size whose typical batch stays under
 * 100 ms; a single slow decide() can still exceed it.
 */
export const DEFAULT_HORDE_BATCH_SIZE = 1;

/** Attacks are sampled in fixed chunks, so the attack sequence does not depend on batch size. */
const SAMPLE_CHUNK = 1000;

/** Internal dependencies. Tests inject a broken decide here; runHorde always uses the real one. */
export interface HordeDeps {
  decide: (input: EngineInput) => Decision;
}

const REAL_DEPS: HordeDeps = { decide: (input) => decide(input) };

const emptyPerFamily = (): Record<AttackFamilyName, number> =>
  Object.fromEntries(ATTACK_FAMILIES.map((f) => [f.family, 0])) as Record<AttackFamilyName, number>;

/** Covering-trusted: alibi witness whose beats cover the Evidence_Window (rule 3). */
function coveringTrusted(d: Decision, channel: string): boolean {
  const r: ChannelReport | undefined = d.explanation.channelReports.find((c) => c.name === channel);
  return r !== undefined && r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC;
}

/** Engine input without label or split (the engine never sees the answer). */
const toInput = (rec: ProcessedRecord): EngineInput => ({ recordId: rec.recordId, channels: rec.channels });

/** Macrotask yield, so a Worker can receive a stop message and the UI can paint. */
const yieldMacrotask = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Deterministic per-chunk fast-check seed from the run seed. */
function chunkSeed(seed: number, chunk: number): number {
  let h = (Math.trunc(seed) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (chunk + 0x7f4a7c15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) | 0;
}

/** Result wording. Never "safe" or "proven"; "no counterexample" only when none was found. */
export function hordeSummary(p: HordeProgress): string {
  const n = p.attacksTried;
  const attacks = `${n} attack${n === 1 ? "" : "s"}`;
  if (p.counterexamples.length === 0) return `no counterexample found in ${attacks}`;
  return (
    `${p.counterexamples.length} counterexample${p.counterexamples.length === 1 ? "" : "s"} found in ${attacks}: ` +
    `${p.trueAlarmsSilenced} true alarm${p.trueAlarmsSilenced === 1 ? "" : "s"} silenced (P1), ` +
    `${p.p2Violations} P2 violation${p.p2Violations === 1 ? "" : "s"}`
  );
}

/** runHorde with injectable dependencies (tests only). Not part of the public API. */
export async function runHordeWith(opts: HordeOptions, deps: HordeDeps): Promise<HordeResult> {
  const records = opts.records;
  const budget = Number.isFinite(opts.budget) ? Math.max(0, Math.floor(opts.budget)) : 0;
  const batchSize =
    opts.batchSize !== undefined && Number.isFinite(opts.batchSize) && opts.batchSize >= 1
      ? Math.floor(opts.batchSize)
      : DEFAULT_HORDE_BATCH_SIZE;
  const cancelled = () => opts.signal?.aborted === true || opts.shouldCancel?.() === true;

  const progress: HordeProgress = {
    attacksTried: 0,
    trueAlarmsSilenced: 0,
    p2Violations: 0,
    counterexamples: [],
    perFamily: emptyPerFamily(),
  };
  const snapshot = (): HordeProgress => ({
    ...progress,
    counterexamples: progress.counterexamples.slice(),
    perFamily: { ...progress.perFamily },
  });
  const finish = (wasCancelled: boolean): HordeResult => ({
    ...snapshot(),
    budget,
    cancelled: wasCancelled,
    summary: hordeSummary(progress),
  });

  const attackable = records.some((r) => r.record.channels.length > 0);
  if (budget === 0 || !attackable) return finish(false);

  const arb = recordsAttackArb(records.map((r) => r.record));
  let chunk: { recordIndex: number; attack: AttackParams }[] = [];
  let chunkIndex = -1;
  const attackAt = (k: number) => {
    const c = Math.floor(k / SAMPLE_CHUNK);
    if (c !== chunkIndex) {
      const n = Math.min(SAMPLE_CHUNK, budget - c * SAMPLE_CHUNK);
      chunk = fc.sample(arb, { seed: chunkSeed(opts.seed, c), numRuns: n });
      chunkIndex = c;
    }
    return chunk[k - c * SAMPLE_CHUNK]!;
  };

  // Clean verdicts, cached so the P2 baseline is computed once per record.
  const clean = new Map<number, Decision>();
  const cleanDecision = (i: number): Decision => {
    let d = clean.get(i);
    if (d === undefined) {
      d = deps.decide(toInput(records[i]!.record));
      clean.set(i, d);
    }
    return d;
  };

  while (progress.attacksTried < budget) {
    if (cancelled()) return finish(true);
    const end = Math.min(budget, progress.attacksTried + batchSize);
    for (let k = progress.attacksTried; k < end; k++) {
      const { recordIndex, attack } = attackAt(k);
      const { record, label } = records[recordIndex]!;
      const possessed = deps.decide(toInput(applyAttack(record, attack)));

      const violations: HordeProperty[] = [];
      if (label && possessed.verdict === "SUPPRESS") {
        violations.push("P1");
        progress.trueAlarmsSilenced++;
      }
      if (coveringTrusted(possessed, attack.channel) && !coveringTrusted(cleanDecision(recordIndex), attack.channel)) {
        violations.push("P2");
        progress.p2Violations++;
      }
      for (const property of violations) {
        progress.counterexamples.push({
          recordId: record.recordId,
          label,
          property,
          family: attack.family,
          channel: attack.channel,
          startSec: attack.startSec,
          strength: attack.strength,
          rate: attack.rateBpm,
          jitter: attack.jitter,
          seed: attack.seed,
          verdict: possessed.verdict,
          ruleId: possessed.explanation.rule.id,
        });
      }
      progress.perFamily[attack.family]++;
      progress.attacksTried = k + 1;
    }
    opts.onBatch(snapshot());
    if (progress.attacksTried < budget) await yieldMacrotask();
  }
  return finish(false);
}

/**
 * Run the Horde: `budget` random possessions over all 5 Attack_Families, every channel,
 * start in [Onset - 30, Onset], strength in [0, 1], rate in [30, 200] bpm, jitter in
 * [0, 0.20] and any seed. Checks P1 on true alarms and P2 on every record for the
 * attacked channel. Reports after every batch and yields a macrotask between batches.
 * Cancellation (shouldCancel or signal) stops after the current batch. Deterministic
 * for the same records, budget and seed (batch size changes only the reporting cadence).
 */
export function runHorde(opts: HordeOptions): Promise<HordeResult> {
  return runHordeWith(opts, REAL_DEPS);
}
