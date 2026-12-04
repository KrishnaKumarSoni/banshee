import { describe, expect, it } from "vitest";
import { decide } from "../src/engine/decision";
import { THRESHOLDS } from "../src/engine/thresholds";
import { loadDevRecords, loadRecords } from "./lib/loadRecords";
import { assertDevOnly, evaluateDev, loadDecideWithOverrides, parseOverride } from "./tune";

describe("tune.ts (Req 16.1)", () => {
  it("refuses any non-dev record", () => {
    const test = loadRecords("test").slice(0, 1);
    const first = test[0]!;
    expect(first.split).toBe("test");
    expect(() => assertDevOnly(test)).toThrow(/refuses/);
    expect(() => evaluateDev(test, decide)).toThrow(/refuses/);
    const dev = loadDevRecords().slice(0, 1);
    expect(() => assertDevOnly([...dev, ...test])).toThrow(first.recordId);
    expect(() => assertDevOnly(dev)).not.toThrow();
  });

  it("rejects unknown threshold names and bad values", () => {
    expect(() => parseOverride("BOGUS=1")).toThrow(/Unknown threshold/);
    expect(() => parseOverride("SHAPE_CORR=abc")).toThrow(/Bad value/);
    expect(parseOverride("SHAPE_CORR=0.5,0.9")).toEqual(["SHAPE_CORR", [0.5, 0.9]]);
  });

  it("overrides are script-local: current values reproduce the real engine, real thresholds untouched", async () => {
    const recs = loadDevRecords().slice(0, 6);
    const same = await loadDecideWithOverrides({ SHAPE_CORR: THRESHOLDS.SHAPE_CORR.value });
    try {
      for (const r of recs) {
        const input = { recordId: r.recordId, channels: r.channels };
        expect(same.decide(input)).toEqual(decide(input));
      }
    } finally {
      same.cleanup();
    }
    // An impossible correlation bar makes no channel pass check 6, so nothing is trusted.
    const strict = await loadDecideWithOverrides({ SHAPE_CORR: 2 });
    try {
      for (const r of recs) {
        const d = strict.decide({ recordId: r.recordId, channels: r.channels });
        expect(d.explanation.channelReports.every((c) => !c.trusted)).toBe(true);
        expect(d.verdict).toBe("RETAIN");
      }
    } finally {
      strict.cleanup();
    }
    expect(THRESHOLDS.SHAPE_CORR.value).toBe(0.7);
  });
});
