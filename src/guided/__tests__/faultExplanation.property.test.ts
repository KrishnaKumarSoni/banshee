// Feature: guided-experience, Property 3: Fault explanations match the engine
// **Validates: Requirements 11.1, 11.8**
//
// For all pairs of clean and faulted Explanations, the Fault_Explanation claims
// "changed" exactly when the two Verdicts differ, names only failed checks
// present in the faulted Fault_Target's report, and names as remaining proof
// only a channel trusted in the faulted Explanation.
//
// Checked twice: on real records from public/data/ possessed by the engine's
// Grid_Possessions through the UI adapter (analysePossessed), and on generated
// Explanation pairs that reach template branches the real records may not.
// The oracle reads the rendered text, not only the returned metadata.

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { loadRecord } from "../../../scripts/lib/loadRecords";
import {
  GRID_CONDITION,
  GRID_POSSESSIONS,
  ONSET_SEC,
  type ChannelReport,
  type Explanation,
  type ProcessedRecord,
  type Role,
  type Verdict,
} from "../../engine/index";
import { analyse, analysePossessed, type PossessionFamily } from "../../data/analysis";
import { t } from "../../strings";
import { failedCheckPhrase, faultExplanation, sensorPlain, verdictHeadline, type EngineOutcome } from "../plainText";

// ── Oracle ───────────────────────────────────────────────────────────────

const CHECKS = [1, 2, 3, 4, 5, 6] as const;
const PROOF_MARKER = "still gives trustworthy proof of heartbeat";

function assertMatchesEngine(clean: EngineOutcome, faulted: EngineOutcome, target: string): void {
  const f = faultExplanation({ clean, faulted, target });
  const differ = clean.verdict !== faulted.verdict;
  const headline = verdictHeadline(faulted.verdict);

  // "changed" exactly when the verdicts differ, in the flag and in the text.
  expect(f.changed).toBe(differ);
  const changedSentence = t("guided.faultExpl.changed", { headline });
  const sameSentence = t("guided.faultExpl.same", { headline });
  expect(f.text.startsWith(differ ? changedSentence : sameSentence)).toBe(true);
  expect(f.text.includes(differ ? sameSentence : changedSentence)).toBe(false);

  // Only the faulted target's own failed check may be named.
  const targetReport = faulted.explanation.channelReports.find((r) => r.name === target) ?? null;
  const targetCheck = targetReport?.failedCheck ?? null;
  for (const n of CHECKS) {
    if (f.text.includes(failedCheckPhrase(n)!)) expect(n).toBe(targetCheck);
  }
  if (f.namedCheck !== null) {
    expect(f.namedCheck).toBe(targetCheck);
    expect(f.text).toContain(failedCheckPhrase(f.namedCheck)!);
  }

  // Remaining proof: only a channel trusted in the faulted Explanation.
  const proofClaims = f.text.split(PROOF_MARKER).length - 1;
  if (f.proofChannel === null) {
    expect(proofClaims).toBe(0);
  } else {
    expect(proofClaims).toBe(1);
    const proof = faulted.explanation.channelReports.find((r) => r.name === f.proofChannel);
    expect(proof?.trusted).toBe(true);
    expect(f.text).toContain(t("guided.faultExpl.proofStands", { sensor: sensorPlain(proof!, faulted.explanation) }));
  }
}

// ── Real records, engine possessions ─────────────────────────────────────

// Small, fixed set: the preferred default (PLETH alibi), the first arrest case,
// another true alarm, and two not-asystole records with 3 and 4 channels.
const RECORD_IDS = ["a279l", "a142s", "a161l", "a105l", "a123l"] as const;
const RECORDS: ProcessedRecord[] = RECORD_IDS.map((id) => loadRecord(id));

const FAMILIES = GRID_POSSESSIONS.map((p) => p.family as PossessionFamily);

function outcome(r: ReturnType<typeof analyse>): EngineOutcome {
  if (!r.ok) throw new Error(r.detail);
  return { verdict: r.verdict, explanation: r.explanation };
}

