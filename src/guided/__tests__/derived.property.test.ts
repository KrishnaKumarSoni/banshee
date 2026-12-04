// Feature: guided-experience, Property 1: Everything displayed is derived, nothing stored
// **Validates: Requirements 2.8, 7.8, 8.5, 9.1, 9.3, 9.6**
//
// For all records and engine Explanations, every number and verdict phrase in a
// Reason_Line, summary Annotation or waveform Annotation equals the engine value
// (or a value computed from engine beat times / samples) rounded as displayed;
// and the guided modules import engine values only from src/engine/index.ts and
// define no beat detector, trust check, decision rule, possession or metric.
//
// Checked three ways:
//   1. Real records from public/data/, run through the UI adapter (`analyse`).
//   2. Generated Explanations, beat times and samples, reaching branches the
//      real records may not.
//   3. A static scan of every source file under src/guided/ (walked, so files
//      added later are covered), excluding __tests__.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import {
  DISPLAY_LABELS,
  EVIDENCE_WINDOW,
  FS_HZ,
  GAP_LIMIT_SEC,
  ONSET_SEC,
  SAMPLES_PER_CHANNEL,
  type Channel,
  type ChannelReport,
  type Explanation,
  type ProcessedRecord,
  type Role,
  type Verdict,
} from "../../engine/index";
import { analyse } from "../../data/analysis";
import type { ManifestEntry } from "../../data/manifest";
import { STRINGS, t, type StringKey } from "../../strings";
import { selectAlibi } from "../alibiChannel";
import {
  annotationsFor,
  channelEvidence,
  longestMissingRun,
  MAX_ANNOTATIONS,
  type Annotation,
  type ChannelEvidence,
} from "../annotationModel";
import {
  formatBpm,
  formatSec,
  problemStatistic,
  reasonLine,
  secondaryLabel,
  sensorPlain,
  summaryAnnotation,
  verdictHeadline,
} from "../plainText";
import { VOCABULARY } from "../vocabulary";

// ── Oracle ───────────────────────────────────────────────────────────────

const NUMBER_RE = /\d+(?:\.\d+)?/g;
const numbersIn = (text: string): string[] => text.match(NUMBER_RE) ?? [];

const RULE_KEYS: Readonly<Record<string, StringKey>> = {
  "alibi-confirmed": "guided.reason.alibi-confirmed",
  "no-trustworthy-alibi": "guided.reason.no-trustworthy-alibi",
  "silent-witness-veto": "guided.reason.silent-witness-veto",
  "no-evidence": "guided.reason.no-evidence",
};

/** The displayed numbers a report may contribute: its heart rate and longest gap, as rounded. */
function reportNumbers(r: ChannelReport): Set<string> {
  const s = new Set<string>([formatSec(r.longestGapSec)]);
  if (r.heartRateBpm !== null) s.add(formatBpm(r.heartRateBpm));
  return s;
}

function assertVerdictPhrases(verdict: Verdict, explanation: Explanation): void {
  // Verdict phrase: the Plain_Term of the engine verdict, Display_Label as secondary.
  expect(verdictHeadline(verdict)).toBe(VOCABULARY[verdict].plain);
  expect(secondaryLabel(verdict)).toBe(DISPLAY_LABELS[verdict]);

  // Reason_Line: keyed by the engine's rule id, filled only from engine values.
  const reason = reasonLine(explanation);
  expect(reason.ruleId).toBe(explanation.rule.id);
  const key = RULE_KEYS[explanation.rule.id];
  const alibi = selectAlibi(explanation);
  if (key === undefined || (explanation.rule.id === "alibi-confirmed" && alibi === null)) {
    expect(reason.technicalDetail).toBe(true);
    expect(reason.text).toBe(t("guided.reason.unknown", { text: explanation.rule.text }));
  } else if (explanation.rule.id === "alibi-confirmed") {
    expect(reason.technicalDetail).toBe(false);
    expect(reason.text).toBe(t(key, { alibi: sensorPlain(alibi!, explanation) }));
  } else {
    expect(reason.technicalDetail).toBe(false);
    expect(reason.text).toBe(t(key));
  }
}

function assertSummary(r: ChannelReport): void {
  const text = summaryAnnotation(r);
  const allowed = reportNumbers(r);
  for (const n of numbersIn(text)) expect(allowed.has(n), `"${n}" in "${text}"`).toBe(true);
  // The number that must be shown, by Sensor_Status.
  if (r.trusted && r.longestGapSec < GAP_LIMIT_SEC && r.heartRateBpm !== null) {
    expect(numbersIn(text)).toEqual([formatBpm(r.heartRateBpm)]);
  } else if (r.trusted || r.silentWitness) {
    expect(numbersIn(text)).toEqual([formatSec(r.longestGapSec)]);
  } else {
    expect(numbersIn(text)).toEqual([]);
  }
}

