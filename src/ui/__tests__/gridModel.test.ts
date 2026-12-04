import { describe, expect, it } from "vitest";
import type { Verdict } from "../../engine/index";
import {
  CONDITIONS,
  SPLITS,
  type Benchmark,
  type BenchmarkMetrics,
  type BenchmarkOffender,
  type BenchmarkRecord,
  type ConditionName,
} from "../../data/benchmark";
import type { Manifest } from "../../data/manifest";
import { t } from "../../strings";
import { buildGrid, cellOutcome, cellState, gridView } from "../gridModel";

// Small hand-built fixtures; numbers are arbitrary and unrelated to benchmark.json.

const m = (tp: number, fn: number, tn: number, fp: number, extra: Partial<BenchmarkMetrics> = {}): BenchmarkMetrics => ({
  tp,
  fn,
  tn,
  fp,
  falseAlarmsCaught: 0.25,
  trueAlarmsMissed: fn,
  physionetScore: 0.5,
  ...extra,
});

const rec = (
  recordId: string,
  label: boolean,
  split: "dev" | "test",
  banshee: Partial<Record<ConditionName, Verdict>> = {},
): BenchmarkRecord => {
  const conditions = {} as BenchmarkRecord["conditions"];
  for (const c of CONDITIONS) {
    conditions[c] = {
      banshee: { verdict: banshee[c] ?? "RETAIN", ruleId: `rule-${c}`, ruleText: `Rule text for ${c}` },
      naive: { verdict: "SUPPRESS", ruleId: "naive-any" },
    };
  }
  return { recordId, label, split, conditions };
};

function fixture(over: Partial<Benchmark> = {}): Benchmark {
  const metrics = {} as Benchmark["metrics"];
  SPLITS.forEach((s, si) => {
    metrics[s] = {} as Benchmark["metrics"][typeof s];
    CONDITIONS.forEach((c, ci) => {
      metrics[s][c] = {
        banshee: m(3 + si, ci, 7 + ci, 2, { physionetScore: 0.1 * (ci + 1) }),
        naive: m(1, 2 + si, 9, ci, { falseAlarmsCaught: null, physionetScore: null }),
      };
    });
  });
  return {
    generatedAt: "2026-01-02T03:04:05.000Z",
    conditions: [...CONDITIONS],
    records: [
      rec("zz1", true, "dev"),
      rec("zz2", false, "dev", { clean: "SUPPRESS" }),
      rec("zz3", true, "test", { noise: "SUPPRESS" }),
    ],
    metrics,
    vetoCost: { dev: 4 },
    gridTrueAlarmsSuppressed: [],
    fnSweep: { attacks: 321, trueAlarmsSuppressed: [] },
    ...over,
  };
}

const manifest = (ids: string[]): Manifest => ({
  generatedWith: "test",
  records: ids.map((recordId) => ({ recordId, label: false, split: "dev", channels: [] })),
  counts: { trueDev: 0, falseDev: 0, trueTest: 0, falseTest: 0 },
});

const offender = (recordId: string, condition: string): BenchmarkOffender => ({
  recordId,
  split: "test",
  condition,
  possession: null,
  ruleId: "r",
  ruleText: "stored rule",
});

describe("buildGrid numbers", () => {
  it("copies every metric per split, condition and filter, with N = tp + fn", () => {
    const b = fixture();
    const g = buildGrid(b, manifest(["zz1", "zz2", "zz3"]));
    expect(g.rows.map((r) => r.condition)).toEqual([...CONDITIONS]);
    for (const row of g.rows) {
      for (const s of SPLITS) {
        for (const f of ["banshee", "naive"] as const) {
          const stored = b.metrics[s][row.condition][f];
          const shown = row.metrics[s][f];
          expect(shown).toMatchObject(stored);
          expect(shown.trueAlarms).toBe(stored.tp + stored.fn);
          expect(shown.missedText).toBe(`${stored.trueAlarmsMissed} of ${stored.tp + stored.fn} true alarms missed`);
        }
      }
    }
  });

  it("shows stored trueAlarmsMissed as X even if it disagrees with fn", () => {
    const b = fixture();
    b.metrics.dev.clean.banshee = m(5, 1, 0, 0, { trueAlarmsMissed: 2 });
    const shown = buildGrid(b, manifest([])).rows[0]!.metrics.dev.banshee;
    expect(shown.trueAlarmsMissed).toBe(2);
    expect(shown.missedText).toBe("2 of 6 true alarms missed");
  });

  it("copies veto cost, FN sweep and generatedAt", () => {
    const b = fixture({ fnSweep: { attacks: 321, trueAlarmsSuppressed: [offender("zz1", "ghostPulse")] } });
    const g = buildGrid(b, manifest([]));
    expect(g.generatedAt).toBe(b.generatedAt);
    expect(g.generatedAtText).toContain(b.generatedAt);
    expect(g.vetoDevCost).toBe(4);
    expect(g.vetoDevCostText).toBe(t("metric.vetoDevCost", { count: 4 }));
    expect(g.fnSweep).toEqual({ attacks: 321, missed: 1, text: t("metric.fnSweep", { attacks: 321, missed: 1 }) });
  });
});