const realCaseArb = fc
  .record({
    rec: fc.constantFrom(...RECORDS),
    family: fc.constantFrom(...FAMILIES),
    chIndex: fc.nat(),
    // Grid start (Onset-16 s) plus other start times from Onset-30 s to Onset-1 s, 0.5 s steps.
    startSec: fc.oneof(
      fc.constant(GRID_CONDITION.startSec),
      fc.integer({ min: 0, max: (ONSET_SEC - 1) * 2 }).map((h) => h / 2),
    ),
  })
  .map(({ rec, family, chIndex, startSec }) => ({
    rec,
    family,
    channel: rec.channels[chIndex % rec.channels.length]!.name,
    startSec,
  }));

describe("Property 3 (P-G3): Fault explanations match the engine", () => {
  it("real records × the four Guided_Faults × channels × start times", () => {
    fc.assert(
      fc.property(realCaseArb, ({ rec, family, channel, startSec }) => {
        const clean = outcome(analyse(rec));
        const faulted = outcome(
          analysePossessed(rec, {
            channel,
            family,
            startSec,
            strength: GRID_CONDITION.strength,
            seed: GRID_CONDITION.seed,
            ghost: { ...GRID_CONDITION.ghost },
          }),
        );
        assertMatchesEngine(clean, faulted, channel);
      }),
      { numRuns: 120 },
    );
  }, 120_000);

  // ── Generated Explanation pairs ─────────────────────────────────────────

  const RULES = ["alibi-confirmed", "no-trustworthy-alibi", "silent-witness-veto", "no-evidence", "future-rule"];
  const NAMES: ReadonlyArray<[string, Role]> = [
    ["II", "ECG"],
    ["V", "ECG"],
    ["ABP", "ABP"],
    ["PLETH", "PLETH"],
  ];

  const reportArb = (name: string, role: Role): fc.Arbitrary<ChannelReport> =>
    fc
      .record({
        trusted: fc.boolean(),
        silentWitness: fc.boolean(),
        failedCheck: fc.option(fc.integer({ min: 1, max: 6 }), { nil: null }),
        beatsFound: fc.integer({ min: 0, max: 40 }),
        heartRateBpm: fc.option(fc.double({ min: 20, max: 220, noNaN: true }), { nil: null }),
        longestGapSec: fc.double({ min: 0, max: 16, noNaN: true }),
      })
      .map((r) => ({
        name,
        role,
        trusted: r.trusted,
        silentWitness: r.trusted ? false : r.silentWitness,
        failedCheck: r.trusted ? null : r.failedCheck,
        failedCheckName: r.trusted || r.failedCheck === null ? null : `check-${r.failedCheck}`,
        beatsFound: r.beatsFound,
        heartRateBpm: r.heartRateBpm,
        longestGapSec: r.longestGapSec,
      }));

  const explanationArb = (names: ReadonlyArray<[string, Role]>): fc.Arbitrary<Explanation> =>
    fc
      .tuple(fc.tuple(...names.map(([n, r]) => reportArb(n, r))), fc.constantFrom(...RULES))
      .map(([channelReports, id]) => ({ channelReports, rule: { id, text: `engine rule ${id}` } }));

  const outcomeArb = (names: ReadonlyArray<[string, Role]>): fc.Arbitrary<EngineOutcome> =>
    fc.record({ verdict: fc.constantFrom<Verdict>("RETAIN", "SUPPRESS"), explanation: explanationArb(names) });

  const pairArb = fc
    .subarray([...NAMES], { minLength: 1 })
    .chain((names) =>
      fc.record({
        clean: outcomeArb(names),
        faulted: outcomeArb(names),
        // Mostly a real channel; sometimes a name absent from the reports.
        target: fc.oneof({ weight: 9, arbitrary: fc.constantFrom(...names.map(([n]) => n)) }, { weight: 1, arbitrary: fc.constant("RESP") }),
      }),
    );

  it("generated clean/faulted Explanation pairs", () => {
    fc.assert(
      fc.property(pairArb, ({ clean, faulted, target }) => assertMatchesEngine(clean, faulted, target)),
      { numRuns: 500 },
    );
  });
});