function assertAnnotation(a: Annotation, evidence: readonly ChannelEvidence[], explanation: Explanation): void {
  const ev = a.channel === null ? null : evidence.find((e) => e.report.name === a.channel);
  if (a.channel !== null) expect(ev, `annotation on unknown channel ${a.channel}`).toBeDefined();
  switch (a.kind) {
    case "summary":
      expect(a.text).toBe(summaryAnnotation(ev!.report));
      break;
    case "longGap": {
      // The number shown is always the engine's longestGapSec, never the located span.
      expect(a.value).toBe(ev!.report.longestGapSec);
      expect(ev!.report.longestGapSec).toBeGreaterThanOrEqual(GAP_LIMIT_SEC);
      expect(numbersIn(a.text)).toEqual([formatSec(ev!.report.longestGapSec)]);
      expect(a.startSec!).toBeGreaterThanOrEqual(EVIDENCE_WINDOW.startSec);
      expect(a.endSec!).toBeLessThanOrEqual(EVIDENCE_WINDOW.endSec);
      expect(a.endSec!).toBeGreaterThan(a.startSec!);
      // Span ends are the window edges or engine beat times.
      const edges = new Set([EVIDENCE_WINDOW.startSec, EVIDENCE_WINDOW.endSec, ...ev!.beats]);
      expect(edges.has(a.startSec!)).toBe(true);
      expect(edges.has(a.endSec!)).toBe(true);
      break;
    }
    case "signalLost": {
      expect(numbersIn(a.text)).toEqual([]);
      const run = longestMissingRun(ev!.channel.samples);
      expect(run).not.toBeNull();
      expect(a.startSec).toBe(run!.startSec);
      // Measured from the samples: the marked sample is missing and before Onset.
      const i = Math.round(a.startSec! * FS_HZ);
      expect(Number.isNaN(ev!.channel.samples[i]!)).toBe(true);
      expect(a.startSec!).toBeLessThan(ONSET_SEC);
      break;
    }
    case "onset":
      expect(numbersIn(a.text)).toEqual([]);
      expect(a.startSec).toBe(ONSET_SEC);
      break;
    case "proof": {
      expect(numbersIn(a.text)).toEqual([]);
      expect(a.channel).toBe(selectAlibi(explanation)?.name ?? null);
      const beats = new Set(ev!.beats);
      for (const tick of a.ticks) expect(beats.has(tick)).toBe(true);
      break;
    }
  }
}

function assertDerived(
  record: Pick<ProcessedRecord, "channels">,
  verdict: Verdict,
  explanation: Explanation,
  beats: Readonly<Record<string, readonly number[]>>,
): void {
  assertVerdictPhrases(verdict, explanation);
  for (const r of explanation.channelReports) assertSummary(r);

  const evidence = channelEvidence(record, explanation, beats);
  // Evidence is the engine's own report and beat times, in Explanation order.
  for (const ev of evidence) {
    expect(explanation.channelReports).toContain(ev.report);
    expect(ev.beats).toEqual(beats[ev.report.name] ?? []);
  }
  const stages = [
    { step: "replay" as const },
    ...explanation.channelReports.map((r) => ({ step: "investigation" as const, channel: r.name })),
    { step: "verdict" as const },
  ];
  for (const stage of stages) {
    const anns = annotationsFor(stage, evidence, explanation);
    expect(anns.length).toBeLessThanOrEqual(MAX_ANNOTATIONS);
    for (const a of anns) assertAnnotation(a, evidence, explanation);
  }
}

// ── 1. Real records ──────────────────────────────────────────────────────

const MANIFEST = loadManifest();
const RECORD_IDS = MANIFEST.records.map((r) => r.recordId);
const recordCache = new Map<string, ProcessedRecord>();
const getRecord = (id: string): ProcessedRecord => {
  let rec = recordCache.get(id);
  if (!rec) {
    rec = loadRecord(id);
    recordCache.set(id, rec);
  }
  return rec;
};

