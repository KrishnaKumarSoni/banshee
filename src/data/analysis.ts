// Engine adapter for the Ward and the Lab (Req 5.1-5.4).
// Every verdict, rule, Channel_Report, naive verdict and beat time shown in the
// UI comes from here, and everything here comes from the engine. This module
// only builds the answer-blind EngineInput, calls the engine and memoizes.

import {
  decide,
  detectBeats,
  DISPLAY_LABELS,
  naiveFilter,
  type EngineInput,
  type Explanation,
  type NaiveResult,
  type ProcessedRecord,
  type Verdict,
} from "../engine/index";
import { t } from "../strings";

/** Possession key for unpossessed records. Task 5.2 adds keys for possessed configs. */
export const CLEAN_KEY = "clean";

export interface Analysis {
  ok: true;
  recordId: string;
  verdict: Verdict;
  explanation: Explanation;
  naive: NaiveResult;
  /** Engine beat times (s from record start) per channel name. */
  beats: Record<string, number[]>;
}

/** The engine threw. The UI shows `message` and no verdict banner. */
export interface AnalysisError {
  ok: false;
  recordId: string;
  /** "Engine error: <detail>. No verdict is shown." */
  message: string;
  detail: string;
}

export type AnalysisResult = Analysis | AnalysisError;

/** Answer-blind engine input: `recordId` and `channels` only, never label or split (Req 5.4). */
export function toEngineInput(rec: ProcessedRecord): EngineInput {
  return { recordId: rec.recordId, channels: rec.channels };
}

/** Verdict_Banner text, taken from the engine display labels (Req 5.3). */
export function bannerText(v: Verdict): string {
  return DISPLAY_LABELS[v];
}

/** Short title for the error state ("Engine error"). */
export function engineErrorTitle(): string {
  return t("verdict.engineError");
}

const MAX_ENTRIES = 512;
const memo = new Map<string, AnalysisResult>();

const memoKey = (recordId: string, possessionKey: string): string => `${recordId}|${possessionKey}`;

function compute(rec: ProcessedRecord): AnalysisResult {
  const input = toEngineInput(rec);
  try {
    const decision = decide(input);
    const naive = naiveFilter(input);
    const beats: Record<string, number[]> = {};
    for (const ch of input.channels) beats[ch.name] = detectBeats(ch);
    return {
      ok: true,
      recordId: rec.recordId,
      verdict: decision.verdict,
      explanation: decision.explanation,
      naive,
      beats,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      recordId: rec.recordId,
      message: t("verdict.engineErrorDetail", { message: detail }),
      detail,
    };
  }
}

/**
 * Analyse a record with the engine, memoized by `recordId|possessionKey`.
 * The engine is deterministic, so a cached result equals a fresh one.
 * Callers must pass a distinct `possessionKey` for every distinct possessed
 * version of a record (task 5.2).
 */
export function analyse(rec: ProcessedRecord, possessionKey: string = CLEAN_KEY): AnalysisResult {
  const key = memoKey(rec.recordId, possessionKey);
  const hit = memo.get(key);
  if (hit) return hit;
  const result = compute(rec);
  if (memo.size >= MAX_ENTRIES) {
    const oldest = memo.keys().next().value;
    if (oldest !== undefined) memo.delete(oldest);
  }
  memo.set(key, result);
  return result;
}

/** Test helper: drop all memoized results. */
export function clearAnalysisCache(): void {
  memo.clear();
}
