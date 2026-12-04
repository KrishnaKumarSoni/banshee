// Feature: haunted-ward, Property 3: For any ChannelReport, witnessClass returns exactly one of
// "Alibi witness" (when trusted), "Silent witness" (when not trusted and silentWitness), or
// "No evidence" (otherwise); the Witness_Card view model shows checkPhrase(failedCheck) if and only
// if failedCheck is not null, shows "—" if and only if heartRateBpm is null, and shows
// longestGapSec rounded to one decimal place.
//
// **Validates: Requirements 4.3**

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { ChannelReport, Role } from "../../engine/index";
import { checkPhrase, witnessCardModel, witnessClass } from "../witness";

const NUM_RUNS = 200;

const roleArb: fc.Arbitrary<Role> = fc.constantFrom("ECG", "ABP", "PLETH");

// Mostly the engine's real check numbers 1-6, plus any integer because the engine
// types failedCheck as `number | null`.
const failedCheckArb: fc.Arbitrary<number | null> = fc.oneof(
  { weight: 2, arbitrary: fc.constant(null) },
  { weight: 4, arbitrary: fc.integer({ min: 1, max: 6 }) },
  { weight: 1, arbitrary: fc.integer({ min: -1000, max: 1000 }) },
);

const channelReportArb: fc.Arbitrary<ChannelReport> = fc.record(
  {
    name: fc.string({ maxLength: 12 }),
    role: roleArb,
    trusted: fc.boolean(),
    silentWitness: fc.boolean(),
    failedCheck: failedCheckArb,
    failedCheckName: fc.option(fc.string({ maxLength: 20 }), { nil: null }),
    failureDetail: fc.string({ maxLength: 20 }),
    beatsFound: fc.nat({ max: 500 }),
    heartRateBpm: fc.option(fc.double({ min: 0, max: 400, noNaN: true }), { nil: null }),
    longestGapSec: fc.double({ min: 0, max: 30, noNaN: true }),
  },
  { requiredKeys: ["name", "role", "trusted", "silentWitness", "failedCheck", "failedCheckName", "beatsFound", "heartRateBpm", "longestGapSec"] },
);

describe("Property 3: witness class mapping is total and faithful", () => {
  it("witnessClass follows trusted, then silentWitness, then No evidence", () => {
    fc.assert(
      fc.property(channelReportArb, (r) => {
        const expected = r.trusted ? "Alibi witness" : r.silentWitness ? "Silent witness" : "No evidence";
        expect(witnessClass(r)).toBe(expected);
        expect(witnessCardModel(r).witnessClass).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("card model is faithful to failedCheck, heartRateBpm and longestGapSec", () => {
    fc.assert(
      fc.property(channelReportArb, (r) => {
        const m = witnessCardModel(r);

        // Failed check shown iff failedCheck is not null; check phrase when it is a known check.
        if (r.failedCheck === null) {
          expect(m.failedCheck).toBeNull();
        } else {
          expect(m.failedCheck).not.toBeNull();
          expect(m.failedCheck?.trim()).not.toBe("");
          const phrase = checkPhrase(r.failedCheck);
          if (r.failedCheck >= 1 && r.failedCheck <= 6 && Number.isInteger(r.failedCheck)) {
            expect(phrase).not.toBeNull();
            expect(m.failedCheck).toBe(phrase);
          } else if (phrase === null) {
            expect(m.failedCheck).toBe(r.failedCheckName?.trim() ? r.failedCheckName : "—");
          }
        }

        // "—" iff heartRateBpm is null.
        expect(m.heartRate === "—").toBe(r.heartRateBpm === null);
        if (r.heartRateBpm !== null) {
          expect(m.heartRate).toBe(`${Math.round(r.heartRateBpm)} bpm`);
        }

        // Longest gap to one decimal place.
        expect(m.longestGap).toBe(`${r.longestGapSec.toFixed(1)} s`);
        expect(m.longestGap).toMatch(/^\d+\.\d s$/);
        const shown = Number.parseFloat(m.longestGap);
        expect(Math.abs(shown - r.longestGapSec)).toBeLessThanOrEqual(0.05 + 1e-9);

        // Identity fields copied unchanged.
        expect(m.name).toBe(r.name);
        expect(m.role).toBe(r.role);
        expect(m.beatsFound).toBe(String(r.beatsFound));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
