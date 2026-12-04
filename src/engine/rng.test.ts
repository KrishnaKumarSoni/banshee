import { describe, expect, it } from "vitest";
import { createRng, mulberry32Step } from "./rng";
import { SPEC, THRESHOLDS } from "./thresholds";

describe("Seeded_RNG", () => {
  it("gives identical streams for the same seed", () => {
    const a = createRng(2015);
    const b = createRng(2015);
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it("gives different streams for different seeds", () => {
    const a = createRng(1);
    const b = createRng(2);
    const sa = Array.from({ length: 10 }, () => a.next());
    const sb = Array.from({ length: 10 }, () => b.next());
    expect(sa).not.toEqual(sb);
  });

  it("step function is pure and stays in [0, 1)", () => {
    expect(mulberry32Step(42)).toEqual(mulberry32Step(42));
    const r = createRng(7);
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("int stays within inclusive bounds", () => {
    const r = createRng(3);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(-2, 2);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThanOrEqual(2);
    }
  });
});

describe("thresholds", () => {
  it("tags every threshold tunedOn dev", () => {
    for (const th of Object.values(THRESHOLDS)) expect(th.tunedOn).toBe("dev");
  });

  it("spec constants are consistent", () => {
    expect(SPEC.FS_HZ * SPEC.ONSET_SEC).toBe(SPEC.SAMPLES_PER_CHANNEL);
    expect(SPEC.EVIDENCE_WINDOW_END_SEC - SPEC.EVIDENCE_WINDOW_START_SEC).toBe(SPEC.EVIDENCE_WINDOW_SEC);
  });
});
