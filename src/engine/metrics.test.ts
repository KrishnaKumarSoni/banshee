// Unit tests for the Metrics_Calculator (Req 11.1-11.3).
// The counting-invariant property (Property 15) is task 8.2.
import { describe, expect, it } from "vitest";
import { computeMetrics } from "./metrics";
import type { Verdict } from "./types";

describe("computeMetrics", () => {
  it("counts TP, FN, TN, FP with a true alarm as the positive (11.1)", () => {
    const labels = [true, true, false, false, false];
    const verdicts: Verdict[] = ["RETAIN", "SUPPRESS", "SUPPRESS", "RETAIN", "SUPPRESS"];
    const m = computeMetrics(labels, verdicts);
    expect(m).toMatchObject({ tp: 1, fn: 1, tn: 2, fp: 1, trueAlarmsMissed: 1 });
  });

  it("computes false alarms caught and the PhysioNet score (11.2)", () => {
    // 3 TP, 0 FN, 6 TN, 4 FP
    const labels = [...Array(3).fill(true), ...Array(10).fill(false)];
    const verdicts: Verdict[] = [
      ...Array<Verdict>(3).fill("RETAIN"),
      ...Array<Verdict>(6).fill("SUPPRESS"),
      ...Array<Verdict>(4).fill("RETAIN"),
    ];
    const m = computeMetrics(labels, verdicts);
    expect(m.falseAlarmsCaught).toBeCloseTo(6 / 10, 12);
    expect(m.trueAlarmsMissed).toBe(0);
    expect(m.physionetScore).toBeCloseTo(9 / 13, 12);
  });

  it("weights a missed true alarm 5x in the PhysioNet score", () => {
    const m = computeMetrics([true, false], ["SUPPRESS", "SUPPRESS"]);
    // TP=0, TN=1, FP=0, FN=1 -> 1 / (1 + 5)
    expect(m.physionetScore).toBeCloseTo(1 / 6, 12);
  });

  it("reports null on zero denominators (11.3)", () => {
    const empty = computeMetrics([], []);
    expect(empty).toEqual({
      tp: 0,
      fn: 0,
      tn: 0,
      fp: 0,
      falseAlarmsCaught: null,
      trueAlarmsMissed: 0,
      physionetScore: null,
    });
    // Only true alarms: no false alarms, so falseAlarmsCaught is null, score is defined.
    const onlyTrue = computeMetrics([true], ["RETAIN"]);
    expect(onlyTrue.falseAlarmsCaught).toBeNull();
    expect(onlyTrue.physionetScore).toBe(1);
  });

  it("throws when labels and verdicts differ in length", () => {
    expect(() => computeMetrics([true], [])).toThrow(/differ in length/);
  });
});
