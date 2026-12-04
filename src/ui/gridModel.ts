// Verification_Grid view model (Req 8.2, 8.3, 8.5, 8.8, 13.7).
//
// Pure: benchmark.json (parsed) + manifest -> what the grid shows. No React.
// Every number is copied from a stored field of the parsed Benchmark. The one
// permitted addition is the "X of N" denominator, N = stored tp + fn (design,
// "Benchmark view model"). No metric is recomputed and `computeMetrics` is
// never called (design A5).
//
// Cell state is a lookup on (Label, stored Banshee verdict), not a formula.
// Label comes from the benchmark record (it matches the manifest).

import type { Split, Verdict } from "../engine/index";
import {
  CONDITIONS,
  SPLITS,
  type Benchmark,
  type BenchmarkMetrics,
  type BenchmarkOffender,
  type BenchmarkPossession,
  type BenchmarkRecord,
  type BenchmarkState,
  type ConditionName,
} from "../data/benchmark";
import type { Manifest } from "../data/manifest";
import { t, type StringKey } from "../strings";

export type Filter = "banshee" | "naive";

export const FILTERS: readonly Filter[] = ["banshee", "naive"];

// ---- metrics table ----

/** One filter's stored metrics for one split and condition, plus display text. */
export interface GridMetrics {
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  /** Stored TN / (TN + FP); null when stored as null. */
  falseAlarmsCaught: number | null;
  /** Stored trueAlarmsMissed: the X of "X of N". */
  trueAlarmsMissed: number;
  /** N of "X of N": stored tp + fn. */
  trueAlarms: number;
  /** Stored PhysioNet score; null when stored as null. */
  physionetScore: number | null;
  /** "X of N true alarms missed". */
  missedText: string;
}

export interface GridRow {
  condition: ConditionName;
  conditionText: string;
  metrics: Record<Split, Record<Filter, GridMetrics>>;
}

// ---- record strips ----

/** The four (Label, Banshee verdict) combinations. */
export type CellOutcome = "trueRetained" | "trueSuppressed" | "falseSuppressed" | "falseRetained";

/** Legend state shown on the strip (design: correct / retained false alarm / MISSED TRUE ALARM). */
export type CellState = "correct" | "retainedFalseAlarm" | "missedTrueAlarm";

export interface CellTooltip {
  record: string;
  split: string;
  expertLabel: string;
  banshee: string;
  naive: string;
  rule: string;
  ruleId: string;
}

export interface GridCell {
  recordId: string;
  split: Split;
  label: boolean;
  condition: ConditionName;
  outcome: CellOutcome;
  state: CellState;
  stateKey: StringKey;
  /** Cell state as text (Req 13.7): never conveyed by colour alone. */
  stateText: string;
  banshee: { verdict: Verdict; ruleId: string; ruleText: string };
  naive: { verdict: Verdict; ruleId: string };
  tooltip: CellTooltip;
}

export interface GridStrip {
  condition: ConditionName;
  conditionText: string;
  cells: GridCell[];
}

// ---- missed-true-alarm banner ----

export interface MissedEntry {
  /** "grid": a grid cell (or stored grid offender); "fnSweep": a stored FN sweep suppression. */
  source: "grid" | "fnSweep";
  recordId: string;
  split: Split;
  condition: string;
  conditionText: string;
  possession: BenchmarkPossession | null;
  ruleId: string;
  ruleText: string;
  /** "{id} under {condition}". */
  text: string;
}

// ---- whole grid ----

export interface GridModel {
  status: "loaded";
  generatedAt: string;
  generatedAtText: string;
  recordCount: number;
  rows: GridRow[];
  strips: GridStrip[];
  vetoDevCost: number;
  vetoDevCostText: string;
  fnSweep: { attacks: number; missed: number; text: string };
  /** Every true alarm Banshee SUPPRESSed: grid cells first, then FN sweep. Empty means no banner. */
  missed: MissedEntry[];
}

export interface GridMissing {
  status: "missing";
  message: string;
  reason: string;
}

export type GridView = GridModel | GridMissing;

// ---- lookups ----

