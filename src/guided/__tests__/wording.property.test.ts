// Feature: guided-experience, Property 4: No "false alarm" in Banshee text, no claim words anywhere
// For all Explanation_Templates and all engine-valued slot fillings, the filled text contains
// neither "safe" nor "proven" (whole word, case-insensitive), and contains "false alarm"
// (including variants such as "false-alarm") only in copy tagged metric, legend,
// expert-reveal or problem-statistic. Banshee's own text (Verdict_Headline, Reason_Line,
// Reasoning_Step rows, Annotations, Fault_Explanations, Vocabulary) never contains it.
// **Validates: Requirements 13.1, 13.2, 13.3, 13.5**
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import {
  DISPLAY_LABELS,
  FS_HZ,
  ONSET_SEC,
  type ChannelReport,
  type Explanation,
  type Role,
  type Verdict,
} from "../../engine/index";
import { analyse } from "../../data/analysis";
import { FALSE_ALARM_TAGS, STRINGS, t, type StringKey, type StringTag } from "../../strings";
import { annotationsFor, channelEvidence } from "../annotationModel";
import {
  expertReveal,
  failedCheckPhrase,
  faultExplanation,
  problemStatistic,
  reasonLine,
  ruleSentence,
  secondaryLabel,
  sensorPlain,
  sensorStatus,
  summaryAnnotation,
  verdictHeadline,
} from "../plainText";
import { TERM_IDS, sensorName, term } from "../vocabulary";

const NUM_RUNS = 200;
const FORBIDDEN = /\b(safe|proven)\b/i;
const FALSE_ALARM = /false[\s\-\u2010-\u2015_]*alarm/i;

/** Banshee's own text: no claim words, never "false alarm". */
function expectBansheeText(text: string, where: string): void {
  expect(text, where).not.toMatch(FORBIDDEN);
  expect(text, where).not.toMatch(FALSE_ALARM);
}

/** Copy that may name the dataset category: no claim words, "false alarm" only under an allowed tag. */
function expectTaggedText(text: string, tag: StringTag, where: string): void {
  expect(text, where).not.toMatch(FORBIDDEN);
  if (FALSE_ALARM.test(text)) expect(FALSE_ALARM_TAGS, where).toContain(tag);
}

// ── Engine-valued generators ─────────────────────────────────────────────

const manifest = loadManifest();

/** Channel names and roles exactly as they occur in the data. */
const CHANNEL_DEFS: readonly { name: string; role: Role }[] = (() => {
  const seen = new Map<string, Role>();
  for (const r of manifest.records) for (const c of r.channels) seen.set(c.name, c.role);
  return [...seen].map(([name, role]) => ({ name, role }));
})();

/** Every rule text the engine produces on the real records (filled in beforeAll). */
let RULE_TEXTS: string[] = [];

beforeAll(() => {
  const texts = new Set<string>();
  for (const r of manifest.records) {
    const a = analyse(loadRecord(r.recordId));
    if (a.ok) texts.add(a.explanation.rule.text);
  }
  RULE_TEXTS = [...texts];
  expect(RULE_TEXTS.length).toBeGreaterThan(0);
}, 120_000);

const RULE_IDS = ["alibi-confirmed", "no-trustworthy-alibi", "silent-witness-veto", "no-evidence", "future-rule"];

const reportArb = (def: { name: string; role: Role }): fc.Arbitrary<ChannelReport> =>
  fc.record({
    name: fc.constant(def.name),
    role: fc.constant(def.role),
    trusted: fc.boolean(),
    silentWitness: fc.boolean(),
    failedCheck: fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 6 }), fc.integer({ min: -3, max: 12 })),
    failedCheckName: fc.constant(null),
    beatsFound: fc.nat({ max: 400 }),
    heartRateBpm: fc.oneof(fc.constant(null), fc.double({ min: 0, max: 400, noNaN: true })),
    longestGapSec: fc.double({ min: 0, max: 16, noNaN: true }),
  });

const explanationArb: fc.Arbitrary<Explanation> = fc
  .uniqueArray(fc.constantFrom(...CHANNEL_DEFS), { minLength: 0, maxLength: 4, selector: (d) => d.name })
  .chain((defs) =>
    fc.record({
      channelReports: fc.tuple(...defs.map(reportArb)).map((rs) => [...rs]),
      rule: fc.record({
        id: fc.constantFrom(...RULE_IDS),
        text: fc.integer({ min: 0, max: 10_000 }).map((i) => RULE_TEXTS[i % RULE_TEXTS.length]!),
      }),
    }),
  );

const verdictArb = fc.constantFrom<Verdict>("RETAIN", "SUPPRESS");
const outcomeArb = fc.record({ verdict: verdictArb, explanation: explanationArb });

/** Per-channel samples with an optional missing run, and engine-style beat times. */
const N_SAMPLES = Math.round(ONSET_SEC * FS_HZ);
const samplesArb = fc
  .option(fc.tuple(fc.nat({ max: N_SAMPLES - 1 }), fc.nat({ max: 2 * FS_HZ })), { nil: null })
  .map((run) => {
    const s = new Float64Array(N_SAMPLES);
    if (run) s.fill(Number.NaN, run[0], Math.min(N_SAMPLES, run[0] + run[1]));
    return s;
  });
const beatsArb = fc.array(fc.double({ min: 0, max: ONSET_SEC, noNaN: true }), { maxLength: 60 });

// ── Property ─────────────────────────────────────────────────────────────

