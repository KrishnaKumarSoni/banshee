// Feature: guided-experience, Property 10: Templates complete for every manifest record
// **Validates: Requirements A3.1, A3.2, A3.3**
//
// For records drawn from the manifest (a fixed subset spanning 1-4 channels and
// both labels, analysed by the real adapter) and for generated Explanations
// covering every Decision_Rule id and both Verdicts, every filled template and
// every Annotation text is non-empty and has no unfilled slot: no "undefined",
// "null", "NaN", "{" or "}".

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import type { ChannelReport, Explanation, ProcessedRecord, Role, Verdict } from "../../engine/index";
import { analyse } from "../../data/analysis";
import {
  expertReveal,
  failedCheckPhrase,
  faultExplanation,
  reasonLine,
  ruleSentence,
  secondaryLabel,
  sensorPlain,
  sensorStatus,
  summaryAnnotation,
  verdictHeadline,
  type EngineOutcome,
} from "../plainText";
import { annotationsFor, channelEvidence, type AnnotationStage, type ChannelEvidence } from "../annotationModel";

// ── Oracle ───────────────────────────────────────────────────────────────

const UNFILLED = /undefined|null|NaN|[{}]/;

function assertFilled(text: string | null | undefined, where: string): void {
  expect(typeof text, where).toBe("string");
  expect((text as string).trim().length, `${where}: empty`).toBeGreaterThan(0);
  expect(UNFILLED.test(text as string), `${where}: unfilled slot in "${text}"`).toBe(false);
}

function assertAllTemplates(
  clean: EngineOutcome,
  faulted: EngineOutcome,
  target: string,
  label: boolean,
  evidence: readonly ChannelEvidence[],
): void {
  for (const o of [clean, faulted]) {
    assertFilled(verdictHeadline(o.verdict), "verdictHeadline");
    assertFilled(secondaryLabel(o.verdict), "secondaryLabel");
    assertFilled(reasonLine(o.explanation).text, "reasonLine");
    assertFilled(ruleSentence(o.explanation).text, "ruleSentence");
    for (const r of o.explanation.channelReports) {
      assertFilled(sensorPlain(r, o.explanation), "sensorPlain");
      const s = sensorStatus(r);
      assertFilled(s.term.plain, "sensorStatus.plain");
      assertFilled(s.term.tech, "sensorStatus.tech");
      assertFilled(summaryAnnotation(r), "summaryAnnotation");
      const phrase = failedCheckPhrase(r.failedCheck);
      if (r.failedCheck !== null) assertFilled(phrase, "failedCheckPhrase");
    }
  }
  assertFilled(faultExplanation({ clean, faulted, target }).text, "faultExplanation");
  const rev = expertReveal(label, clean.verdict);
  assertFilled(rev.finding, "expertReveal.finding");
  assertFilled(rev.tech, "expertReveal.tech");
  assertFilled(rev.agreement, "expertReveal.agreement");

  const stages: AnnotationStage[] = [
    { step: "replay" },
    { step: "verdict" },
    ...clean.explanation.channelReports.map((r) => ({ step: "investigation" as const, channel: r.name })),
  ];
  for (const stage of stages) {
    for (const a of annotationsFor(stage, evidence, clean.explanation)) assertFilled(a.text, `annotation ${a.kind}`);
  }
}

// ── Real records: fixed subset spanning 1-4 channels and both labels ─────

const manifest = loadManifest();
const SUBSET = (() => {
  const picked: typeof manifest.records = [];
  const byKey = new Map<string, number>();
  for (const r of manifest.records) {
    const key = `${r.channels.length}-${r.label}`;
    const n = byKey.get(key) ?? 0;
    if (n < 2) {
      picked.push(r);
      byKey.set(key, n + 1);
    }
  }
  for (const r of manifest.records) {
    if (picked.length >= 15) break;
    if (!picked.includes(r)) picked.push(r);
  }
  return picked.slice(0, 15);
})();

interface RealCase {
  rec: ProcessedRecord;
  label: boolean;
  outcome: EngineOutcome;
  evidence: ChannelEvidence[];
}

const cache = new Map<string, RealCase>();
function realCase(id: string, label: boolean): RealCase {
  const hit = cache.get(id);
  if (hit) return hit;
  const rec = loadRecord(id);
  const r = analyse(rec);
  if (!r.ok) throw new Error(r.detail);
  const c: RealCase = {
    rec,
    label,
    outcome: { verdict: r.verdict, explanation: r.explanation },
    evidence: channelEvidence(rec, r.explanation, r.beats),
  };
  cache.set(id, c);
  return c;
}

// ── Generated Explanations ───────────────────────────────────────────────

const RULES = ["alibi-confirmed", "no-trustworthy-alibi", "silent-witness-veto", "no-evidence"];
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

// ── Properties ───────────────────────────────────────────────────────────

describe("Property 10: Templates complete for every manifest record", () => {
  it("subset spans 1-4 channels and both labels", () => {
    expect(new Set(SUBSET.map((r) => r.label)).size).toBe(2);
    const counts = new Set(manifest.records.map((r) => r.channels.length));
    for (const n of counts) expect(SUBSET.some((r) => r.channels.length === n)).toBe(true);
  });

  it("real manifest records × generated faulted outcomes", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SUBSET),
        fc.nat(),
        fc.constantFrom<Verdict>("RETAIN", "SUPPRESS"),
        (entry, chIndex, faultedVerdict) => {
          const c = realCase(entry.recordId, entry.label);
          const reports = c.outcome.explanation.channelReports;
          const target = reports[chIndex % reports.length]!.name;
          // A faulted outcome: same reports, target turned untrusted, verdict varied.
          const faulted: EngineOutcome = {
            verdict: faultedVerdict,
            explanation: {
              ...c.outcome.explanation,
              channelReports: reports.map((r) =>
                r.name === target
                  ? { ...r, trusted: false, silentWitness: false, failedCheck: 3, failedCheckName: "check-3" }
                  : r,
              ),
            },
          };
          assertAllTemplates(c.outcome, faulted, target, c.label, c.evidence);
          assertAllTemplates(c.outcome, c.outcome, target, c.label, c.evidence);
        },
      ),
      { numRuns: 120 },
    );
  }, 120_000);

  it("generated Explanations over every rule id, verdict and channel mix", () => {
    const caseArb = fc
      .subarray([...NAMES], { minLength: 1 })
      .chain((names) =>
        fc.record({
          clean: outcomeArb(names),
          faulted: outcomeArb(names),
          target: fc.constantFrom(...names.map(([n]) => n)),
          label: fc.boolean(),
        }),
      );
    fc.assert(
      fc.property(caseArb, ({ clean, faulted, target, label }) =>
        assertAllTemplates(clean, faulted, target, label, []),
      ),
      { numRuns: 300 },
    );
  });
});
