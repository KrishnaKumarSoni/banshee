// Decision_Engine (Req 7, 8): Banshee's verdict and its explanation.
//
// Prime directive: when in doubt, scream. SUPPRESS needs positive, trustworthy
// evidence of a pulse. Every other path, including every unexpected condition,
// returns RETAIN.
//
// Rules, first match wins:
//   1. no-evidence           no channels, or the input could not be read   -> RETAIN
//   2. silent-witness-veto   any channel of any role is a Silent_Witness    -> RETAIN
//   3. alibi-confirmed       a Trusted_Witness has Full_Coverage            -> SUPPRESS
//   4. no-trustworthy-alibi  otherwise                                      -> RETAIN
//
// decide() reads only input.channels. It never reads recordId, label or split, so
// a full ProcessedRecord can be passed and its answer stays invisible (Req 7.10, P5).
// Only the pre-onset samples matter: detectBeats and checkTrust read the first
// 3750 samples, and this module never touches samples itself (Req 7.7, P3).
// The Naive_Filter is not imported here (Req 9.4).

import { detectBeats } from "./beats";
import { decode } from "./codec";
import { buildReport } from "./report";
import { SPEC } from "./thresholds";
import { checkTrust } from "./trust";
import type { Channel, ChannelReport, DecisionRule, EngineInput, Explanation, Role, Verdict } from "./types";

/** Fixed display labels. Neither contains the words "false alarm" (Req 7.9). */
export const DISPLAY_LABELS: Readonly<Record<Verdict, string>> = Object.freeze({
  RETAIN: "BANSHEE SCREAMS: no trustworthy alibi",
  SUPPRESS: "ALIBI CONFIRMED: trusted evidence of pulse",
});

export type DecisionRuleId = "no-evidence" | "silent-witness-veto" | "alibi-confirmed" | "no-trustworthy-alibi";

export interface Decision {
  verdict: Verdict;
  explanation: Explanation;
}

const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

const fmtSec = (s: number): string => `${s.toFixed(1)} s`;

const witnessName = (r: ChannelReport): string => `${r.name} (${r.role})`;

/** Report for a channel whose analysis failed: untrusted, not silent, no beats (Req 7.6). */
function errorReport(ch: unknown, index: number, reason: string): ChannelReport {
  const c = (typeof ch === "object" && ch !== null ? ch : {}) as Partial<Channel>;
  return {
    name: typeof c.name === "string" ? c.name : `channel ${index + 1}`,
    role: c.role as Role,
    trusted: false,
    silentWitness: false,
    failedCheck: null,
    failedCheckName: null,
    failureDetail: `analysis failed: ${reason}; channel treated as untrusted`,
    beatsFound: 0,
    heartRateBpm: null,
    longestGapSec: SPEC.EVIDENCE_WINDOW_SEC,
  };
}

function isFiniteReport(r: ChannelReport): boolean {
  return (
    Number.isFinite(r.beatsFound) &&
    Number.isFinite(r.longestGapSec) &&
    (r.heartRateBpm === null || Number.isFinite(r.heartRateBpm))
  );
}

/** Analyse one channel. Never throws. */
function analyseChannel(ch: unknown, index: number): ChannelReport {
  try {
    const c = ch as Channel;
    if (typeof ch !== "object" || ch === null) return errorReport(ch, index, "not a channel");
    if (!ROLES.includes(c.role)) return errorReport(ch, index, `unknown role ${String(c.role)}`);
    if (!c.samples || typeof c.samples.length !== "number") return errorReport(ch, index, "no sample array");
    const beats = detectBeats(c);
    if (!Array.isArray(beats)) return errorReport(ch, index, "beat detector returned no beat list");
    const report = buildReport(c, beats, checkTrust(c, beats));
    if (!isFiniteReport(report)) return errorReport(ch, index, "non-finite result");
    return report;
  } catch (e) {
    return errorReport(ch, index, e instanceof Error ? e.message : String(e));
  }
}