const CONDITION_KEYS: Record<ConditionName, StringKey> = {
  clean: "condition.clean",
  disconnect: "possession.disconnect",
  noise: "possession.noise",
  freeze: "possession.freeze",
  ghostPulse: "possession.ghostPulse",
};

/** Grid conditions plus the Horde-only attack family that can appear in FN sweep offenders. */
const FAMILY_KEYS: Readonly<Record<string, StringKey>> = {
  ...CONDITION_KEYS,
  pulseShapedNoise: "possession.pulseShapedNoise",
};

/** Display name of a grid condition or attack family; unknown names are shown as stored. */
export function conditionText(condition: string): string {
  const key = Object.prototype.hasOwnProperty.call(FAMILY_KEYS, condition) ? FAMILY_KEYS[condition] : undefined;
  return key === undefined ? condition : t(key);
}

const OUTCOMES: Record<"true" | "false", Record<Verdict, CellOutcome>> = {
  true: { RETAIN: "trueRetained", SUPPRESS: "trueSuppressed" },
  false: { RETAIN: "falseRetained", SUPPRESS: "falseSuppressed" },
};

const STATES: Record<CellOutcome, CellState> = {
  trueRetained: "correct",
  trueSuppressed: "missedTrueAlarm",
  falseSuppressed: "correct",
  falseRetained: "retainedFalseAlarm",
};

const STATE_KEYS: Record<CellState, StringKey> = {
  correct: "legend.correct",
  retainedFalseAlarm: "legend.retainedFalseAlarm",
  missedTrueAlarm: "legend.missedTrueAlarm",
};

/** Lookup on (Label, stored Banshee verdict). */
export function cellOutcome(label: boolean, bansheeVerdict: Verdict): CellOutcome {
  return OUTCOMES[label ? "true" : "false"][bansheeVerdict];
}

export function cellState(label: boolean, bansheeVerdict: Verdict): CellState {
  return STATES[cellOutcome(label, bansheeVerdict)];
}

const verdictText = (v: Verdict): string => t(v === "RETAIN" ? "verdict.retain" : "verdict.suppress");

const splitText = (s: Split): string => t(s === "dev" ? "split.dev" : "split.test");

// ---- builders ----

function gridMetrics(m: BenchmarkMetrics): GridMetrics {
  const trueAlarms = m.tp + m.fn;
  return {
    tp: m.tp,
    fn: m.fn,
    tn: m.tn,
    fp: m.fp,
    falseAlarmsCaught: m.falseAlarmsCaught,
    trueAlarmsMissed: m.trueAlarmsMissed,
    trueAlarms,
    physionetScore: m.physionetScore,
    missedText: t("metric.missedTemplate", { x: m.trueAlarmsMissed, n: trueAlarms }),
  };
}

function buildRow(b: Benchmark, condition: ConditionName): GridRow {
  const metrics = {} as GridRow["metrics"];
  for (const s of SPLITS) {
    const stored = b.metrics[s][condition];
    metrics[s] = { banshee: gridMetrics(stored.banshee), naive: gridMetrics(stored.naive) };
  }
  return { condition, conditionText: conditionText(condition), metrics };
}

function buildCell(r: BenchmarkRecord, condition: ConditionName): GridCell {
  const { banshee, naive } = r.conditions[condition];
  const outcome = cellOutcome(r.label, banshee.verdict);
  const state = STATES[outcome];
  const stateKey = STATE_KEYS[state];
  return {
    recordId: r.recordId,
    split: r.split,
    label: r.label,
    condition,
    outcome,
    state,
    stateKey,
    stateText: t(stateKey),
    banshee: { verdict: banshee.verdict, ruleId: banshee.ruleId, ruleText: banshee.ruleText },
    naive: { verdict: naive.verdict, ruleId: naive.ruleId },
    tooltip: {
      record: t("tooltip.record", { id: r.recordId }),
      split: t("tooltip.split", { split: splitText(r.split) }),
      expertLabel: t(r.label ? "label.expertTrue" : "label.expertFalse"),
      banshee: t("tooltip.banshee", { verdict: verdictText(banshee.verdict) }),
      naive: t("tooltip.naive", { verdict: verdictText(naive.verdict) }),
      rule: t("tooltip.rule", { rule: banshee.ruleText }),
      ruleId: t("report.ruleId", { id: banshee.ruleId }),
    },
  };
}

