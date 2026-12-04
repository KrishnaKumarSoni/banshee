// Benchmark results for the Verification_Grid (Req 8.1, 8.7).
//
// Fetches results/benchmark.json (written by `npm run bench`) by relative path and
// validates it with a hand-written parser. The shape follows the engine's
// Benchmark_CLI output (scripts/bench.ts `Benchmark`, alibi-engine Req 13). Only
// the fields the grid shows are validated and kept; extra fields are ignored.
// Any mismatch, fetch error, non-OK status or invalid JSON yields the "missing"
// state, so the grid shows "No benchmark results yet" and the app stays usable.
//
// No numbers are computed here: metrics are copied exactly as stored.

import { GRID_POSSESSIONS, type GridPossessionName, type Split, type Verdict } from "../engine/index";
import { resultsUrl } from "./paths";

export type ConditionName = "clean" | GridPossessionName;

/** The 5 grid conditions, in engine order: clean plus each Grid_Possession. */
export const CONDITIONS: readonly ConditionName[] = ["clean", ...GRID_POSSESSIONS.map((p) => p.family)];

export const SPLITS: readonly Split[] = ["dev", "test"];

export interface BenchmarkMetrics {
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  /** TN / (TN + FP) as stored; null when there are no false alarms. */
  falseAlarmsCaught: number | null;
  trueAlarmsMissed: number;
  /** As stored; null when the denominator is 0. */
  physionetScore: number | null;
}

export interface BenchmarkConditionResult {
  banshee: { verdict: Verdict; ruleId: string; ruleText: string };
  naive: { verdict: Verdict; ruleId: string };
}

export interface BenchmarkRecord {
  recordId: string;
  label: boolean;
  split: Split;
  conditions: Record<ConditionName, BenchmarkConditionResult>;
}

export interface BenchmarkPossession {
  family: string;
  channel: string;
  startSec: number;
  startBeforeOnsetSec: number;
  strength: number;
  seed: number;
  ghost: { rateBpm: number; jitter: number } | null;
}

/** A true alarm that Banshee SUPPRESSed (grid condition or FN sweep). */
export interface BenchmarkOffender {
  recordId: string;
  split: Split;
  condition: string;
  possession: BenchmarkPossession | null;
  ruleId: string;
  ruleText: string;
}

/** Parameters of the 4 grid possessions, as stored (display only). */
export interface BenchmarkGridCondition {
  startSec: number;
  startBeforeOnsetSec: number;
  strength: number;
  seed: number;
  ghost: { rateBpm: number; jitter: number } | null;
  /** Which channel is possessed, in the engine's words; null when not stored. */
  target: string | null;
}

export interface Benchmark {
  generatedAt: string;
  /**
   * Present only when benchmark.json stores a well-formed `gridCondition`.
   * Display-only, so a missing or malformed value is dropped instead of
   * failing the whole file.
   */
  gridCondition?: BenchmarkGridCondition;
  conditions: ConditionName[];
  records: BenchmarkRecord[];
  metrics: Record<Split, Record<ConditionName, { banshee: BenchmarkMetrics; naive: BenchmarkMetrics }>>;
  vetoCost: { dev: number };
  gridTrueAlarmsSuppressed: BenchmarkOffender[];
  fnSweep: { attacks: number; trueAlarmsSuppressed: BenchmarkOffender[] };
}

export type ParseResult = { ok: true; benchmark: Benchmark } | { ok: false; reason: string };

export type BenchmarkState = { status: "loaded"; benchmark: Benchmark } | { status: "missing"; reason: string };

// ---- validation helpers (throw internally; parseBenchmark catches) ----

class ShapeError extends Error {}

const fail = (path: string, what: string): never => {
  throw new ShapeError(`${path} ${what}`);
};

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const obj = (v: unknown, path: string): Obj => (isObject(v) ? v : fail(path, "is not an object"));

const arr = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : fail(path, "is not an array"));

const str = (v: unknown, path: string): string => (typeof v === "string" ? v : fail(path, "is not a string"));

const nonEmptyStr = (v: unknown, path: string): string =>
  str(v, path).length > 0 ? (v as string) : fail(path, "is empty");

const num = (v: unknown, path: string): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fail(path, "is not a finite number");

const numOrNull = (v: unknown, path: string): number | null => (v === null ? null : num(v, path));

const count = (v: unknown, path: string): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fail(path, "is not a non-negative integer");