// ── 2. Generated Explanations ────────────────────────────────────────────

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
      beatsFound: fc.integer({ min: 0, max: 60 }),
      heartRateBpm: fc.option(fc.double({ min: 0, max: 300, noNaN: true }), { nil: null }),
      // Includes values that round across the gap limit and across .x5 boundaries.
      longestGapSec: fc.oneof(
        fc.double({ min: 0, max: 16, noNaN: true }),
        fc.constantFrom(GAP_LIMIT_SEC, GAP_LIMIT_SEC - 1e-9, 3.95, 4.05, 16),
      ),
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

const beatsArb = fc
  .array(fc.integer({ min: 0, max: SAMPLES_PER_CHANNEL - 1 }), { maxLength: 60 })
  .map((idx) => [...new Set(idx)].sort((a, b) => a - b).map((i) => i / FS_HZ));

/** Samples of a channel with up to two runs of missing samples (some ≥0.5 s, some shorter). */
const samplesArb = fc
  .array(
    fc.record({
      start: fc.integer({ min: 0, max: SAMPLES_PER_CHANNEL - 1 }),
      len: fc.integer({ min: 1, max: Math.round(3 * FS_HZ) }),
    }),
    { maxLength: 2 },
  )
  .map((runs) => {
    const s = new Float64Array(SAMPLES_PER_CHANNEL);
    for (let i = 0; i < s.length; i++) s[i] = Math.sin(i / 10);
    for (const { start, len } of runs) for (let i = start; i < Math.min(s.length, start + len); i++) s[i] = NaN;
    return s;
  });

const generatedCaseArb = fc.subarray([...NAMES], { minLength: 1 }).chain((names) =>
  fc.record({
    verdict: fc.constantFrom<Verdict>("RETAIN", "SUPPRESS"),
    explanation: fc
      .tuple(fc.tuple(...names.map(([n, r]) => reportArb(n, r))), fc.constantFrom(...RULES))
      .map(([channelReports, id]): Explanation => ({ channelReports, rule: { id, text: `engine rule ${id}` } })),
    channels: fc.tuple(
      ...names.map(([name, role]) => samplesArb.map((samples): Channel => ({ name, role, samples }))),
    ),
    beats: fc.tuple(...names.map(() => beatsArb)),
  }),
);

// ── 3. Static scan of src/guided ─────────────────────────────────────────

const HERE = dirname(fileURLToPath(import.meta.url));
const GUIDED_DIR = resolve(HERE, "..");
const SRC_DIR = resolve(GUIDED_DIR, "..");
const ENGINE_DIR = join(SRC_DIR, "engine");
const ENGINE_INDEX = join(ENGINE_DIR, "index");
const SCRIPTS_DIR = resolve(SRC_DIR, "..", "scripts");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__") continue;
      out.push(...walk(p));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

/** Strip comments so prose ("detects beats", "Req 11.9") cannot trip or satisfy the scan. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

interface ImportRef {
  readonly spec: string;
  readonly typeOnly: boolean;
}

function importsOf(src: string): ImportRef[] {
  const code = stripComments(src);
  const out: ImportRef[] = [];
  const stmt = /(?:^|[;\s])(import|export)\s+(type\s+)?([\s\S]*?)\s*from\s*["']([^"']+)["']/g;
  for (let m = stmt.exec(code); m; m = stmt.exec(code)) out.push({ spec: m[4]!, typeOnly: Boolean(m[2]) });
  const bare = /(?:^|[;\s])import\s*["']([^"']+)["']/g;
  for (let m = bare.exec(code); m; m = bare.exec(code)) out.push({ spec: m[1]!, typeOnly: false });
  const dyn = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
  for (let m = dyn.exec(code); m; m = dyn.exec(code)) out.push({ spec: m[1]!, typeOnly: false });
  return out;
}

const stripExt = (p: string): string => p.replace(/\.(ts|tsx|js|mjs)$/, "");

/** Import violations for one file: engine reached other than through index.ts, or scripts/ imported. */
function importViolations(file: string, src: string): string[] {
  const bad: string[] = [];
  for (const { spec } of importsOf(src)) {
    if (!spec.startsWith(".")) continue;
    const target = stripExt(resolve(dirname(file), spec));
    const inEngine = target === ENGINE_DIR || target.startsWith(ENGINE_DIR + sep);
    if (inEngine && target !== ENGINE_INDEX && target !== ENGINE_DIR) bad.push(`engine internals: ${spec}`);
    if (target === SCRIPTS_DIR || target.startsWith(SCRIPTS_DIR + sep)) bad.push(`scripts: ${spec}`);
    if (/\.json$/.test(spec)) bad.push(`stored data import: ${spec}`);
  }
  return bad;
}

/**
 * Names that would mean the guided layer re-implements engine logic:
 * beat detection, trust checks, decision rules, possessions or metrics.
 */
