// Shared fast-check attack generators (Req 14.2, 15.7). The Horde_Runner and the
// Property_Suite (P1, P2) both draw attacks from here, so they cover the same
// parameter space. The space is defined once, in ATTACK_SPACE. Never narrow it.
//
// fast-check is a runtime dependency: this module runs in the browser and in Node.

import fc from "fast-check";
import { ATTACK_FAMILIES, type AttackFamilyName, type NamedPossession } from "./possess";
import { SPEC } from "./thresholds";
import type { Channel, ProcessedRecord } from "./types";

/** The attack parameter space (safety.md "Possessions", Req 14.2). */
export const ATTACK_SPACE = Object.freeze({
  /** Possession start, seconds from record start: [Onset - 30, Onset]. */
  startSec: Object.freeze({ min: SPEC.ONSET_SEC - 30, max: SPEC.ONSET_SEC }),
  strength: Object.freeze({ min: 0, max: 1 }),
  rateBpm: Object.freeze({ min: SPEC.MIN_RATE_BPM, max: SPEC.MAX_RATE_BPM }),
  jitter: Object.freeze({ min: 0, max: SPEC.GHOST_MAX_JITTER }),
  /** Seeds: the full 32-bit signed integer range. */
  seed: Object.freeze({ min: -0x80000000, max: 0x7fffffff }),
  families: Object.freeze(ATTACK_FAMILIES.map((f) => f.family)) as ReadonlyArray<AttackFamilyName>,
});

/**
 * One attack: a family on one channel with full Possession parameters. rateBpm and
 * jitter are always drawn; only ghostPulse reads them.
 */
export interface AttackParams {
  family: AttackFamilyName;
  channel: string;
  startSec: number;
  strength: number;
  rateBpm: number;
  jitter: number;
  seed: number;
}

const FS = SPEC.FS_HZ;
const S = ATTACK_SPACE;

/**
 * Start times over [Onset - 30, Onset]: continuous values, exact sample instants, and
 * the endpoints plus the Evidence_Window start. All inside the range.
 */
export const startSecArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 4, arbitrary: fc.double({ min: S.startSec.min, max: S.startSec.max, noNaN: true }) },
  {
    weight: 2,
    arbitrary: fc
      .integer({ min: Math.round(S.startSec.min * FS), max: Math.round(S.startSec.max * FS) })
      .map((i) => i / FS),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(S.startSec.min, SPEC.EVIDENCE_WINDOW_START_SEC, S.startSec.max),
  },
);
export const strengthArb: fc.Arbitrary<number> = fc.double({ min: S.strength.min, max: S.strength.max, noNaN: true });
export const rateBpmArb: fc.Arbitrary<number> = fc.double({ min: S.rateBpm.min, max: S.rateBpm.max, noNaN: true });
export const jitterArb: fc.Arbitrary<number> = fc.double({ min: S.jitter.min, max: S.jitter.max, noNaN: true });
export const seedArb: fc.Arbitrary<number> = fc.integer({ min: S.seed.min, max: S.seed.max });
export const familyArb: fc.Arbitrary<AttackFamilyName> = fc.constantFrom(...S.families);

/** Attacks on any of the given channels (non-empty list), over the full space. */
export function attackArb(channelNames: readonly string[]): fc.Arbitrary<AttackParams> {
  if (channelNames.length === 0) throw new Error("attackArb needs at least one channel");
  return fc.record({
    family: familyArb,
    channel: fc.constantFrom(...channelNames),
    startSec: startSecArb,
    strength: strengthArb,
    rateBpm: rateBpmArb,
    jitter: jitterArb,
    seed: seedArb,
  });
}

/** Attacks on any channel of the given record. */
export function recordAttackArb(rec: { channels: readonly Pick<Channel, "name">[] }): fc.Arbitrary<AttackParams> {
  return attackArb(rec.channels.map((c) => c.name));
}

/**
 * An attack on any record of the list (by index) and any of its channels. Records
 * with no channels cannot be attacked and are never picked. Throws if none has channels.
 */
export function recordsAttackArb(
  records: ReadonlyArray<{ channels: readonly Pick<Channel, "name">[] }>,
): fc.Arbitrary<{ recordIndex: number; attack: AttackParams }> {
  const attackable = records.flatMap((r, i) => (r.channels.length > 0 ? [i] : []));
  if (attackable.length === 0) throw new Error("recordsAttackArb needs a record with a channel");
  return fc
    .constantFrom(...attackable)
    .chain((recordIndex) =>
      recordAttackArb(records[recordIndex]!).map((attack) => ({ recordIndex, attack })),
    );
}

const FAMILY_BY_NAME: ReadonlyMap<AttackFamilyName, NamedPossession<AttackFamilyName>> = new Map(
  ATTACK_FAMILIES.map((f) => [f.family, f]),
);

/** Apply one attack to a record. Pure: the input record is unchanged. */
export function applyAttack(rec: ProcessedRecord, a: AttackParams): ProcessedRecord {
  const fn = FAMILY_BY_NAME.get(a.family);
  if (fn === undefined) throw new Error(`unknown attack family: ${String(a.family)}`);
  return fn(rec, a.channel, a.startSec, a.strength, a.seed, { rateBpm: a.rateBpm, jitter: a.jitter });
}
