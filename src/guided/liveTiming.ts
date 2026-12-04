// Live proof of analysis (guided-experience Req A5.1-A5.3).
// "Analysed in your browser in N ms · S samples". N is measured with
// performance.now() around the first engine run for a (recordId, fault key);
// S is counted from the analysed record's channels. Nothing here is a constant
// or a stored value: both numbers come from this session's run and the record.
//
// The analysis adapter (src/data/analysis.ts) memoises, so an `analyse` call
// may be a cache hit that took no engine time. The first time a key is seen,
// this module therefore times a fresh, un-memoised run of the same engine work
// the adapter does (decide, naiveFilter, detectBeats per channel, through
// src/engine/index.ts) on the same answer-blind input. Repeat calls for the
// key return that first measurement without running the engine again.

import { decide, detectBeats, naiveFilter, type ProcessedRecord } from "../engine/index";
import { CLEAN_KEY, toEngineInput } from "../data/analysis";
import { t } from "../strings";

export interface LiveTiming {
  /** Elapsed milliseconds of the first engine run for this key. */
  readonly ms: number;
  /** Samples analysed: the sum of the record's channel sample counts. */
  readonly samples: number;
}

const measured = new Map<string, number>();

/** Cache key: record id plus the fault key (`CLEAN_KEY` or `possessionKey(config)`). */
export const timingKey = (recordId: string, faultKey: string = CLEAN_KEY): string => `${recordId}|${faultKey}`;

/**
 * Time `run` with performance.now() the first time `key` is seen and remember
 * the elapsed milliseconds. Later calls with the same key return the first
 * measurement and do not call `run`.
 */
export function timedAnalyse(key: string, run: () => unknown): number {
  const hit = measured.get(key);
  if (hit !== undefined) return hit;
  const start = performance.now();
  run();
  const ms = performance.now() - start;
  measured.set(key, ms);
  return ms;
}

/** The adapter's engine work on `rec`, un-memoised. The result is discarded; only its duration is used. */
function engineRun(rec: ProcessedRecord): void {
  const input = toEngineInput(rec);
  decide(input);
  naiveFilter(input);
  for (const ch of input.channels) detectBeats(ch);
}

/** Sum of channel sample counts of the analysed record (the faulted record when a fault is applied). */
export function samplesAnalysed(rec: Pick<ProcessedRecord, "channels">): number {
  return rec.channels.reduce((n, ch) => n + ch.samples.length, 0);
}

/**
 * Live timing for the analysed record. Pass the faulted record and its
 * `possessionKey(config)` when a fault is applied, else the clean record.
 * Returns null if the engine throws (the screen then shows no verdict anyway).
 */
export function liveTiming(rec: ProcessedRecord, faultKey: string = CLEAN_KEY): LiveTiming | null {
  try {
    const ms = timedAnalyse(timingKey(rec.recordId, faultKey), () => engineRun(rec));
    return { ms, samples: samplesAnalysed(rec) };
  } catch {
    return null;
  }
}

/** N for display: a whole number of milliseconds, or "<1" below one millisecond. */
export function formatMs(ms: number): string {
  return ms < 1 ? t("guided.timing.lessThanOne") : String(Math.round(ms));
}

const COUNT_FORMAT = new Intl.NumberFormat("en-US");

/** S for display, with thousands separators. */
export function formatCount(n: number): string {
  return COUNT_FORMAT.format(n);
}

/** Test helper: forget every measurement. */
export function clearLiveTimings(): void {
  measured.clear();
}
