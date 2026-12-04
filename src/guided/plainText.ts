// Plain-English template system for the Guided_Story (guided-experience design
// "Plain-English template system"). Pure functions: every sentence is chosen by
// engine values only (Verdict, Decision_Rule id, Sensor_Status, failedCheck, role)
// and filled only from engine, manifest or sample values (Req 9.3). All copy lives
// in strings.ts. No record id and no per-record prose (Req 7.10, 9.7).
//
// Decides nothing: verdicts, rules and reports are the engine's.

import { DISPLAY_LABELS, EVIDENCE_WINDOW, GAP_LIMIT_SEC, type ChannelReport, type DecisionRuleId, type Explanation, type Verdict } from "../engine/index";
import type { Manifest } from "../data/manifest";
import { GUIDED_CHECK_KEYS, t, type StringKey } from "../strings";
import { selectAlibi } from "./alibiChannel";
import { sensorName, term, verdictTerm, type SensorRef, type Term } from "./vocabulary";

/** Word count as the wording budgets measure it (whitespace-separated). */
export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Reason_Line budget (Req 4.4). */
export const REASON_MAX_WORDS = 20;
/** Fault_Explanation budget (Req 11.9). */
export const FAULT_EXPLANATION_MAX_WORDS = 40;

// ── Verdict ──────────────────────────────────────────────────────────────

/** Verdict_Headline (Req 4.2): "Alarm stays on" for RETAIN, "Alarm can wait" for SUPPRESS. */
export function verdictHeadline(verdict: Verdict): string {
  return verdictTerm(verdict).plain;
}

/** Secondary label under the headline: the engine Display_Label (Req 4.3, 4.7). */
export function secondaryLabel(verdict: Verdict): string {
  return DISPLAY_LABELS[verdict];
}

// ── Reason_Line ──────────────────────────────────────────────────────────

export interface ReasonLine {
  /** Primary plain text. */
  readonly text: string;
  /** Decision_Rule id, shown only as a secondary Technical_Term (Req 5.6). */
  readonly ruleId: string;
  /** True when no plain template exists and `text` is the engine's own rule text (Assumption 2). */
  readonly technicalDetail: boolean;
}

const REASON_KEYS: Readonly<Record<DecisionRuleId, StringKey>> = {
  "alibi-confirmed": "guided.reason.alibi-confirmed",
  "no-trustworthy-alibi": "guided.reason.no-trustworthy-alibi",
  "silent-witness-veto": "guided.reason.silent-witness-veto",
  "no-evidence": "guided.reason.no-evidence",
};

const isKnownRule = (id: string): id is DecisionRuleId => Object.prototype.hasOwnProperty.call(REASON_KEYS, id);

/** Names a report's sensor by Plain_Term, adding the channel name when its role repeats (Req 5.4). */
export function sensorPlain(report: SensorRef, explanation: Explanation): string {
  return sensorName(report, explanation.channelReports).plain;
}

/**
 * Reason_Line keyed by the Decision_Rule id (Req 4.4-4.6). `alibi-confirmed`
 * names the Alibi_Channel by its Plain_Term. An unknown id, or `alibi-confirmed`
 * with no displayable Alibi_Channel, renders the engine's `rule.text` with the
 * "technical detail" marker rather than inventing a reason.
 */
export function reasonLine(explanation: Explanation): ReasonLine {
  const { id, text } = explanation.rule;
  const technical = (): ReasonLine => ({ text: t("guided.reason.unknown", { text }), ruleId: id, technicalDetail: true });
  if (!isKnownRule(id)) return technical();
  if (id === "alibi-confirmed") {
    const alibi = selectAlibi(explanation);
    if (!alibi) return technical();
    return { text: t(REASON_KEYS[id], { alibi: sensorPlain(alibi, explanation) }), ruleId: id, technicalDetail: false };
  }
  return { text: t(REASON_KEYS[id]), ruleId: id, technicalDetail: false };
}

/** Reasoning_Step rule sentence (Req 8.4): "Deciding rule: <Reason_Line>", rule id secondary. */
export function ruleSentence(explanation: Explanation): ReasonLine {
  const reason = reasonLine(explanation);
  return { ...reason, text: t("guided.reasoning.rule", { reason: reason.text }) };
}

const RULE_DEF_KEYS: Readonly<Record<DecisionRuleId, StringKey>> = {
  "alibi-confirmed": "guided.rule.alibi-confirmed.def",
  "no-trustworthy-alibi": "guided.rule.no-trustworthy-alibi.def",
  "silent-witness-veto": "guided.rule.silent-witness-veto.def",
  "no-evidence": "guided.rule.no-evidence.def",
};

