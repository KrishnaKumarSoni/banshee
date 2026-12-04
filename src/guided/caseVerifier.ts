// Case_Verifier (guided-experience Req 2, 14.2, 14.4, 21.2).
// Confirms at runtime, with the engine, that a record is fit to be the
// Default_Case or the Real_Arrest_Case. Pure apart from the injected `load`,
// `analyse` and `warn`: no stored verdicts, no DOM.
//
// The manifest label is read only to apply the Default_Check / Arrest_Check.
// It is never turned into text here and never reaches the engine: `analyse`
// is the answer-blind adapter (recordId + channels only).

import type { ProcessedRecord } from "../engine/index";
import type { Analysis, AnalysisResult } from "../data/analysis";
import type { Manifest } from "../data/manifest";
import { selectAlibi } from "./alibiChannel";

/** The one configuration constant naming the preferred Default_Case (Req 2.1). */
export const PREFERRED_DEFAULT_ID = "a279l";

export type LoadRecord = (id: string) => Promise<ProcessedRecord>;
export type AnalyseRecord = (rec: ProcessedRecord) => AnalysisResult;

export type VerifiedCase =
  | { ok: true; record: ProcessedRecord; analysis: Analysis }
  | { ok: false };

export interface VerifyOptions {
  /** Fallback warning sink (Req 2.9). Defaults to `console.warn`. */
  warn?: (message: string) => void;
}

type Verdict = Analysis["verdict"];

/** Default_Check: manifest label false (not asystole) AND clean engine verdict SUPPRESS. */
export function defaultCheck(label: boolean, verdict: Verdict): boolean {
  return label === false && verdict === "SUPPRESS";
}

/** Arrest_Check: manifest label true (asystole) AND clean engine verdict RETAIN. */
export function arrestCheck(label: boolean, verdict: Verdict): boolean {
  return label === true && verdict === "RETAIN";
}

/** Default fallback preference (Req 2.3): an ECG lead failed check 1 and the alibi is PLETH or ABP. */
function defaultPreferred(a: Analysis): boolean {
  const reports = a.explanation.channelReports;
  const ecgLeadOff = reports.some((r) => r.role === "ECG" && r.failedCheck === 1);
  const alibi = selectAlibi(a.explanation);
  return ecgLeadOff && alibi !== null && (alibi.role === "PLETH" || alibi.role === "ABP");
}

/** Arrest preference (Req 14.2): the decisive rule is the silent-witness veto or no evidence. */
function arrestPreferred(a: Analysis): boolean {
  const id = a.explanation.rule.id;
  return id === "silent-witness-veto" || id === "no-evidence";
}

type Attempt = { ok: true; record: ProcessedRecord; analysis: Analysis } | { ok: false; reason: string };

async function attempt(id: string, load: LoadRecord, analyse: AnalyseRecord): Promise<Attempt> {
  let record: ProcessedRecord;
  try {
    record = await load(id);
  } catch (e) {
    return { ok: false, reason: `failed to load (${e instanceof Error ? e.message : String(e)})` };
  }
  const analysis = analyse(record);
  if (!analysis.ok) return { ok: false, reason: `engine error (${analysis.detail})` };
  return { ok: true, record, analysis };
}

/**
 * Scan `candidates` in manifest order, loading one record at a time.
 * Returns the first that passes `check` and `preferred`; otherwise the first
 * that passes `check`; otherwise `{ ok: false }`. Records that fail to load or
 * make the engine throw are skipped.
 */
async function scan(
  candidates: readonly { recordId: string; label: boolean }[],
  check: (label: boolean, verdict: Verdict) => boolean,
  preferred: (a: Analysis) => boolean,
  load: LoadRecord,
  analyse: AnalyseRecord,
): Promise<VerifiedCase> {
  let firstPass: VerifiedCase = { ok: false };
  for (const entry of candidates) {
    const res = await attempt(entry.recordId, load, analyse);
    if (!res.ok || !check(entry.label, res.analysis.verdict)) continue;
    const found: VerifiedCase = { ok: true, record: res.record, analysis: res.analysis };
    if (preferred(res.analysis)) return found;
    if (!firstPass.ok) firstPass = found;
  }
  return firstPass;
}

/**
 * Select the Default_Case (Req 2.2-2.6, 2.9). Tries PREFERRED_DEFAULT_ID first;
 * on any failure warns once and falls back in manifest order. Deterministic for
 * the same manifest, records and engine.
 */
export async function verifyDefault(
  manifest: Manifest,
  load: LoadRecord,
  analyse: AnalyseRecord,
  opts: VerifyOptions = {},
): Promise<VerifiedCase> {
  const warn = opts.warn ?? ((m: string) => console.warn(m));
  const entry = manifest.records.find((r) => r.recordId === PREFERRED_DEFAULT_ID);
  let reason: string;
  if (!entry) {
    reason = "not in the manifest";
  } else {
    const res = await attempt(PREFERRED_DEFAULT_ID, load, analyse);
    if (res.ok && defaultCheck(entry.label, res.analysis.verdict)) {
      return { ok: true, record: res.record, analysis: res.analysis };
    }
    reason = res.ok ? "failed the default check" : res.reason;
  }
  warn(`Banshee guided story: preferred default case ${PREFERRED_DEFAULT_ID} not used: ${reason}. Falling back.`);
  // Records with label true can never pass the Default_Check, so they are not loaded.
  const candidates = manifest.records.filter((r) => r.recordId !== PREFERRED_DEFAULT_ID && r.label === false);
  return scan(candidates, defaultCheck, defaultPreferred, load, analyse);
}

/** Select the Real_Arrest_Case (Req 14.2, 14.4). `{ ok: false }` means hide the control. */
export async function verifyArrest(
  manifest: Manifest,
  load: LoadRecord,
  analyse: AnalyseRecord,
): Promise<VerifiedCase> {
  const candidates = manifest.records.filter((r) => r.label === true);
  return scan(candidates, arrestCheck, arrestPreferred, load, analyse);
}
