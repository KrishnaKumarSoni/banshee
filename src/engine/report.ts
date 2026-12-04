// Channel_Report builder, Longest_Gap and heart rate (Req 6).
//
// All three measures look only at the Evidence_Window [14.0, 30.0) s: exactly the
// last 16.0 s before Onset. A beat at exactly 14.0 s is inside; beats before it,
// and anything at or after Onset, are ignored (no lookahead, P3).
//
// Longest_Gap is the largest of:
//   - Evidence_Window start -> first beat,
//   - every interval between consecutive beats,
//   - last beat -> Onset.
// With no beats in the window it is the full 16.0 s (Req 6.2, 6.3).
//
// Heart rate is 60 / mean beat-to-beat interval of the Evidence_Window beats, and
// null with fewer than 2 beats (Req 6.1).
//
// Non-finite beat times are dropped rather than trusted. Dropping a beat can only
// lengthen Longest_Gap, which moves toward RETAIN (prime directive).

import { SPEC } from "./thresholds";
import type { Channel, ChannelReport, TrustResult } from "./types";

const WIN_START = SPEC.EVIDENCE_WINDOW_START_SEC;
const WIN_END = SPEC.EVIDENCE_WINDOW_END_SEC;

/** Beat times inside the Evidence_Window [14.0, 30.0), finite, sorted ascending. */
export function evidenceBeats(beats: readonly number[]): number[] {
  return beats
    .filter((t) => Number.isFinite(t) && t >= WIN_START && t < WIN_END)
    .sort((a, b) => a - b);
}

/** Longest_Gap in seconds over the Evidence_Window. No beats -> 16.0 s. */
export function longestGapSec(beats: readonly number[]): number {
  const inWin = evidenceBeats(beats);
  if (inWin.length === 0) return SPEC.EVIDENCE_WINDOW_SEC;
  let gap = inWin[0]! - WIN_START;
  for (let i = 1; i < inWin.length; i++) {
    gap = Math.max(gap, inWin[i]! - inWin[i - 1]!);
  }
  return Math.max(gap, WIN_END - inWin[inWin.length - 1]!);
}

/** Heart rate in bpm from Evidence_Window beats; null with fewer than 2 beats. */
export function heartRateBpm(beats: readonly number[]): number | null {
  const inWin = evidenceBeats(beats);
  if (inWin.length < 2) return null;
  const span = inWin[inWin.length - 1]! - inWin[0]!;
  if (!(span > 0)) return null;
  const hr = (60 * (inWin.length - 1)) / span;
  return Number.isFinite(hr) ? hr : null;
}

/** One Channel_Report per channel (Req 6.1). `beats` are seconds from record start. */
export function buildReport(channel: Channel, beats: readonly number[], trust: TrustResult): ChannelReport {
  const report: ChannelReport = {
    name: channel.name,
    role: channel.role,
    trusted: trust.trusted,
    silentWitness: trust.silent,
    failedCheck: trust.failedCheck,
    failedCheckName: trust.name,
    beatsFound: evidenceBeats(beats).length,
    heartRateBpm: heartRateBpm(beats),
    longestGapSec: longestGapSec(beats),
  };
  if (trust.detail !== undefined) report.failureDetail = trust.detail;
  return report;
}