describe("Property 4: No \"false alarm\" in Banshee text, no claim words anywhere", () => {
  it("every Banshee template filled with engine values is free of claim words and never says false alarm", () => {
    fc.assert(
      fc.property(
        outcomeArb,
        outcomeArb,
        fc.nat(),
        fc.array(fc.tuple(samplesArb, beatsArb), { minLength: 4, maxLength: 4 }),
        (clean, faulted, targetPick, perChannel) => {
          const { explanation, verdict } = clean;
          const reports = explanation.channelReports;

          expectBansheeText(verdictHeadline(verdict), "headline");
          expectBansheeText(secondaryLabel(verdict), "display label");
          const reason = reasonLine(explanation);
          expectBansheeText(reason.text, "reason line");
          expectBansheeText(ruleSentence(explanation).text, "rule sentence");
          expectBansheeText(t("guided.verdict.announce", { headline: verdictHeadline(verdict), reason: reason.text }), "announce");

          for (const r of reports) {
            const st = sensorStatus(r);
            expectBansheeText(st.term.plain, "status");
            expectBansheeText(st.term.tech, "status tech");
            expectBansheeText(failedCheckPhrase(r.failedCheck) ?? "", "check phrase");
            const summary = summaryAnnotation(r);
            expectBansheeText(summary, "summary");
            const sensor = sensorPlain(r, explanation);
            expectBansheeText(sensor, "sensor name");
            expectBansheeText(sensorName(r, reports).tech, "sensor tech");
            expectBansheeText(t("guided.investigation.questioning", { sensor }), "questioning");
            expectBansheeText(t("guided.canvas.channelAlt", { sensor, annotation: summary }), "canvas alt");
          }

          // Waveform Annotations at every Story_Step.
          const channels = reports.map((r, i) => ({ name: r.name, role: r.role, samples: perChannel[i]![0] }));
          const beats = Object.fromEntries(reports.map((r, i) => [r.name, perChannel[i]![1]]));
          const evidence = channelEvidence({ channels }, explanation, beats);
          const stages = [
            { step: "replay" as const },
            { step: "verdict" as const },
            ...reports.map((r) => ({ step: "investigation" as const, channel: r.name })),
          ];
          for (const stage of stages) {
            for (const a of annotationsFor(stage, evidence, explanation)) expectBansheeText(a.text, `annotation ${a.kind}`);
          }

          // Fault_Explanation for any target in the faulted record (or one that is missing).
          const names = faulted.explanation.channelReports.map((r) => r.name);
          const target = names.length ? names[targetPick % names.length]! : "II";
          const f = faultExplanation({ clean, faulted, target });
          expectBansheeText(f.text, "fault explanation");
          for (const key of ["guided.fault.disconnect", "guided.fault.noise", "guided.fault.freeze", "guided.fault.ghostPulse"] as const) {
            expectBansheeText(t("guided.challenge.faulted", { fault: t(key) }), "faulted label");
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("expert-reveal and problem-statistic copy is free of claim words; only those tags may say false alarm", () => {
    fc.assert(
      fc.property(fc.boolean(), verdictArb, fc.array(fc.boolean(), { maxLength: 300 }), (label, v, labels) => {
        const e = expertReveal(label, v);
        expectTaggedText(e.finding, STRINGS[label ? "guided.expert.true" : "guided.expert.false"].tag, "expert finding");
        expectTaggedText(e.agreement, STRINGS[e.agrees ? "guided.expert.agree" : "guided.expert.disagree"].tag, "agreement");
        expectBansheeText(e.tech, "expert tech");
        const stat = problemStatistic({ records: labels.map((l, i) => ({ ...manifest.records[0]!, recordId: `r${i}`, label: l })) });
        expectTaggedText(stat.text, STRINGS["guided.problem.sentence"].tag, "problem statistic");
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("the Vocabulary never says false alarm or a claim word", () => {
    for (const id of TERM_IDS) {
      const { plain, tech, def } = term(id);
      for (const text of [plain, tech, def, t("term.open", { term: tech })]) expectBansheeText(text, `term ${id}`);
    }
    for (const label of Object.values(DISPLAY_LABELS)) expectBansheeText(label, "DISPLAY_LABELS");
  });

  it("every strings.ts entry, filled with engine-valued slots, obeys its tag", () => {
    const keys = Object.keys(STRINGS) as StringKey[];
    const slot = fc.oneof(
      fc.integer({ min: -1_000, max: 1_000_000 }),
      fc.double({ min: 0, max: 400, noNaN: true }).map((x) => x.toFixed(1)),
      fc.constantFrom(...CHANNEL_DEFS.map((d) => d.name)),
      fc.constantFrom(...TERM_IDS.map((id) => term(id).plain)),
      fc.integer({ min: 0, max: 10_000 }).map((i) => RULE_TEXTS[i % RULE_TEXTS.length]!),
    );
    fc.assert(
      fc.property(fc.constantFrom(...keys), fc.dictionary(fc.constantFrom("x", "n", "sec", "bpm", "headline", "reason", "sensor", "check", "fault", "alibi", "text", "plain", "channel", "falseCount", "total", "gap", "term", "annotation", "summary", "attacks", "count", "id"), slot), (key, vars) => {
        const { tag } = STRINGS[key];
        const text = t(key, vars);
        expectTaggedText(text, tag, key);
        if (key.startsWith("guided.") || key.startsWith("term.")) {
          if (tag !== "expert-reveal" && tag !== "problem-statistic") expectBansheeText(text, key);
        }
      }),
      { numRuns: NUM_RUNS },
    );
    for (const key of keys) expectTaggedText(STRINGS[key].text, STRINGS[key].tag, key);
  });
});
