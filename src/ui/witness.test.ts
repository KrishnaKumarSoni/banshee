import { describe, expect, it } from "vitest";
import type { ChannelReport } from "../engine/index";
import { checkPhrase, witnessCardModel, witnessClass } from "./witness";

const base: ChannelReport = {
  name: "II",
  role: "ECG",
  trusted: false,
  silentWitness: false,
  failedCheck: 1,
  failedCheckName: "flat",
  beatsFound: 0,
  heartRateBpm: null,
  longestGapSec: 16,
};

describe("witnessClass", () => {
  it("maps trusted, silent and neither", () => {
    expect(witnessClass({ trusted: true, silentWitness: true })).toBe("Alibi witness");
    expect(witnessClass({ trusted: false, silentWitness: true })).toBe("Silent witness");
    expect(witnessClass({ trusted: false, silentWitness: false })).toBe("No evidence");
  });
});

describe("checkPhrase", () => {
  it("returns copy for 1-6 and null otherwise", () => {
    expect(checkPhrase(1)).toBe("flat or disconnected");
    expect(checkPhrase(5)).toBe("too regular to be a real heart (ghost pulse)");
    expect(checkPhrase(7)).toBeNull();
  });
});

describe("witnessCardModel", () => {
  it("lead-off ECG: no evidence, failed check phrase, HR dash, gap one decimal", () => {
    expect(witnessCardModel(base)).toEqual({
      name: "II",
      role: "ECG",
      witnessClass: "No evidence",
      failedCheck: "flat or disconnected",
      beatsFound: "0",
      heartRate: "—",
      longestGap: "16.0 s",
    });
  });

  it("trusted ABP: no failed check, HR in bpm", () => {
    const m = witnessCardModel({
      ...base,
      name: "ABP",
      role: "ABP",
      trusted: true,
      failedCheck: null,
      failedCheckName: null,
      beatsFound: 21,
      heartRateBpm: 78.6,
      longestGapSec: 0.84,
    });
    expect(m.witnessClass).toBe("Alibi witness");
    expect(m.failedCheck).toBeNull();
    expect(m.heartRate).toBe("79 bpm");
    expect(m.longestGap).toBe("0.8 s");
  });

  it("falls back to the engine check name for an unknown check number", () => {
    expect(witnessCardModel({ ...base, failedCheck: 9, failedCheckName: "odd" }).failedCheck).toBe("odd");
  });
});