describe("cell states", () => {
  it("looks up the four Label × verdict combinations", () => {
    expect(cellOutcome(true, "RETAIN")).toBe("trueRetained");
    expect(cellOutcome(true, "SUPPRESS")).toBe("trueSuppressed");
    expect(cellOutcome(false, "SUPPRESS")).toBe("falseSuppressed");
    expect(cellOutcome(false, "RETAIN")).toBe("falseRetained");
    expect(cellState(true, "RETAIN")).toBe("correct");
    expect(cellState(true, "SUPPRESS")).toBe("missedTrueAlarm");
    expect(cellState(false, "SUPPRESS")).toBe("correct");
    expect(cellState(false, "RETAIN")).toBe("retainedFalseAlarm");
  });

  it("labels every cell in text and fills the tooltip from stored fields", () => {
    const g = buildGrid(fixture(), manifest(["zz3", "zz1", "zz2"]));
    const clean = g.strips[0]!;
    expect(clean.condition).toBe("clean");
    expect(clean.cells.map((c) => c.recordId)).toEqual(["zz3", "zz1", "zz2"]);
    expect(clean.cells.map((c) => c.stateText)).toEqual(["correct", "correct", "correct"]);
    const noise = g.strips.find((s) => s.condition === "noise")!;
    const missed = noise.cells.find((c) => c.recordId === "zz3")!;
    expect(missed.stateText).toBe("MISSED TRUE ALARM");
    expect(missed.tooltip).toEqual({
      record: "Record zz3",
      split: "Split: test",
      expertLabel: t("label.expertTrue"),
      banshee: "Banshee: SUPPRESS",
      naive: "Naive filter: SUPPRESS",
      rule: "Rule: Rule text for noise",
      ruleId: "rule: rule-noise",
    });
    const retainedFalse = noise.cells.find((c) => c.recordId === "zz2")!;
    expect(retainedFalse.stateText).toBe("retained false alarm");
    for (const s of g.strips) for (const c of s.cells) expect(c.stateText.length).toBeGreaterThan(0);
  });

  it("keeps benchmark records missing from the manifest, after manifest order", () => {
    const g = buildGrid(fixture(), manifest(["zz2", "other"]));
    expect(g.strips[0]!.cells.map((c) => c.recordId)).toEqual(["zz2", "zz1", "zz3"]);
    expect(g.recordCount).toBe(3);
  });
});

describe("missed-true-alarm list", () => {
  it("is empty when no true alarm is SUPPRESSed", () => {
    const b = fixture({ records: [rec("zz1", true, "dev"), rec("zz2", false, "dev", { clean: "SUPPRESS" })] });
    expect(buildGrid(b, manifest([])).missed).toEqual([]);
  });

  it("lists grid cells, stored grid offenders not covered by a cell, and FN sweep suppressions", () => {
    const b = fixture({
      gridTrueAlarmsSuppressed: [offender("zz3", "noise"), offender("zz1", "freeze")],
      fnSweep: { attacks: 10, trueAlarmsSuppressed: [offender("zz1", "pulseShapedNoise")] },
    });
    const missed = buildGrid(b, manifest([])).missed;
    expect(missed.map((e) => [e.source, e.recordId, e.condition])).toEqual([
      ["grid", "zz3", "noise"],
      ["grid", "zz1", "freeze"],
      ["fnSweep", "zz1", "pulseShapedNoise"],
    ]);
    expect(missed[0]!.text).toBe("zz3 under noise");
    expect(missed[0]!.ruleText).toBe("Rule text for noise");
    expect(missed[2]!.text).toBe("zz1 under pulse-shaped noise");
  });
});

describe("gridView", () => {
  it("is the no-results state when the benchmark is missing", () => {
    const v = gridView({ status: "missing", reason: "HTTP 404" }, manifest([]));
    expect(v).toEqual({ status: "missing", message: t("grid.missing"), reason: "HTTP 404" });
  });

  it("builds the grid when loaded", () => {
    const b = fixture();
    expect(gridView({ status: "loaded", benchmark: b }, manifest([]))).toEqual(buildGrid(b, manifest([])));
  });
});
