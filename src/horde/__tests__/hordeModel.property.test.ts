// Feature: haunted-ward, Property 8: Horde display mirrors HordeProgress
//
// **Validates: Requirements 9.2, 9.4, 9.6**

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { AttackFamilyName } from "../../engine";
import {
  MAX_LIVE_GHOSTS,
  attacksPerGhost,
  foldAll,
  ghostsForDelta,
  ghostsToSpawn,
  finalText,
} from "../hordeModel";
import type { HordeCounterexample, HordeProgress } from "../hordeTypes";

const NUM_RUNS = 200;

const FAMILIES: readonly AttackFamilyName[] = [
  "disconnect",
  "noise",
  "freeze",
  "ghostPulse",
  "pulseShapedNoise",
];

const counterexampleArb: fc.Arbitrary<HordeCounterexample> = fc.record(
  {
    recordId: fc.stringMatching(/^[a-z]\d{3}[sl]$/),
    family: fc.constantFrom(...FAMILIES),
    channel: fc.constantFrom("II", "V", "ABP", "PLETH"),
    startSec: fc.double({ min: 0, max: 30, noNaN: true }),
    strength: fc.double({ min: 0, max: 1, noNaN: true }),
    rate: fc.double({ min: 30, max: 200, noNaN: true }),
    jitter: fc.double({ min: 0, max: 0.2, noNaN: true }),
    seed: fc.nat(),
    property: fc.constantFrom("P1" as const, "P2" as const),
    label: fc.boolean(),
  },
  { requiredKeys: ["recordId", "family", "channel", "startSec", "strength", "seed", "property"] },
);

const perFamilyArb = fc.dictionary(fc.constantFrom(...FAMILIES), fc.nat({ max: 50_000 }));

/** Event without attacksTried; attacksTried is built from non-negative deltas. */
const eventBodyArb = fc.record({
  delta: fc.oneof(fc.constant(0), fc.nat({ max: 5_000 })),
  trueAlarmsSilenced: fc.oneof(fc.constant(0), fc.nat({ max: 20 })),
  p2Violations: fc.oneof(fc.constant(0), fc.nat({ max: 20 })),
  counterexamples: fc.oneof(
    { weight: 3, arbitrary: fc.constant<HordeCounterexample[]>([]) },
    { weight: 1, arbitrary: fc.array(counterexampleArb, { maxLength: 5 }) },
  ),
  perFamily: fc.option(perFamilyArb, { nil: undefined }),
});

const runArb = fc
  .record({
    budget: fc.oneof(fc.constantFrom(1_000, 10_000, 50_000), fc.integer({ min: 1, max: 100_000 })),
    bodies: fc.array(eventBodyArb, { minLength: 1, maxLength: 30 }),
  })
  .map(({ budget, bodies }) => {
    let attacks = 0;
    const events: HordeProgress[] = bodies.map(({ delta, perFamily, ...rest }) => {
      attacks += delta;
      const e: HordeProgress = { attacksTried: attacks, ...rest };
      if (perFamily !== undefined) e.perFamily = perFamily;
      return e;
    });
    return { budget, events, deltas: bodies.map((b) => b.delta) };
  });

describe("Property 8: Horde display mirrors HordeProgress", () => {
  it("counters equal the last event's fields", () => {
    fc.assert(
      fc.property(runArb, ({ budget, events }) => {
        const d = foldAll(budget, events);
        const last = events[events.length - 1]!;
        expect(d.counters).not.toBeNull();
        const c = d.counters!;
        expect(c.attacksTried).toBe(last.attacksTried);
        expect(c.trueAlarmsSilenced).toBe(last.trueAlarmsSilenced);
        expect(c.p2Violations).toBe(last.p2Violations);
        expect(c.counterexampleCount).toBe(last.counterexamples.length);
        expect(d.counterexamples).toEqual(last.counterexamples);
        if (last.perFamily) expect(c.perFamily).toEqual(last.perFamily);
        else expect(c.perFamily).toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("final text is clean only with zero reported violations, and uses the last attacksTried", () => {
    fc.assert(
      fc.property(runArb, fc.boolean(), ({ budget, events }, partial) => {
        const last = events[events.length - 1]!;
        const ft = finalText(foldAll(budget, events).counters!, partial);
        const fromResult = finalText(last, partial);
        expect(fromResult).toEqual(ft);

        const zero =
          last.trueAlarmsSilenced === 0 && last.p2Violations === 0 && last.counterexamples.length === 0;
        const cleanSentence = `No counterexample found in ${last.attacksTried} attacks`;
        expect(ft.clean).toBe(zero);
        if (zero) {
          expect(ft.headline).toBe(cleanSentence);
        } else {
          expect(ft.headline).not.toContain("No counterexample found");
          expect(ft.headline).toBe(
            `${last.counterexamples.length} counterexamples found in ${last.attacksTried} attacks: ` +
              `${last.trueAlarmsSilenced} true alarms silenced, ${last.p2Violations} alibis created by corruption`,
          );
        }
        if (partial) expect(ft.partialLabel).toBe(`Partial run: stopped after ${last.attacksTried} attacks`);
        else expect(ft.partialLabel).toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("ghosts requested = sum of ceil(delta / max(1, budget/2000)), zero for zero delta", () => {
    fc.assert(
      fc.property(runArb, ({ budget, events, deltas }) => {
        const apg = Math.max(1, budget / 2000);
        expect(attacksPerGhost(budget)).toBe(apg);
        let expected = 0;
        for (const delta of deltas) {
          const g = ghostsForDelta(delta, budget);
          expect(g).toBe(delta === 0 ? 0 : Math.ceil(delta / apg));
          expected += g;
        }
        const d = foldAll(budget, events);
        expect(d.ghostsRequested).toBe(expected);
        expect(d.lastSpawn).toBe(ghostsForDelta(deltas[deltas.length - 1]!, budget));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("live ghosts never exceed 300", () => {
    fc.assert(
      fc.property(
        runArb,
        fc.array(fc.nat({ max: 400 }), { minLength: 30, maxLength: 30 }),
        ({ budget, deltas }, deaths) => {
          let live = 0;
          deltas.forEach((delta, i) => {
            live = Math.max(0, live - deaths[i]!);
            const requested = ghostsForDelta(delta, budget);
            const spawned = ghostsToSpawn(requested, live);
            expect(spawned).toBeGreaterThanOrEqual(0);
            expect(spawned).toBeLessThanOrEqual(requested);
            live += spawned;
            expect(live).toBeLessThanOrEqual(MAX_LIVE_GHOSTS);
          });
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
