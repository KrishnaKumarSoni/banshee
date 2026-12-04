// Naive_Filter baseline (Req 9).
//
// Runs the same Beat_Detector as Banshee on ABP and PLETH channels only, never
// ECG, and applies no trust checks. It returns SUPPRESS if any pulse channel has
// Full_Coverage (Longest_Gap < 4.0 s over the Evidence_Window), else RETAIN.
//
// Its detector fires on noise and on ghost pulses. That is intended: the baseline
// exists only to show why trust checks matter. Banshee's verdicts never come from
// here; the Decision_Engine does not import this module (Req 9.4).

import { detectBeats } from "./beats";
import { evidenceBeats, heartRateBpm, longestGapSec } from "./report";
import { SPEC } from "./thresholds";
import type { Channel, DecisionRule, EngineInput, Role, Verdict } from "./types";

/** Per-channel report for the naive filter: no trust verdict, because it runs no trust checks. */
export interface NaiveChannelReport {
  name: string;
  role: Role;
  beatsFound: number;
  heartRateBpm: number | null;
  longestGapSec: number;
  /** Longest_Gap < 4.0 s over the Evidence_Window. */
  fullCoverage: boolean;
}

export interface NaiveResult {
  verdict: Verdict;
  /** One report per ABP or PLETH channel, in input order. ECG channels are not examined. */
  channelReports: NaiveChannelReport[];
  rule: DecisionRule;
}

const isPulseChannel = (ch: Channel): boolean => ch.role === "ABP" || ch.role === "PLETH";

function safeBeats(ch: Channel): number[] {
  try {
    return detectBeats(ch);
  } catch {
    return [];
  }
}

/** Accepts an EngineInput; a full ProcessedRecord also fits, and its label and split are ignored. */
export function naiveFilter(input: EngineInput): NaiveResult {
  const channelReports: NaiveChannelReport[] = input.channels.filter(isPulseChannel).map((ch) => {
    const beats = safeBeats(ch);
    const gap = longestGapSec(beats);
    return {
      name: ch.name,
      role: ch.role,
      beatsFound: evidenceBeats(beats).length,
      heartRateBpm: heartRateBpm(beats),
      longestGapSec: gap,
      fullCoverage: gap < SPEC.GAP_LIMIT_SEC,
    };
  });

  const covering = channelReports.filter((r) => r.fullCoverage).map((r) => r.name);
  if (covering.length > 0) {
    return {
      verdict: "SUPPRESS",
      channelReports,
      rule: {
        id: "naive-pulse-beats",
        text: `Naive filter: beats detected across the last 16 s on ${covering.join(", ")} (no trust checks)`,
      },
    };
  }
  if (channelReports.length === 0) {
    return {
      verdict: "RETAIN",
      channelReports,
      rule: { id: "naive-no-pulse-channel", text: "Naive filter: no ABP or PLETH channel to examine" },
    };
  }
  return {
    verdict: "RETAIN",
    channelReports,
    rule: {
      id: "naive-no-pulse-beats",
      text: "Naive filter: no ABP or PLETH channel shows beats across the last 16 s without a gap of 4 s or more",
    },
  };
}