const bool = (v: unknown, path: string): boolean => (typeof v === "boolean" ? v : fail(path, "is not a boolean"));

const verdict = (v: unknown, path: string): Verdict =>
  v === "RETAIN" || v === "SUPPRESS" ? v : fail(path, 'is not "RETAIN" or "SUPPRESS"');

const split = (v: unknown, path: string): Split =>
  v === "dev" || v === "test" ? v : fail(path, 'is not "dev" or "test"');

/** Record ids become URLs when a cell opens the Ward_View, so only allow safe characters. */
const RECORD_ID = /^[A-Za-z0-9_-]+$/;

const recordId = (v: unknown, path: string): string =>
  RECORD_ID.test(str(v, path)) ? (v as string) : fail(path, "has unsafe characters");

function metrics(v: unknown, path: string): BenchmarkMetrics {
  const m = obj(v, path);
  return {
    tp: count(m.tp, `${path}.tp`),
    fn: count(m.fn, `${path}.fn`),
    tn: count(m.tn, `${path}.tn`),
    fp: count(m.fp, `${path}.fp`),
    falseAlarmsCaught: numOrNull(m.falseAlarmsCaught, `${path}.falseAlarmsCaught`),
    trueAlarmsMissed: count(m.trueAlarmsMissed, `${path}.trueAlarmsMissed`),
    physionetScore: numOrNull(m.physionetScore, `${path}.physionetScore`),
  };
}

function conditionResult(v: unknown, path: string): BenchmarkConditionResult {
  const c = obj(v, path);
  const b = obj(c.banshee, `${path}.banshee`);
  const n = obj(c.naive, `${path}.naive`);
  return {
    banshee: {
      verdict: verdict(b.verdict, `${path}.banshee.verdict`),
      ruleId: nonEmptyStr(b.ruleId, `${path}.banshee.ruleId`),
      ruleText: nonEmptyStr(b.ruleText, `${path}.banshee.ruleText`),
    },
    naive: {
      verdict: verdict(n.verdict, `${path}.naive.verdict`),
      ruleId: nonEmptyStr(n.ruleId, `${path}.naive.ruleId`),
    },
  };
}

function possession(v: unknown, path: string): BenchmarkPossession | null {
  if (v === null) return null;
  const p = obj(v, path);
  let ghost: BenchmarkPossession["ghost"] = null;
  if (p.ghost !== null) {
    const g = obj(p.ghost, `${path}.ghost`);
    ghost = { rateBpm: num(g.rateBpm, `${path}.ghost.rateBpm`), jitter: num(g.jitter, `${path}.ghost.jitter`) };
  }
  return {
    family: nonEmptyStr(p.family, `${path}.family`),
    channel: nonEmptyStr(p.channel, `${path}.channel`),
    startSec: num(p.startSec, `${path}.startSec`),
    startBeforeOnsetSec: num(p.startBeforeOnsetSec, `${path}.startBeforeOnsetSec`),
    strength: num(p.strength, `${path}.strength`),
    seed: num(p.seed, `${path}.seed`),
    ghost,
  };
}

function offenders(v: unknown, path: string): BenchmarkOffender[] {
  return arr(v, path).map((raw, i) => {
    const at = `${path}[${i}]`;
    const o = obj(raw, at);
    return {
      recordId: recordId(o.recordId, `${at}.recordId`),
      split: split(o.split, `${at}.split`),
      condition: nonEmptyStr(o.condition, `${at}.condition`),
      possession: possession(o.possession, `${at}.possession`),
      ruleId: nonEmptyStr(o.ruleId, `${at}.ruleId`),
      ruleText: str(o.ruleText, `${at}.ruleText`),
    };
  });
}

/** Display-only grid possession parameters; undefined when absent or malformed. */
function optionalGridCondition(v: unknown): BenchmarkGridCondition | undefined {
  if (v === undefined || v === null) return undefined;
  try {
    const g = obj(v, "gridCondition");
    let ghost: BenchmarkGridCondition["ghost"] = null;
    if (g.ghost !== undefined && g.ghost !== null) {
      const gh = obj(g.ghost, "gridCondition.ghost");
      ghost = { rateBpm: num(gh.rateBpm, "gridCondition.ghost.rateBpm"), jitter: num(gh.jitter, "gridCondition.ghost.jitter") };
    }
    return {
      startSec: num(g.startSec, "gridCondition.startSec"),
      startBeforeOnsetSec: num(g.startBeforeOnsetSec, "gridCondition.startBeforeOnsetSec"),
      strength: num(g.strength, "gridCondition.strength"),
      seed: num(g.seed, "gridCondition.seed"),
      ghost,
      target: typeof g.target === "string" && g.target.length > 0 ? g.target : null,
    };
  } catch {
    return undefined;
  }
}

