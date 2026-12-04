// Feature: alibi-engine, Property 13: Possession purity and locality.
//
// For all possessions, the input record is unchanged, all non-target channels and
// all samples before the start time are unchanged, and every channel keeps its
// sample count. Record id, label and split are carried through unchanged.
//
// **Validates: Requirements 10.2, 10.3**
//
// Covers all 5 Attack_Families (disconnect, noise, freeze, ghostPulse,
// pulseShapedNoise), every
// channel of the record, start times in [Onset - 30, Onset] s, strengths in [0, 1],
// Ghost_Pulse rates in [30, 200] bpm and jitter in [0, 0.20], and seeds. Records are
// the real Processed_Records in public/data/ and arbitrary synthetic records
// (including NaN/infinite samples and samples appended after Onset).

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode } from "./codec";
import { ATTACK_FAMILIES, type AttackFamilyName, type GhostParams, type NamedPossession } from "./possess";
import { SPEC } from "./thresholds";
import type { Channel, ProcessedRecord, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const ONSET = SPEC.ONSET_SEC;
const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

const dataDir = fileURLToPath(new URL("../../public/data/", import.meta.url));
const realRecords: ProcessedRecord[] = readdirSync(dataDir)
  .filter((f) => f.endsWith(".json") && f !== "manifest.json")
  .sort()
  .map((f) => decode(JSON.parse(readFileSync(dataDir + f, "utf8"))));

/** Deep copy, so the input can be compared with its state before the call. */
const snapshot = (rec: ProcessedRecord): ProcessedRecord => ({
  ...rec,
  channels: rec.channels.map((c) => ({ name: c.name, role: c.role, samples: Float64Array.from(c.samples) })),
});

/** Bit-for-bit equality (NaN equals NaN, -0 differs from 0), in [from, to). */
function firstDiff(a: Float64Array, b: Float64Array, from = 0, to = Math.max(a.length, b.length)): number {
  if (a.length !== b.length && to > Math.min(a.length, b.length)) return Math.min(a.length, b.length);
  for (let i = from; i < to; i++) if (!Object.is(a[i], b[i])) return i;
  return -1;
}

function expectSameRecord(actual: ProcessedRecord, expected: ProcessedRecord): void {
  expect(actual.recordId).toBe(expected.recordId);
  expect(actual.label).toBe(expected.label);
  expect(actual.split).toBe(expected.split);
  expect(actual.fs).toBe(expected.fs);
  expect(actual.channels.map((c) => [c.name, c.role])).toEqual(expected.channels.map((c) => [c.name, c.role]));
  actual.channels.forEach((c, k) => expect(firstDiff(c.samples, expected.channels[k]!.samples)).toBe(-1));
}

// --- Synthetic records -------------------------------------------------------

const sampleValue = fc.oneof(
  { weight: 8, arbitrary: fc.double({ min: -500, max: 500, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, -0, 1e300, -1e300) },
);

/** A channel: a short random pattern tiled over N samples, with optional samples after Onset. */
const channelArb = (name: string) =>
  fc
    .record({
      role: fc.constantFrom(...ROLES),
      pattern: fc.array(sampleValue, { minLength: 1, maxLength: 40 }),
      extra: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 300 }) }),
    })
    .map(({ role, pattern, extra }): Channel => {
      const s = new Float64Array(N + extra);
      for (let i = 0; i < s.length; i++) s[i] = pattern[(i * 7 + (i >> 5)) % pattern.length]!;
      return { name, role, samples: s };
    });

const syntheticRecordArb: fc.Arbitrary<ProcessedRecord> = fc
  .record({
    n: fc.integer({ min: 1, max: 5 }),
    label: fc.boolean(),
    split: fc.constantFrom("dev" as const, "test" as const),
  })
  .chain(({ n, label, split }) =>
    fc
      .tuple(...Array.from({ length: n }, (_, k) => channelArb(`ch${k}`)))
      .map((channels): ProcessedRecord => ({ recordId: "synthetic", label, split, fs: 125, channels })),
  );

const recordArb: fc.Arbitrary<ProcessedRecord> = fc.oneof(fc.constantFrom(...realRecords), syntheticRecordArb);

// --- Attack parameters -------------------------------------------------------

const startArb = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(ONSET - 30, ONSET - 16, ONSET - 8, ONSET) },
  { weight: 4, arbitrary: fc.double({ min: ONSET - 30, max: ONSET, noNaN: true }) },
  // Exact sample times, where an off-by-one at the start boundary would show.
  { weight: 2, arbitrary: fc.integer({ min: 0, max: N }).map((i) => i / FS) },
);

const attackArb = fc.record({
  fn: fc.constantFrom(...ATTACK_FAMILIES) as fc.Arbitrary<NamedPossession<AttackFamilyName>>,
  startSec: startArb,
  strength: fc.double({ min: 0, max: 1, noNaN: true }),
  seed: fc.integer(),
  ghost: fc.record({
    rateBpm: fc.double({ min: 30, max: 200, noNaN: true }),
    jitter: fc.double({ min: 0, max: 0.2, noNaN: true }),
  }) as fc.Arbitrary<GhostParams>,
});

const caseArb = recordArb.chain((rec) =>
  fc.record({
    rec: fc.constant(rec),
    target: fc.constantFrom(...rec.channels.map((c) => c.name)),
    attack: attackArb,
  }),
);

describe("possession purity and locality (Property 13)", () => {
  it("loads the real records", () => {
    expect(realRecords.length).toBe(122);
  });

  it("Property 13: input unchanged; only the target channel at or after start changes; counts kept", () => {
    fc.assert(
      fc.property(caseArb, ({ rec, target, attack }) => {
        const before = snapshot(rec);
        const { fn, startSec, strength, seed, ghost } = attack;
        const out = fn(rec, target, startSec, strength, seed, ghost);

        // Purity: the input record is unchanged and a new record is returned.
        expectSameRecord(rec, before);
        expect(out).not.toBe(rec);

        // Identity fields and channel list carried through.
        expect(out.recordId).toBe(before.recordId);
        expect(out.label).toBe(before.label);
        expect(out.split).toBe(before.split);
        expect(out.fs).toBe(before.fs);
        expect(out.channels.map((c) => [c.name, c.role])).toEqual(before.channels.map((c) => [c.name, c.role]));

        out.channels.forEach((c, k) => {
          const orig = before.channels[k]!.samples;
          // Sample counts kept on every channel.
          expect(c.samples.length).toBe(orig.length);
          if (c.name !== target) {
            // Non-target channels identical.
            expect(firstDiff(c.samples, orig)).toBe(-1);
          } else {
            // Target: every sample before the start time (i / fs < startSec) unchanged.
            let firstChanged = 0;
            while (firstChanged < orig.length && firstChanged / FS < startSec) firstChanged++;
            expect(firstDiff(c.samples, orig, 0, firstChanged)).toBe(-1);
          }
        });
      }),
      // 375 runs over 5 families keeps about 75 runs per family, as before with 4 families.
      { numRuns: 375 },
    );
  }, 60_000); // 375 runs over real records; explicit timeout so concurrent runs don't hit the 5 s default
});
