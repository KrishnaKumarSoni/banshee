// Engine adapter for the Ward and the Lab (Req 5.1-5.4).
// Every verdict, rule, Channel_Report, naive verdict and beat time shown in the
// UI comes from here, and everything here comes from the engine. This module
// only builds the answer-blind EngineInput, calls the engine and memoizes.

import {
  decide,
  detectBeats,
  DISPLAY_LABELS,
  GRID_POSSESSIONS,
  naiveFilter,
  type EngineInput,
  type Explanation,
  type NaiveResult,
  type NamedPossession,
  type ProcessedRecord,
  type Verdict,
} from "../engine/index";
import { t } from "../strings";
import { possessionKey, type PossessionConfig, type PossessionFamily } from "./possessionTypes";

export type { PossessionConfig, PossessionFamily } from "./possessionTypes";
export { possessionKey } from "./possessionTypes";

/** Possession key for unpossessed records. Possessed configs use `possessionKey(config)`. */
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

// ---------------------------------------------------------------------------
// Possession Lab (Req 7.2, 7.7, 7.8)

/** Engine analysis of a possessed record, plus the record itself for the Monitor. */
export type PossessedAnalysis =
  | (Analysis & { config: PossessionConfig; possessed: ProcessedRecord })
  | (AnalysisError & { config: PossessionConfig; possessed: ProcessedRecord | null });

/** The engine Grid_Possession for a family, looked up in `GRID_POSSESSIONS`. */
export function gridPossession(family: PossessionFamily): NamedPossession | undefined {
  return GRID_POSSESSIONS.find((fn) => fn.family === family);
}

const possessedMemo = new Map<string, PossessedAnalysis>();

function computePossessed(clean: ProcessedRecord, config: PossessionConfig): PossessedAnalysis {
  let possessed: ProcessedRecord;
  try {
    const fn = gridPossession(config.family);
    if (!fn) throw new Error(`unknown possession "${String(config.family)}"`);
    // Engine possessions are pure: they return a new record and copy the target
    // channel's samples, so `clean` (the dataStore's cached decode) is untouched.
    possessed = fn(clean, config.channel, config.startSec, config.strength, config.seed, {
      rateBpm: config.ghost.rateBpm,
      jitter: config.ghost.jitter,
    });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      recordId: clean.recordId,
      message: t("verdict.engineErrorDetail", { message: detail }),
      detail,
      config,
      possessed: null,
    };
  }
  return { ...compute(possessed), config, possessed };
}

/**
 * Possess `clean` with the engine Grid_Possession chosen in `config` (using the
 * shown seed), then run `decide`, `naiveFilter` and `detectBeats` on the result.
 * Memoized by recordId plus every config field. The clean record is never
 * mutated. On an engine throw the result is an error with no verdict.
 */
export function analysePossessed(clean: ProcessedRecord, config: PossessionConfig): PossessedAnalysis {
  const key = memoKey(clean.recordId, possessionKey(config));
  const hit = possessedMemo.get(key);
  if (hit) return hit;
  // Snapshot the config so later caller mutations cannot desync the cached entry.
  const snapshot: PossessionConfig = { ...config, ghost: { ...config.ghost } };
  const result = computePossessed(clean, snapshot);
  if (possessedMemo.size >= MAX_ENTRIES) {
    const oldest = possessedMemo.keys().next().value;
    if (oldest !== undefined) possessedMemo.delete(oldest);
  }
  possessedMemo.set(key, result);
  return result;
}

/** Test helper: drop all memoized results. */
export function clearAnalysisCache(): void {
  memo.clear();
  possessedMemo.clear();
}