/** Benchmark records in manifest order, then any records the manifest does not list. */
function orderRecords(b: Benchmark, manifest: Manifest): BenchmarkRecord[] {
  const byId = new Map(b.records.map((r) => [r.recordId, r]));
  const out: BenchmarkRecord[] = [];
  for (const m of manifest.records) {
    const r = byId.get(m.recordId);
    if (r) {
      out.push(r);
      byId.delete(m.recordId);
    }
  }
  for (const r of b.records) if (byId.has(r.recordId)) out.push(r);
  return out;
}

const missedEntry = (
  source: MissedEntry["source"],
  e: Omit<MissedEntry, "source" | "conditionText" | "text">,
): MissedEntry => {
  const ct = conditionText(e.condition);
  return { source, ...e, conditionText: ct, text: t("grid.missedBannerItem", { id: e.recordId, condition: ct }) };
};

/**
 * Every true alarm SUPPRESSed: each MISSED TRUE ALARM cell, any stored grid
 * offender not already covered by a cell (shown rather than hidden), then
 * every stored FN sweep suppression.
 */
function buildMissed(b: Benchmark, strips: GridStrip[]): MissedEntry[] {
  const out: MissedEntry[] = [];
  const seen = new Set<string>();
  for (const strip of strips) {
    for (const c of strip.cells) {
      if (c.state !== "missedTrueAlarm") continue;
      seen.add(`${c.recordId}|${c.condition}`);
      out.push(
        missedEntry("grid", {
          recordId: c.recordId,
          split: c.split,
          condition: c.condition,
          possession: null,
          ruleId: c.banshee.ruleId,
          ruleText: c.banshee.ruleText,
        }),
      );
    }
  }
  const fromOffender = (source: MissedEntry["source"], o: BenchmarkOffender): MissedEntry =>
    missedEntry(source, {
      recordId: o.recordId,
      split: o.split,
      condition: o.condition,
      possession: o.possession,
      ruleId: o.ruleId,
      ruleText: o.ruleText,
    });
  for (const o of b.gridTrueAlarmsSuppressed) {
    const key = `${o.recordId}|${o.condition}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(fromOffender("grid", o));
  }
  for (const o of b.fnSweep.trueAlarmsSuppressed) out.push(fromOffender("fnSweep", o));
  return out;
}

/** Grid view model from a parsed benchmark. Copies stored numbers; no metric arithmetic. */
export function buildGrid(b: Benchmark, manifest: Manifest): GridModel {
  const records = orderRecords(b, manifest);
  const strips: GridStrip[] = CONDITIONS.map((condition) => ({
    condition,
    conditionText: conditionText(condition),
    cells: records.map((r) => buildCell(r, condition)),
  }));
  const sweepMissed = b.fnSweep.trueAlarmsSuppressed.length;
  return {
    status: "loaded",
    generatedAt: b.generatedAt,
    generatedAtText: t("grid.generatedAt", { when: b.generatedAt }),
    recordCount: records.length,
    rows: CONDITIONS.map((c) => buildRow(b, c)),
    strips,
    vetoDevCost: b.vetoCost.dev,
    vetoDevCostText: t("metric.vetoDevCost", { count: b.vetoCost.dev }),
    fnSweep: {
      attacks: b.fnSweep.attacks,
      missed: sweepMissed,
      text: t("metric.fnSweep", { attacks: b.fnSweep.attacks, missed: sweepMissed }),
    },
    missed: buildMissed(b, strips),
  };
}

/** Grid view for a load result: the "No benchmark results yet" state when missing (Req 8.7). */
export function gridView(state: BenchmarkState, manifest: Manifest): GridView {
  if (state.status === "missing") return { status: "missing", message: t("grid.missing"), reason: state.reason };
  return buildGrid(state.benchmark, manifest);
}
