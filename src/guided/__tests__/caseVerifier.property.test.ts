// Feature: guided-experience, Property 2: Default case is verified at runtime
// **Validates: Requirements 2.2, 2.6, 2.7**
//
// For all manifests and per-record engine results, the Case_Verifier selects a
// Default_Case only when that record passes the Default_Check, selects the
// Preferred_Default_Id whenever it passes the Default_Check, and the selection
// is deterministic for the same inputs.

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { ChannelReport, Explanation, ProcessedRecord, Role, Verdict } from "../../engine/index";
import type { AnalysisResult } from "../../data/analysis";
import type { Manifest } from "../../data/manifest";
import {
  PREFERRED_DEFAULT_ID,
  defaultCheck,
  verifyDefault,
  type AnalyseRecord,
  type LoadRecord,
} from "../caseVerifier";

// ── Stubbed engine result per record ─────────────────────────────────────
interface Stub {
  recordId: string;
  label: boolean;
  outcome: Verdict | "throw";
  loadFails: boolean;
  reports: ChannelReport[];
}

const roleArb: fc.Arbitrary<Role> = fc.constantFrom("ECG", "ABP", "PLETH");

const reportArb: fc.Arbitrary<ChannelReport> = fc
  .record({
    role: roleArb,
    trusted: fc.boolean(),
    silentWitness: fc.boolean(),
    failedCheck: fc.option(fc.integer({ min: 1, max: 6 }), { nil: null }),
    beatsFound: fc.integer({ min: 0, max: 40 }),
    heartRateBpm: fc.option(fc.integer({ min: 20, max: 220 }), { nil: null }),
    longestGapSec: fc.double({ min: 0, max: 16, noNaN: true }),
  })
  .map((r) => ({
    name: r.role === "ECG" ? "II" : r.role,
    role: r.role,
    trusted: r.trusted,
    silentWitness: r.trusted ? false : r.silentWitness,
    failedCheck: r.trusted ? null : r.failedCheck,
    failedCheckName: r.trusted || r.failedCheck === null ? null : `check-${r.failedCheck}`,
    beatsFound: r.beatsFound,
    heartRateBpm: r.heartRateBpm,
    longestGapSec: r.longestGapSec,
  }));

// Ids drawn from a small pool that always contains the preferred id, so it is
// present, absent, passing and failing across runs.
const idPool = [PREFERRED_DEFAULT_ID, "a103l", "a104s", "a105l", "a109l", "a123l", "a134s", "a142s", "a145l", "a152s"];

const stubBodyArb = fc.record({
  label: fc.boolean(),
  outcome: fc.constantFrom<Verdict | "throw">("SUPPRESS", "RETAIN", "throw"),
  loadFails: fc.boolean(),
  reports: fc.array(reportArb, { minLength: 1, maxLength: 4 }),
});

const worldArb: fc.Arbitrary<Stub[]> = fc
  .uniqueArray(fc.constantFrom(...idPool), { minLength: 0, maxLength: idPool.length })
  .chain((ids) =>
    fc.tuple(...ids.map(() => stubBodyArb)).map((bodies) => ids.map((recordId, i) => ({ recordId, ...bodies[i]! }))),
  );

function build(stubs: Stub[]) {
  const byId = new Map(stubs.map((s) => [s.recordId, s]));
  const manifest: Manifest = {
    generatedWith: "property-test",
    counts: { trueDev: 0, falseDev: 0, trueTest: 0, falseTest: 0 },
    records: stubs.map((s) => ({ recordId: s.recordId, label: s.label, split: "dev", channels: [] })),
  };
  const load: LoadRecord = async (id) => {
    const s = byId.get(id);
    if (!s || s.loadFails) throw new Error(`cannot load ${id}`);
    // Like the answer-blind adapter path: the label is on the record but the stub engine ignores it.
    return { recordId: id, label: s.label, split: "dev", fs: 125, channels: [] } as ProcessedRecord;
  };
  const analyse: AnalyseRecord = (rec): AnalysisResult => {
    const s = byId.get(rec.recordId);
    if (!s) throw new Error(`no stub for ${rec.recordId}`);
    if (s.outcome === "throw") return { ok: false, recordId: rec.recordId, message: "Engine error", detail: "stub throw" };
    const explanation: Explanation = { channelReports: s.reports, rule: { id: "stub-rule", text: "stub" } };
    return { ok: true, recordId: rec.recordId, verdict: s.outcome, explanation, naive: {} as never, beats: {} };
  };
  return { manifest, load, analyse, byId };
}

/** The Default_Check as seen from the stub world: loads, engine returns, label false, SUPPRESS. */
function passes(s: Stub): boolean {
  return !s.loadFails && s.outcome !== "throw" && defaultCheck(s.label, s.outcome);
}

describe("Property 2 (P-G2): Default case is verified at runtime", () => {
  it("selects only verified records, prefers the preferred id when it passes, and is deterministic", async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, async (stubs) => {
        const w = build(stubs);
        const warnsA: string[] = [];
        const warnsB: string[] = [];
        const a = await verifyDefault(w.manifest, w.load, w.analyse, { warn: (m) => warnsA.push(m) });
        const b = await verifyDefault(w.manifest, w.load, w.analyse, { warn: (m) => warnsB.push(m) });

        // Selected only if it passes the Default_Check (Req 2.2, 2.7).
        if (a.ok) {
          const s = w.byId.get(a.record.recordId);
          expect(s).toBeDefined();
          expect(passes(s!)).toBe(true);
          expect(a.analysis.recordId).toBe(a.record.recordId);
          expect(a.analysis.verdict).toBe("SUPPRESS");
          expect(defaultCheck(s!.label, a.analysis.verdict)).toBe(true);
        } else {
          // Nothing selected only when no record passes (Req 2.5).
          expect(stubs.some(passes)).toBe(false);
        }

        // Preferred id wins whenever it passes the Default_Check (Req 2.7).
        const pref = w.byId.get(PREFERRED_DEFAULT_ID);
        if (pref && passes(pref)) {
          expect(a.ok && a.record.recordId).toBe(PREFERRED_DEFAULT_ID);
          expect(warnsA).toHaveLength(0);
        } else {
          expect(warnsA).toHaveLength(1);
          expect(warnsA[0]).toContain(PREFERRED_DEFAULT_ID);
        }

        // Deterministic for the same inputs (Req 2.6).
        expect(b.ok).toBe(a.ok);
        if (a.ok && b.ok) expect(b.record.recordId).toBe(a.record.recordId);
        expect(warnsB).toEqual(warnsA);
      }),
      { numRuns: 200 },
    );
  });
});
