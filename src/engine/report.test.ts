import { describe, expect, it } from "vitest";
import { buildReport, evidenceBeats, heartRateBpm, longestGapSec } from "./report";
import { SPEC } from "./thresholds";
import type { Channel, TrustResult } from "./types";

const ch: Channel = { name: "ABP", role: "ABP", samples: new Float64Array(SPEC.SAMPLES_PER_CHANNEL) };
const trust: TrustResult = { trusted: false, silent: true, failedCheck: 4, name: "implausible rate" };

describe("longestGapSec", () => {
  it("is 16.0 s with no beats", () => {
    expect(longestGapSec([])).toBe(16.0);
  });

  it("is 16.0 s when beats lie only outside the Evidence_Window", () => {
    expect(longestGapSec([0.5, 5, 10, 13.99, 30, 31])).toBe(16.0);
  });

  it("with one beat takes the larger of start->beat and beat->Onset", () => {
    expect(longestGapSec([20])).toBeCloseTo(10, 12);
    expect(longestGapSec([25])).toBeCloseTo(11, 12);
  });

  it("counts a beat at exactly 14.0 s as inside the window (zero start gap)", () => {
    expect(evidenceBeats([14.0])).toEqual([14.0]);
    expect(longestGapSec([14.0])).toBe(16.0); // beat -> Onset
    expect(longestGapSec([14.0, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29])).toBeCloseTo(1, 12);
  });

  it("includes the gap from window start to the first beat", () => {
    expect(longestGapSec([19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29])).toBeCloseTo(5, 12);
  });

  it("includes the gap from the last beat to Onset", () => {
    expect(longestGapSec([14.5, 15.5, 16.5, 17.5, 18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5])).toBeCloseTo(5.5, 12);
  });

  it("finds an interior gap and ignores beats before the window", () => {
    expect(longestGapSec([2, 8, 14.5, 16, 17, 22, 23, 24, 25, 26, 27, 28, 29])).toBeCloseTo(5, 12);
  });

  it("does not depend on input order and drops non-finite times", () => {
    const sorted = [15, 17, 19, 21, 23, 25, 27, 29];
    expect(longestGapSec([...sorted].reverse())).toBe(longestGapSec(sorted));
    expect(longestGapSec([...sorted, NaN, Infinity])).toBe(longestGapSec(sorted));
  });
});

describe("heartRateBpm", () => {
  it("is null with no beats or one beat in the window", () => {
    expect(heartRateBpm([])).toBeNull();
    expect(heartRateBpm([20])).toBeNull();
    expect(heartRateBpm([1, 2, 3, 20])).toBeNull(); // only one in the window
  });

  it("is 60 / mean interval of window beats", () => {
    const beats = Array.from({ length: 16 }, (_, i) => 14 + i); // 1 s apart
    expect(heartRateBpm(beats)).toBeCloseTo(60, 9);
    expect(heartRateBpm([14, 14.5, 15])).toBeCloseTo(120, 9);
    expect(heartRateBpm([0, 1, 2, 20, 22])).toBeCloseTo(30, 9); // pre-window beats ignored
  });
});

describe("buildReport", () => {
  it("carries channel identity and trust result, and counts only window beats", () => {
    const r = buildReport(ch, [1, 2, 14, 15, 16], trust);
    expect(r).toEqual({
      name: "ABP",
      role: "ABP",
      trusted: false,
      silentWitness: true,
      failedCheck: 4,
      failedCheckName: "implausible rate",
      beatsFound: 3,
      heartRateBpm: 60,
      longestGapSec: 14,
    });
  });

  it("reports 16.0 s and null HR for a channel with no beats", () => {
    const r = buildReport(ch, [], { trusted: false, silent: false, failedCheck: 1, name: "flat" });
    expect(r.beatsFound).toBe(0);
    expect(r.heartRateBpm).toBeNull();
    expect(r.longestGapSec).toBe(16.0);
  });
});
