// Waveform Annotation model for the Guided_Story (guided-experience Req 7).
// Pure: builds what to point at from engine beat times (`detectBeats`, via the
// analysis adapter), Channel_Reports, the Explanation, the record's samples and
// the engine constants EVIDENCE_WINDOW, GAP_LIMIT_SEC, ONSET_SEC and FS_HZ.
// It locates things for display and decides nothing. Numbers shown are the
// engine's own (longestGapSec, heartRateBpm) or measured from samples.
//
// Every Annotation carries a shape as well as text, so meaning never rests on
// colour alone (Req 7.9). At most 3 are shown at once (Req 7.7).

import {
  EVIDENCE_WINDOW,
  FS_HZ,
  GAP_LIMIT_SEC,
  ONSET_SEC,
  type Channel,
  type ChannelReport,
  type Explanation,
  type ProcessedRecord,
} from "../engine/index";
import { t } from "../strings";
import { selectAlibi } from "./alibiChannel";
import { formatSec, summaryAnnotation } from "./plainText";

/** At most this many Annotations at once (Req 7.7). */
export const MAX_ANNOTATIONS = 3;
/** Each Annotation text has at most this many words (Req 7.7). */
export const ANNOTATION_MAX_WORDS = 10;
/** A missing-sample run must last at least this long to be marked "Signal lost here" (Req 7.3). */
export const SIGNAL_LOST_MIN_SEC = 0.5;

/** One channel's evidence, in Explanation order. */
export interface ChannelEvidence {
  readonly channel: Channel;
  readonly report: ChannelReport;
  /** Engine beat times, seconds from record start. */
  readonly beats: readonly number[];
}

export type AnnotationKind = "summary" | "signalLost" | "longGap" | "onset" | "proof" | "faulted";

/** Non-colour carrier of each Annotation (Req 7.9). */
export type AnnotationShape = "label" | "marker" | "span" | "line" | "ticks";

export interface Annotation {
  readonly kind: AnnotationKind;
  /** Channel name, or null for record-wide markers (Onset). */
  readonly channel: string | null;
  readonly text: string;
  readonly shape: AnnotationShape;
  /** Seconds from record start; null for a label with no position. */
  readonly startSec: number | null;
  /** End of a span; equals startSec for point markers. */
  readonly endSec: number | null;
  /** Heartbeat ticks for "proof" (engine beat times in the Evidence_Window). */
  readonly ticks: readonly number[];
  /** The number shown in `text`, unrounded, when there is one. */
  readonly value: number | null;
}

/**
 * Pair each Channel_Report with its decoded channel and engine beat times,
 * in Explanation order. Reports with no matching channel are skipped.
 */
export function channelEvidence(
  record: Pick<ProcessedRecord, "channels">,
  explanation: Explanation,
  beats: Readonly<Record<string, readonly number[]>>,
): ChannelEvidence[] {
  const out: ChannelEvidence[] = [];
  for (const report of explanation.channelReports) {
    const channel = record.channels.find((c) => c.name === report.name);
    if (channel) out.push({ channel, report, beats: beats[report.name] ?? [] });
  }
  return out;
}

// ── Measurements for display ─────────────────────────────────────────────

export interface MissingRun {
  readonly startSec: number;
  readonly durationSec: number;
}

/**
 * Longest run of missing (NaN) samples before Onset, if it lasts at least
 * SIGNAL_LOST_MIN_SEC. Samples at or after Onset are ignored (no lookahead).
 * Ties keep the earliest run.
 */
export function longestMissingRun(samples: ArrayLike<number>, fsHz: number = FS_HZ): MissingRun | null {
  const n = Math.min(samples.length, Math.round(ONSET_SEC * fsHz));
  let bestStart = -1;
  let bestLen = 0;
  let runStart = -1;
  for (let i = 0; i <= n; i++) {
    const missing = i < n && Number.isNaN(samples[i]!);
    if (missing) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      const len = i - runStart;
      if (len > bestLen) {
        bestLen = len;
        bestStart = runStart;
      }
      runStart = -1;
    }
  }
  const durationSec = bestLen / fsHz;
  if (bestStart < 0 || durationSec < SIGNAL_LOST_MIN_SEC) return null;
  return { startSec: bestStart / fsHz, durationSec };
}

export interface Span {
  readonly startSec: number;
  readonly endSec: number;
}

/**
 * Where the longest stretch without a beat lies inside the Evidence_Window,
 * using the engine beat times. Boundaries are the window start, every beat in
 * [start, Onset) and Onset. Display only: the length shown is the engine's
 * `longestGapSec`, never this span. Ties keep the earliest stretch.
 */