/**
 * Term_Definition for the Decision_Rule id shown as a Technical_Term (Req 5.3,
 * 5.6), filled from the engine constants. An unknown id gets the engine's own
 * rule text, never an invented definition.
 */
export function ruleDefinition(explanation: Explanation): string {
  const { id, text } = explanation.rule;
  if (!isKnownRule(id)) return text;
  return t(RULE_DEF_KEYS[id], {
    window: formatSec(EVIDENCE_WINDOW.endSec - EVIDENCE_WINDOW.startSec),
    gap: formatSec(GAP_LIMIT_SEC),
  });
}

// ── Sensor_Status and failed checks ──────────────────────────────────────

export type SensorStatusKind = "trusted" | "silent" | "untrusted";

export interface SensorStatus {
  readonly kind: SensorStatusKind;
  /** Plain_Term / Technical_Term pair for the status. */
  readonly term: Term;
}

/**
 * Sensor_Status (glossary): trusted → "proof of heartbeat"; else silentWitness →
 * "a working sensor that sees no heartbeat"; else "can't be trusted".
 */
export function sensorStatus(report: Pick<ChannelReport, "trusted" | "silentWitness">): SensorStatus {
  if (report.trusted) return { kind: "trusted", term: term("alibi") };
  if (report.silentWitness) return { kind: "silent", term: term("silent") };
  return { kind: "untrusted", term: term("noEvidence") };
}

const isCheckNumber = (n: number | null): n is keyof typeof GUIDED_CHECK_KEYS =>
  n !== null && Object.prototype.hasOwnProperty.call(GUIDED_CHECK_KEYS, n);

/** Plain phrase for trust check 1-6 (Req 5.5); null for null or an unknown number. */
export function failedCheckPhrase(n: number | null): string | null {
  return isCheckNumber(n) ? t(GUIDED_CHECK_KEYS[n]) : null;
}

// ── Number formatting (the rounding every displayed number uses) ─────────

/** Heart rate as displayed: whole beats a minute. */
export function formatBpm(bpm: number): string {
  return String(Math.round(bpm));
}

/** Seconds as displayed: one decimal place. */
export function formatSec(sec: number): string {
  return sec.toFixed(1);
}

// ── Summary Annotation (Req 7.2) ─────────────────────────────────────────

type SummaryReport = Pick<
  ChannelReport,
  "trusted" | "silentWitness" | "failedCheck" | "heartRateBpm" | "beatsFound" | "longestGapSec"
>;

/**
 * One summary Annotation per questioned channel, keyed by Sensor_Status and
 * failedCheck and filled with the report's own numbers. A trusted channel whose
 * longest gap reaches GAP_LIMIT_SEC is not called "steady" (it is not proof).
 */
export function summaryAnnotation(report: SummaryReport): string {
  const status = sensorStatus(report);
  if (status.kind === "trusted") {
    if (report.longestGapSec < GAP_LIMIT_SEC && report.heartRateBpm !== null) {
      return t("guided.annotation.trusted", { bpm: formatBpm(report.heartRateBpm) });
    }
    return t("guided.annotation.trustedGap", { sec: formatSec(report.longestGapSec) });
  }
  if (status.kind === "silent") return t("guided.annotation.silent", { sec: formatSec(report.longestGapSec) });
  const check = failedCheckPhrase(report.failedCheck);
  return check === null ? t("guided.annotation.untrustedNoCheck") : t("guided.annotation.untrusted", { check });
}

// ── Fault_Explanation (Req 11) ───────────────────────────────────────────

export interface EngineOutcome {
  readonly verdict: Verdict;
  readonly explanation: Explanation;
}

export interface FaultExplanationInput {
  readonly clean: EngineOutcome;
  readonly faulted: EngineOutcome;
  /** Channel name the Guided_Fault was applied to. */
  readonly target: string;
}

export interface FaultExplanation {
  readonly text: string;
  readonly changed: boolean;
  /** Check number named in `text`, if any (always the faulted target's own failedCheck). */
  readonly namedCheck: number | null;
  /** Channel named as remaining proof in `text`, if any (always trusted in the faulted Explanation). */
  readonly proofChannel: string | null;
}

interface Fragment {
  readonly text: string;
  /** Lower drops first when over budget; Infinity never drops. */
  readonly priority: number;
}

/**
 * Fault_Explanation from the clean and faulted engine outcomes (Req 11.1-11.7).
 * Keyed by: verdict changed, both rule ids (via the faulted Reason_Line),
 * whether the target was the clean Alibi_Channel, the target's faulted
 * Sensor_Status and failedCheck, and the faulted Alibi_Channel. Kept within
 * 40 words by dropping the least important fragments (Req 11.9).
 */
