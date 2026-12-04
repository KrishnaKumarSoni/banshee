// Feature: haunted-ward, Property 5: Grid numbers equal benchmark.json
//
// For any generated valid Benchmark object, every number in buildGrid(benchmark, manifest)
// (each metric per split, condition and filter; "X of N" counts; FN sweep attacks and
// missed count; veto dev cost) and the generatedAt text equal the corresponding values
// in the input object.
//
// **Validates: Requirements 8.2, 8.5, 8.6**

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { Verdict } from "../../engine/index";
import {
  CONDITIONS,
  SPLITS,
  parseBenchmark,
  type Benchmark,
  type BenchmarkConditionResult,
  type BenchmarkMetrics,
  type BenchmarkOffender,
  type BenchmarkPossession,
  type BenchmarkRecord,
  type ConditionName,
} from "../../data/benchmark";
import type { Manifest } from "../../data/manifest";
import { FILTERS, buildGrid } from "../gridModel";

const NUM_RUNS = 200;

// ---- arbitraries: valid Benchmark objects (exactly the fields parseBenchmark keeps) ----

const countArb = fc.oneof(fc.nat({ max: 200 }), fc.nat({ max: 1_000_000_000 }));

/** Finite doubles that survive JSON (no NaN, no Infinity, no -0). */
const finiteArb = fc.double({ noNaN: true, noDefaultInfinity: true }).map((x) => (Object.is(x, -0) ? 0 : x));

const ratioOrNullArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 3, arbitrary: fc.double({ min: 0, max: 1, noNaN: true }).map((x) => (Object.is(x, -0) ? 0 : x)) },
  { weight: 1, arbitrary: finiteArb },
);

// trueAlarmsMissed is independent of fn on purpose: the grid must show the stored X.
const metricsArb: fc.Arbitrary<BenchmarkMetrics> = fc.record({
  tp: countArb,
  fn: countArb,
  tn: countArb,
  fp: countArb,
  falseAlarmsCaught: ratioOrNullArb,
  trueAlarmsMissed: countArb,
  physionetScore: ratioOrNullArb,
});

const verdictArb: fc.Arbitrary<Verdict> = fc.constantFrom("RETAIN", "SUPPRESS");
const splitArb = fc.constantFrom("dev" as const, "test" as const);
const nonEmptyArb = fc.string({ minLength: 1, maxLength: 16 });
const recordIdArb = fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/);

const conditionResultArb: fc.Arbitrary<BenchmarkConditionResult> = fc.record({
  banshee: fc.record({ verdict: verdictArb, ruleId: nonEmptyArb, ruleText: nonEmptyArb }),
  naive: fc.record({ verdict: verdictArb, ruleId: nonEmptyArb }),
});

function perConditionArb<T>(arb: fc.Arbitrary<T>): fc.Arbitrary<Record<ConditionName, T>> {
  return fc.tuple(...CONDITIONS.map(() => arb)).map((vals) => {
    const out = {} as Record<ConditionName, T>;
    CONDITIONS.forEach((c, i) => (out[c] = vals[i]!));
    return out;
  });
}

const recordsArb: fc.Arbitrary<BenchmarkRecord[]> = fc
  .uniqueArray(recordIdArb, { minLength: 1, maxLength: 8 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((recordId) =>
        fc.record({
          recordId: fc.constant(recordId),
          label: fc.boolean(),
          split: splitArb,
          conditions: perConditionArb(conditionResultArb),
        }),
      ),
    ),
  );

const possessionArb: fc.Arbitrary<BenchmarkPossession | null> = fc.option(
  fc.record({
    family: nonEmptyArb,
    channel: nonEmptyArb,
    startSec: finiteArb,
    startBeforeOnsetSec: finiteArb,
    strength: finiteArb,
    seed: finiteArb,
    ghost: fc.option(fc.record({ rateBpm: finiteArb, jitter: finiteArb })),
  }),
);

const offenderArb: fc.Arbitrary<BenchmarkOffender> = fc.record({
  recordId: recordIdArb,
  split: splitArb,
  condition: nonEmptyArb,
  possession: possessionArb,
  ruleId: nonEmptyArb,
  ruleText: fc.string({ maxLength: 16 }),
});

