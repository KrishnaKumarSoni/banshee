import { describe, expect, it } from "vitest";
import type { Verdict } from "../../engine/index";
import { shouldWailLab } from "../labGate";

describe("shouldWailLab (Req 7.6, 10.4)", () => {
  it("is true only for a true asystole the naive filter silences while Banshee keeps screaming", () => {
    expect(shouldWailLab(true, "SUPPRESS", "RETAIN")).toBe(true);
  });

  it("is false whenever Banshee suppresses, even on a true asystole", () => {
    expect(shouldWailLab(true, "SUPPRESS", "SUPPRESS")).toBe(false);
    expect(shouldWailLab(true, "RETAIN", "SUPPRESS")).toBe(false);
  });

  it("is false when the naive filter also retains", () => {
    expect(shouldWailLab(true, "RETAIN", "RETAIN")).toBe(false);
  });

  it("is false for records not labelled true asystole", () => {
    expect(shouldWailLab(false, "SUPPRESS", "RETAIN")).toBe(false);
  });

  it("is false when the label or a verdict is unknown (loading or engine error)", () => {
    expect(shouldWailLab(null, "SUPPRESS", "RETAIN")).toBe(false);
    expect(shouldWailLab(true, null, "RETAIN")).toBe(false);
    expect(shouldWailLab(true, "SUPPRESS", null)).toBe(false);
  });

  it("matches the gate over every combination", () => {
    const labels = [true, false, null] as const;
    const verdicts: (Verdict | null)[] = ["RETAIN", "SUPPRESS", null];
    let hits = 0;
    for (const l of labels)
      for (const n of verdicts)
        for (const b of verdicts) {
          const want = l === true && n === "SUPPRESS" && b === "RETAIN";
          expect(shouldWailLab(l, n, b)).toBe(want);
          if (want) hits++;
        }
    expect(hits).toBe(1);
  });
});