export function faultExplanation({ clean, faulted, target }: FaultExplanationInput): FaultExplanation {
  const changed = clean.verdict !== faulted.verdict;
  const headline = verdictHeadline(faulted.verdict);
  const cleanAlibi = selectAlibi(clean.explanation);
  const faultedAlibi = selectAlibi(faulted.explanation);
  const targetWasAlibi = cleanAlibi !== null && cleanAlibi.name === target;
  const targetReport = faulted.explanation.channelReports.find((r) => r.name === target) ?? null;

  const frags: Fragment[] = [
    { text: t(changed ? "guided.faultExpl.changed" : "guided.faultExpl.same", { headline }), priority: Infinity },
  ];

  let namedCheck: number | null = null;
  if (targetReport) {
    const sensor = sensorPlain(targetReport, faulted.explanation);
    const status = sensorStatus(targetReport);
    const check = failedCheckPhrase(targetReport.failedCheck);
    if (status.kind === "silent") {
      frags.push({ text: t("guided.faultExpl.silent", { sensor }), priority: 2 });
    } else if (status.kind === "untrusted" && check !== null) {
      frags.push({ text: t("guided.faultExpl.check", { sensor, check }), priority: 3 });
      namedCheck = targetReport.failedCheck;
    }
  }

  let proofChannel: string | null = null;
  if (faulted.verdict === "SUPPRESS" && faultedAlibi) {
    frags.push({
      text: t("guided.faultExpl.proofStands", { sensor: sensorPlain(faultedAlibi, faulted.explanation) }),
      priority: 4,
    });
    proofChannel = faultedAlibi.name;
  } else if (faulted.verdict === "RETAIN" && targetWasAlibi && changed && faultedAlibi === null) {
    // Only claim "only proof removed" when the alarm really came back and no proof is left.
    frags.push({ text: t("guided.faultExpl.removedProof"), priority: 4 });
  } else if (faulted.verdict === "RETAIN" && changed) {
    const reason = reasonLine(faulted.explanation);
    if (!reason.technicalDetail) frags.push({ text: reason.text, priority: 4 });
  }

  if (!targetWasAlibi && !changed) frags.push({ text: t("guided.faultExpl.notRelying"), priority: 5 });

  // Display order is the push order; drop lowest priority first until within budget.
  const kept = [...frags];
  const total = () => wordCount(kept.map((f) => f.text).join(" "));
  while (total() > FAULT_EXPLANATION_MAX_WORDS) {
    let drop = -1;
    for (let i = 0; i < kept.length; i++) {
      if (kept[i]!.priority === Infinity) continue;
      if (drop < 0 || kept[i]!.priority < kept[drop]!.priority) drop = i;
    }
    if (drop < 0) break;
    const [removed] = kept.splice(drop, 1);
    if (removed && removed.priority === 3) namedCheck = null;
    if (removed && removed.priority === 4) proofChannel = null;
  }

  return { text: kept.map((f) => f.text).join(" "), changed, namedCheck, proofChannel };
}

// ── Expert_Reveal (Req 12.3, 12.4) ───────────────────────────────────────

export interface ExpertRevealText {
  /** Plain finding; tagged expert-reveal (may say "false alarm"). */
  readonly finding: string;
  /** Technical_Term: "not asystole" or "true asystole". */
  readonly tech: string;
  /** Whether the clean engine Verdict agrees with the Expert_Label. */
  readonly agrees: boolean;
  readonly agreement: string;
}

/** SUPPRESS agrees with not asystole (label false); RETAIN agrees with true asystole (label true). */
export function expertReveal(label: boolean, cleanVerdict: Verdict): ExpertRevealText {
  const agrees = label ? cleanVerdict === "RETAIN" : cleanVerdict === "SUPPRESS";
  return {
    finding: t(label ? "guided.expert.true" : "guided.expert.false"),
    tech: t(label ? "label.true" : "label.false"),
    agrees,
    agreement: t(agrees ? "guided.expert.agree" : "guided.expert.disagree"),
  };
}

// ── Problem_Statistic (Req 1.2, Assumption 8) ────────────────────────────

export interface ProblemStatistic {
  readonly falseCount: number;
  readonly total: number;
  readonly text: string;
}

/** Counts not-asystole records and all records in the manifest, at runtime. */
export function problemStatistic(manifest: Pick<Manifest, "records">): ProblemStatistic {
  const total = manifest.records.length;
  const falseCount = manifest.records.filter((r) => r.label === false).length;
  return { falseCount, total, text: t("guided.problem.sentence", { falseCount, total }) };
}