function retain(channelReports: ChannelReport[], rule: DecisionRule): Decision {
  return { verdict: "RETAIN", explanation: { channelReports, rule } };
}

function noEvidence(channelReports: ChannelReport[], text: string): Decision {
  return retain(channelReports, { id: "no-evidence", text });
}

/**
 * Options for decide(). Cost reporting only (Req 13.4): the benchmark uses
 * `disableSilentWitnessVeto: true` to count dev false alarms the veto keeps
 * retained. Banshee's real verdicts (UI, bench verdicts, Horde, data check)
 * never pass it, so they always apply the veto (Req 7.2).
 */
export interface DecideOptions {
  /** Skip rule 2 (silent-witness-veto). Default false. Never use for a real verdict. */
  disableSilentWitnessVeto?: boolean;
}

/** Apply rules 2-4 to finished channel reports. */
function applyRules(reports: ChannelReport[], disableSilentWitnessVeto: boolean): Decision {
  const silent = disableSilentWitnessVeto ? [] : reports.filter((r) => r.silentWitness);
  if (silent.length > 0) {
    const who = silent.map((r) => `${witnessName(r)} shows no beat for ${fmtSec(r.longestGapSec)}`).join("; ");
    return retain(reports, {
      id: "silent-witness-veto",
      text:
        `Silent witness veto: ${who} while connected, not clipped or frozen and not noise-dominated. ` +
        `A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.`,
    });
  }

  const covering = reports.filter((r) => r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC);
  if (covering.length > 0) {
    const who = covering
      .map((r) => `${witnessName(r)} at ${r.heartRateBpm === null ? "?" : Math.round(r.heartRateBpm)} bpm, longest gap ${fmtSec(r.longestGapSec)}`)
      .join("; ");
    return {
      verdict: "SUPPRESS",
      explanation: {
        channelReports: reports,
        rule: {
          id: "alibi-confirmed",
          text: `Alibi confirmed: ${who}. Trusted beats cover the last 16 s with no gap of 4 s or more, and no silent witness.`,
        },
      },
    };
  }

  return retain(reports, {
    id: "no-trustworthy-alibi",
    text: "No trustworthy alibi: no channel passed all six trust checks with beats covering the last 16 s without a gap of 4 s or more.",
  });
}

/**
 * Banshee's verdict for one alarm. Accepts an EngineInput; a ProcessedRecord fits
 * structurally, and its label and split are never read.
 *
 * `options` exists only for veto cost reporting; omit it for every real verdict.
 */
export function decide(input: EngineInput, options?: DecideOptions): Decision {
  // Only an explicit `true` disables the veto; anything else keeps it (when in doubt, scream).
  const disableVeto = options?.disableSilentWitnessVeto === true;
  let channels: unknown[];
  try {
    const raw = (input as { channels?: unknown } | null | undefined)?.channels;
    if (!Array.isArray(raw)) return noEvidence([], "No evidence: the record has no readable channel list.");
    channels = raw;
  } catch {
    return noEvidence([], "No evidence: the record could not be read.");
  }

  if (channels.length === 0) return noEvidence([], "No evidence: the record has no channels.");

  try {
    return applyRules(channels.map(analyseChannel), disableVeto);
  } catch (e) {
    // Unreachable in normal operation; if it happens, scream with one report per channel.
    const reason = e instanceof Error ? e.message : String(e);
    return noEvidence(
      channels.map((ch, i) => errorReport(ch, i, reason)),
      `No evidence: the engine could not evaluate the record (${reason}).`,
    );
  }
}

/**
 * Decode a Processed_Record JSON and decide. A decode failure (CodecError or any
 * other error) is missing evidence: RETAIN with rule no-evidence (Req 7.5).
 */
export function decideJson(json: unknown): Decision {
  let input: EngineInput;
  try {
    input = decode(json);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return noEvidence([], `No evidence: the record could not be decoded (${reason}).`);
  }
  return decide(input);
}