const FORBIDDEN_NAMES: readonly RegExp[] = [
  /detect\w*beat|beat\w*detect|findBeats|findPeaks|peakDetect/i, // detector
  /trust\w*check|check\w*trust|runChecks|isTrusted|isFlat|isClipped|isFrozen|noise\w*ratio|plausib/i, // trust checks
  /^decide|decisionRule|applyRule|silentWitnessVeto|naiveFilter|classify/i, // decision rules
  /^possess|^inject|ghostPulse|addNoise|^disconnect|^freeze|bandLimited/i, // possessions
  /physionet|score|confusion|truePositive|falseNegative|trueNegative|falsePositive|computeMetrics/i, // metrics
  /longestGap|gapLength|computeGap|gapsBetween/i, // gap measure (engine's report.ts)
];

/**
 * Display-only placement, allowed by name. `locateLongestGap` lists gaps
 * between engine beat times only to place the "No heartbeat for X s" highlight;
 * the number shown is always the engine's `longestGapSec` (asserted above).
 */
const ALLOWED_NAMES: ReadonlySet<string> = new Set(["locateLongestGap"]);

function definedNames(src: string): string[] {
  const code = stripComments(src);
  const names: string[] = [];
  const re = /\b(?:function\s*\*?\s*([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=|class\s+([A-Za-z_$][\w$]*))/g;
  for (let m = re.exec(code); m; m = re.exec(code)) names.push((m[1] ?? m[2] ?? m[3])!);
  return names;
}

/** Literal patterns that would store or hardcode a result or an engine threshold. */
const FORBIDDEN_CODE: ReadonlyArray<[string, RegExp]> = [
  ["stored verdict", /\bverdict\s*:\s*["'](RETAIN|SUPPRESS)["']/],
  ["stored report number", /\b(heartRateBpm|longestGapSec|beatsFound)\s*:\s*-?\d/],
  ["stored trust result", /\b(trusted|silentWitness)\s*:\s*(true|false)\b/],
  ["stored failed check", /\bfailedCheck\s*:\s*\d/],
  ["hardcoded rate threshold", /\bheartRateBpm\s*[<>]=?\s*\d/],
  ["hardcoded gap threshold", /\blongestGapSec\s*[<>]=?\s*\d/],
  ["redefined engine constant", /\b(?:const|let|var)\s+(GAP_LIMIT_SEC|ONSET_SEC|FS_HZ|EVIDENCE_WINDOW|SAMPLES_PER_CHANNEL)\b/],
  ["metric formula", /\b(tp|tn|fp|fn|TP|TN|FP|FN)\b\s*[+*/]\s*\(?\s*\b(tp|tn|fp|fn|TP|TN|FP|FN|\d)/],
  ["randomness", /Math\.random\s*\(/],
];

const RECORD_ID_RE = /\b[a-z]\d{3}[a-z]\b/g;

/** Record id literals, except the single PREFERRED_DEFAULT_ID declaration in caseVerifier.ts. */
function recordIdViolations(file: string, src: string): string[] {
  const bad: string[] = [];
  const isVerifier = relative(GUIDED_DIR, file) === "caseVerifier.ts";
  src.split("\n").forEach((line, i) => {
    const ids = line.match(RECORD_ID_RE);
    if (!ids) return;
    const allowed = isVerifier && /^export const PREFERRED_DEFAULT_ID = "[a-z]\d{3}[a-z]";$/.test(line.trim());
    if (!allowed) bad.push(`line ${i + 1}: ${ids.join(", ")}`);
  });
  return bad;
}

// ── Tests ────────────────────────────────────────────────────────────────

describe("Property 1 (P-G1): Everything displayed is derived, nothing stored", () => {
  it("real records: verdict phrase, Reason_Line, summaries and Annotations equal engine values", () => {
    fc.assert(
      fc.property(fc.constantFrom(...RECORD_IDS), (id) => {
        const rec = getRecord(id);
        const res = analyse(rec);
        if (!res.ok) throw new Error(res.detail);
        assertDerived(rec, res.verdict, res.explanation, res.beats);
      }),
      { numRuns: 150 },
    );
  }, 180_000);

  it("generated Explanations, beat times and samples", () => {
    fc.assert(
      fc.property(generatedCaseArb, ({ verdict, explanation, channels, beats }) => {
        const beatMap = Object.fromEntries(channels.map((c, i) => [c.name, beats[i]!]));
        assertDerived({ channels }, verdict, explanation, beatMap);
      }),
      { numRuns: 300 },
    );
  });

  it("Problem_Statistic numbers equal manifest counts (real manifest and generated manifests)", () => {
    const check = (records: readonly Pick<ManifestEntry, "recordId" | "label">[]) => {
      const stat = problemStatistic({ records: records as ManifestEntry[] });
      const falseCount = records.filter((r) => r.label === false).length;
      expect(stat.falseCount).toBe(falseCount);
      expect(stat.total).toBe(records.length);
      expect(stat.text).toBe(t("guided.problem.sentence", { falseCount, total: records.length }));
      expect(numbersIn(stat.text)).toEqual([String(falseCount), String(records.length)]);
    };
    check(MANIFEST.records);
    fc.assert(
      fc.property(
        fc.array(fc.record({ recordId: fc.constant("x"), label: fc.boolean() }), { maxLength: 300 }),
        (records) => check(records),
      ),
      { numRuns: 200 },
    );
  });

  describe("static scan of src/guided (excluding __tests__)", () => {
    const files = walk(GUIDED_DIR);
    const sources = files.map((f) => ({ file: f, rel: relative(GUIDED_DIR, f), src: readFileSync(f, "utf8") }));

    it("walks the directory and finds the guided modules", () => {
      const rels = sources.map((s) => s.rel);
      for (const known of ["plainText.ts", "annotationModel.ts", "caseVerifier.ts", "GuidedStory.tsx"]) {
        expect(rels).toContain(known);
      }
      expect(rels.some((r) => r.startsWith(`steps${sep}`))).toBe(true);
      expect(rels.some((r) => r.includes("__tests__"))).toBe(false);
    });

    it("imports engine values only from src/engine/index.ts, never scripts/ or stored JSON", () => {
      const bad = sources.flatMap(({ file, rel, src }) => importViolations(file, src).map((v) => `${rel}: ${v}`));
      expect(bad).toEqual([]);
    });

    it("defines no detector, trust check, decision rule, possession or metric formula", () => {
      const bad: string[] = [];
      for (const { rel, src } of sources) {
        for (const name of definedNames(src)) {
          if (ALLOWED_NAMES.has(name)) continue;
          if (FORBIDDEN_NAMES.some((re) => re.test(name))) bad.push(`${rel}: defines ${name}`);
        }
        const code = stripComments(src);
        for (const [what, re] of FORBIDDEN_CODE) if (re.test(code)) bad.push(`${rel}: ${what}`);
      }
      expect(bad).toEqual([]);
    });

    it("has no record id literal except PREFERRED_DEFAULT_ID in caseVerifier.ts", () => {
      const bad = sources.flatMap(({ file, rel, src }) => recordIdViolations(file, src).map((v) => `${rel} ${v}`));
      expect(bad).toEqual([]);
      const verifier = sources.find((s) => s.rel === "caseVerifier.ts")!;
      expect(verifier.src.match(/PREFERRED_DEFAULT_ID = "[a-z]\d{3}[a-z]"/g)).toHaveLength(1);
    });

    it("guided.* and term.* strings contain no record id (Req 9.7)", () => {
      const bad = Object.entries(STRINGS)
        .filter(([k]) => k.startsWith("guided.") || k.startsWith("term."))
        .filter(([, e]) => /\b[a-z]\d{3}[a-z]\b/.test(e.text))
        .map(([k]) => k);
      expect(bad).toEqual([]);
    });

    it("the scan itself flags re-implemented engine logic (self-check)", () => {
      const fake = join(GUIDED_DIR, "fake.ts");
      expect(importViolations(fake, `import { detectBeats } from "../engine/beats";`)).toHaveLength(1);
      expect(importViolations(fake, `import {\n  decide,\n} from "../engine/decision.ts";`)).toHaveLength(1);
      expect(importViolations(fake, `import { decide } from "../engine/index";`)).toEqual([]);
      expect(importViolations(fake, `import data from "./verdicts.json";`)).toHaveLength(1);
      expect(definedNames(`function detectBeatsLocal() {}\nconst physionetScore = 1;`)).toEqual([
        "detectBeatsLocal",
        "physionetScore",
      ]);
      expect(FORBIDDEN_CODE.some(([, re]) => re.test(`const x = { verdict: "SUPPRESS" };`))).toBe(true);
      expect(FORBIDDEN_CODE.some(([, re]) => re.test(`if (r.longestGapSec >= 4) {}`))).toBe(true);
      expect(recordIdViolations(fake, `const id = "a279l";`)).toHaveLength(1);
    });
  });
});