/** Map each grid condition name to the value `read` returns for root[name]. */
function perCondition<T>(root: Obj, path: string, read: (v: unknown, path: string) => T): Record<ConditionName, T> {
  const out = {} as Record<ConditionName, T>;
  for (const c of CONDITIONS) out[c] = read(root[c], `${path}.${c}`);
  return out;
}

function parseOrThrow(json: unknown): Benchmark {
  const root = obj(json, "root");

  const generatedAt = nonEmptyStr(root.generatedAt, "generatedAt");

  const conditionsRaw = arr(root.conditions, "conditions");
  const conditions = conditionsRaw.map((c, i) =>
    CONDITIONS.includes(c as ConditionName) ? (c as ConditionName) : fail(`conditions[${i}]`, "is not a grid condition"),
  );
  if (conditions.length !== CONDITIONS.length || new Set(conditions).size !== CONDITIONS.length) {
    fail("conditions", `must list each of ${CONDITIONS.join(", ")} exactly once`);
  }

  const seen = new Set<string>();
  const records = arr(root.records, "records").map((raw, i): BenchmarkRecord => {
    const at = `records[${i}]`;
    const r = obj(raw, at);
    const id = recordId(r.recordId, `${at}.recordId`);
    if (seen.has(id)) fail(`${at}.recordId`, `"${id}" is duplicated`);
    seen.add(id);
    return {
      recordId: id,
      label: bool(r.label, `${at}.label`),
      split: split(r.split, `${at}.split`),
      conditions: perCondition(obj(r.conditions, `${at}.conditions`), `${at}.conditions`, conditionResult),
    };
  });
  if (records.length === 0) fail("records", "is empty");

  const m = obj(root.metrics, "metrics");
  const metricsOut = {} as Benchmark["metrics"];
  for (const s of SPLITS) {
    metricsOut[s] = perCondition(obj(m[s], `metrics.${s}`), `metrics.${s}`, (v, path) => {
      const sc = obj(v, path);
      return { banshee: metrics(sc.banshee, `${path}.banshee`), naive: metrics(sc.naive, `${path}.naive`) };
    });
  }

  const veto = obj(root.vetoCost, "vetoCost");
  const sweep = obj(root.fnSweep, "fnSweep");
  const grid = optionalGridCondition(root.gridCondition);

  return {
    generatedAt,
    ...(grid ? { gridCondition: grid } : {}),
    conditions,
    records,
    metrics: metricsOut,
    vetoCost: { dev: count(veto.dev, "vetoCost.dev") },
    gridTrueAlarmsSuppressed: offenders(root.gridTrueAlarmsSuppressed, "gridTrueAlarmsSuppressed"),
    fnSweep: {
      attacks: count(sweep.attacks, "fnSweep.attacks"),
      trueAlarmsSuppressed: offenders(sweep.trueAlarmsSuppressed, "fnSweep.trueAlarmsSuppressed"),
    },
  };
}

/** Validate a parsed benchmark.json value. Never throws; any mismatch is a failure. */
export function parseBenchmark(json: unknown): ParseResult {
  try {
    return { ok: true, benchmark: parseOrThrow(json) };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export type FetchFn = (url: string) => Promise<Response>;

/** URL of benchmark.json, relative to the Vite base (never starts with "/"). */
export const benchmarkUrl = (base?: string): string => resultsUrl("benchmark.json", base);

/**
 * Fetch and validate results/benchmark.json. Never rejects: fetch errors, non-OK
 * status, invalid JSON and shape mismatches all return the "missing" state.
 */
export async function loadBenchmark(
  fetchFn: FetchFn = (url) => fetch(url),
  base?: string,
): Promise<BenchmarkState> {
  const url = benchmarkUrl(base);
  try {
    const res = await fetchFn(url);
    if (!res.ok) return { status: "missing", reason: `HTTP ${res.status} for ${url}` };
    const parsed = parseBenchmark(await res.json());
    return parsed.ok ? { status: "loaded", benchmark: parsed.benchmark } : { status: "missing", reason: parsed.reason };
  } catch (e) {
    return { status: "missing", reason: e instanceof Error ? e.message : String(e) };
  }
}