export function locateLongestGap(beats: readonly number[]): Span {
  const { startSec, endSec } = EVIDENCE_WINDOW;
  const inWin = beats.filter((b) => Number.isFinite(b) && b >= startSec && b < endSec).sort((a, b) => a - b);
  const edges = [startSec, ...inWin, endSec];
  let best: Span = { startSec: edges[0]!, endSec: edges[1]! };
  for (let i = 1; i < edges.length - 1; i++) {
    if (edges[i + 1]! - edges[i]! > best.endSec - best.startSec) best = { startSec: edges[i]!, endSec: edges[i + 1]! };
  }
  return best;
}

// ── Single Annotations ───────────────────────────────────────────────────

/** Per-channel summary label, chosen by Sensor_Status and failedCheck (Req 7.2). */
export function summaryLabel(ev: ChannelEvidence): Annotation {
  return {
    kind: "summary",
    channel: ev.report.name,
    text: summaryAnnotation(ev.report),
    shape: "label",
    startSec: null,
    endSec: null,
    ticks: [],
    value: null,
  };
}

/** "Signal lost here" at the start of the longest NaN run of 0.5 s or more (Req 7.3). */
export function signalLostMarker(ev: ChannelEvidence): Annotation | null {
  const run = longestMissingRun(ev.channel.samples);
  if (!run) return null;
  return {
    kind: "signalLost",
    channel: ev.report.name,
    text: t("guided.annotation.signalLost"),
    shape: "marker",
    startSec: run.startSec,
    endSec: run.startSec,
    ticks: [],
    value: null,
  };
}

/** "No heartbeat for X s" over the longest Long_Gap in the Evidence_Window (Req 7.4). */
export function longGapSpan(ev: ChannelEvidence): Annotation | null {
  const gap = ev.report.longestGapSec;
  if (!(gap >= GAP_LIMIT_SEC)) return null;
  const span = locateLongestGap(ev.beats);
  return {
    kind: "longGap",
    channel: ev.report.name,
    text: t("guided.annotation.longGap", { sec: formatSec(gap) }),
    shape: "span",
    startSec: span.startSec,
    endSec: span.endSec,
    ticks: [],
    value: gap,
  };
}

/** "Alarm fired here" at Onset (Req 7.5). */
export function onsetMarker(): Annotation {
  return {
    kind: "onset",
    channel: null,
    text: t("guided.annotation.onset"),
    shape: "line",
    startSec: ONSET_SEC,
    endSec: ONSET_SEC,
    ticks: [],
    value: null,
  };
}

/** "Proof of heartbeat" with heartbeat ticks over the Evidence_Window (Req 7.6). */
export function proofHighlight(ev: ChannelEvidence): Annotation {
  const { startSec, endSec } = EVIDENCE_WINDOW;
  return {
    kind: "proof",
    channel: ev.report.name,
    text: t("guided.annotation.proof"),
    shape: "ticks",
    startSec,
    endSec,
    ticks: ev.beats.filter((b) => Number.isFinite(b) && b >= startSec && b < endSec),
    value: null,
  };
}

// ── Annotations per Story_Step ───────────────────────────────────────────

/**
 * "Faulted: <Guided_Fault name>" on the faulted channel's row (Req 10.6): text
 * beside the violet trace, so the fault never rests on colour alone.
 */
export function faultedLabel(channel: string, faultName: string): Annotation {
  return {
    kind: "faulted",
    channel,
    text: t("guided.challenge.faulted", { fault: faultName }),
    shape: "label",
    startSec: null,
    endSec: null,
    ticks: [],
    value: null,
  };
}

export type AnnotationStage =
  | { readonly step: "replay" }
  | { readonly step: "investigation"; readonly channel: string }
  | { readonly step: "verdict" };

/**
 * The Annotations to show at a Story_Step, at most MAX_ANNOTATIONS:
 * - replay: the Onset marker;
 * - investigation of a channel: its summary, its "Signal lost here" marker (or
 *   else its Long_Gap), and the Onset marker;
 * - verdict: "Proof of heartbeat" on the Alibi_Channel when one exists, the Onset
 *   marker, and otherwise the Long_Gap of the first Silent_Witness.
 */
export function annotationsFor(
  stage: AnnotationStage,
  evidence: readonly ChannelEvidence[],
  explanation: Explanation,
): Annotation[] {
  const out: (Annotation | null)[] = [];
  if (stage.step === "replay") {
    out.push(onsetMarker());
  } else if (stage.step === "investigation") {
    const ev = evidence.find((e) => e.report.name === stage.channel);
    if (ev) out.push(summaryLabel(ev), signalLostMarker(ev) ?? longGapSpan(ev));
    out.push(onsetMarker());
  } else {
    const alibi = selectAlibi(explanation);
    const alibiEv = alibi ? evidence.find((e) => e.report.name === alibi.name) : undefined;
    if (alibiEv) {
      out.push(proofHighlight(alibiEv), onsetMarker());
    } else {
      out.push(onsetMarker());
      const silent = evidence.find((e) => e.report.silentWitness);
      if (silent) out.push(longGapSpan(silent));
    }
  }
  return out.filter((a): a is Annotation => a !== null).slice(0, MAX_ANNOTATIONS);
}