const benchmarkArb: fc.Arbitrary<Benchmark> = fc.record({
  generatedAt: nonEmptyArb,
  conditions: fc.shuffledSubarray([...CONDITIONS], { minLength: CONDITIONS.length }),
  records: recordsArb,
  metrics: fc.record({
    dev: perConditionArb(fc.record({ banshee: metricsArb, naive: metricsArb })),
    test: perConditionArb(fc.record({ banshee: metricsArb, naive: metricsArb })),
  }),
  vetoCost: fc.record({ dev: countArb }),
  gridTrueAlarmsSuppressed: fc.array(offenderArb, { maxLength: 4 }),
  fnSweep: fc.record({ attacks: countArb, trueAlarmsSuppressed: fc.array(offenderArb, { maxLength: 6 }) }),
});

/** A manifest listing some of the benchmark's records (in any order) plus unrelated ids. */
const manifestArb = (b: Benchmark): fc.Arbitrary<Manifest> =>
  fc
    .tuple(fc.shuffledSubarray(b.records.map((r) => r.recordId)), fc.uniqueArray(fc.stringMatching(/^m[0-9]{1,4}$/), { maxLength: 3 }))
    .map(([ids, extra]) => ({
      generatedWith: "property-test",
      records: [...ids, ...extra].map((recordId) => ({ recordId, label: false, split: "dev" as const, channels: [] })),
      counts: { trueDev: 0, falseDev: 0, trueTest: 0, falseTest: 0 },
    }));

const benchAndManifestArb = benchmarkArb.chain((b) => fc.tuple(fc.constant(b), manifestArb(b)));

/** Every run of digits in a text, as numbers. */
const numbersIn = (text: string): number[] => (text.match(/\d+/g) ?? []).map(Number);

describe("Property 5: Grid numbers equal benchmark.json", () => {
  it("generated benchmarks are valid: they round-trip through parseBenchmark unchanged", () => {
    fc.assert(
      fc.property(benchmarkArb, (b) => {
        const parsed = parseBenchmark(JSON.parse(JSON.stringify(b)));
        expect(parsed.ok ? null : parsed.reason).toBeNull();
        if (parsed.ok) expect(parsed.benchmark).toEqual(b);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("every number shown in the grid equals the stored field", () => {
    fc.assert(
      fc.property(benchAndManifestArb, ([raw, manifest]) => {
        const parsed = parseBenchmark(JSON.parse(JSON.stringify(raw)));
        if (!parsed.ok) throw new Error(`generator produced an invalid benchmark: ${parsed.reason}`);
        const b = parsed.benchmark;
        const g = buildGrid(b, manifest);

        // One row per condition, in grid order.
        expect(g.rows.map((r) => r.condition)).toEqual([...CONDITIONS]);

        for (const row of g.rows) {
          for (const s of SPLITS) {
            for (const f of FILTERS) {
              const stored = b.metrics[s][row.condition][f];
              const shown = row.metrics[s][f];
              expect(shown.tp).toBe(stored.tp);
              expect(shown.fn).toBe(stored.fn);
              expect(shown.tn).toBe(stored.tn);
              expect(shown.fp).toBe(stored.fp);
              expect(shown.falseAlarmsCaught).toBe(stored.falseAlarmsCaught);
              expect(shown.physionetScore).toBe(stored.physionetScore);
              // X = stored trueAlarmsMissed, N = stored tp + fn.
              const x = stored.trueAlarmsMissed;
              const n = stored.tp + stored.fn;
              expect(shown.trueAlarmsMissed).toBe(x);
              expect(shown.trueAlarms).toBe(n);
              expect(numbersIn(shown.missedText)).toEqual([x, n]);
              expect(shown.missedText).toBe(`${x} of ${n} true alarms missed`);
            }
          }
        }

        // FN sweep: attacks and missed count as stored.
        const sweepMissed = b.fnSweep.trueAlarmsSuppressed.length;
        expect(g.fnSweep.attacks).toBe(b.fnSweep.attacks);
        expect(g.fnSweep.missed).toBe(sweepMissed);
        expect(numbersIn(g.fnSweep.text)).toEqual([b.fnSweep.attacks, sweepMissed]);

        // Silent-witness veto dev cost as stored.
        expect(g.vetoDevCost).toBe(b.vetoCost.dev);
        expect(numbersIn(g.vetoDevCostText)).toEqual([b.vetoCost.dev]);

        // generatedAt copied verbatim.
        expect(g.generatedAt).toBe(b.generatedAt);
        expect(g.generatedAtText).toContain(b.generatedAt);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
