// Benchmark_CLI (Req 13.1-13.3, 13.5-13.8, 16.2, 16.3): `npm run bench`.
//
// Evaluates Banshee (decide) and the Naive_Filter on every record under 5
// conditions: clean plus the 4 Grid_Possessions with the Assumption 10
// parameters. Then runs the FN sweep (Assumption 11): every grid possession on
// every channel of every true alarm, starting at Onset - 30, - 16 and - 8 s.
//
// Writes public/results/benchmark.json. Two runs on the same data produce
// identical files except for the single top-level `generatedAt` field.
//
// Labels and splits are read here only to score verdicts. The engine never sees
// them: decide() and naiveFilter() receive { recordId, channels } only (P5).
//
// Exit code: 1 if Banshee SUPPRESSes any true alarm under any condition or in the
// FN sweep. The naive filter is expected to miss true alarms; that is reported,
// never a failure.
//
// Silent_Witness_Veto dev cost (Req 13.4): dev non-true alarms that are RETAIN
// via `silent-witness-veto` on clean data but SUPPRESS when the same input is
// re-run with decide(input, { disableSilentWitnessVeto: true }). The veto-off run
// is used only for this count; every verdict in benchmark.json uses default
// decide(), so the veto stays in force. `vetoCost.byRole` counts a record once
// under each role that has at least one Silent_Witness in it, so a record with
// silent witnesses of several roles counts under each, and the byRole values can
// sum to more than `dev`. `vetoCostRecords` lists the record ids and roles.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "../src/engine/decision";
import { computeMetrics, type Metrics } from "../src/engine/metrics";
import { naiveFilter } from "../src/engine/naive";
import {
  applyGridPossession,
  GRID_CONDITION,
  GRID_POSSESSIONS,
  gridTargetChannel,
  type GhostParams,
  type GridPossessionName,
  type NamedPossession,
} from "../src/engine/possess";
import { SPEC } from "../src/engine/thresholds";
import type { ChannelReport, EngineInput, ProcessedRecord, Role, Split, Verdict } from "../src/engine/types";
import { loadRecords } from "./lib/loadRecords";

export const DISCLAIMER =
  "Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only.";

export const DEFAULT_OUTPUT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../public/results/benchmark.json",
);

export type ConditionName = "clean" | GridPossessionName;

export const CONDITIONS: readonly ConditionName[] = ["clean", ...GRID_POSSESSIONS.map((p) => p.family)];

const SPLITS: readonly Split[] = ["dev", "test"];

/** FN sweep start times (Assumption 11), in seconds from record start. */
export const SWEEP_STARTS_SEC: readonly number[] = [
  SPEC.ONSET_SEC - 30.0,
  SPEC.ONSET_SEC - 16.0,
  SPEC.ONSET_SEC - 8.0,
];

export interface PossessionParams {
  family: GridPossessionName;
  channel: string;
  startSec: number;
  /** Seconds before Onset the possession starts (30, 16 or 8). */
  startBeforeOnsetSec: number;
  strength: number;
  seed: number;
  ghost: GhostParams | null;
}

export interface AlibiWitness {
  name: string;
  role: string;
  beatsFound: number;
  heartRateBpm: number | null;
  longestGapSec: number;
}

export interface Offender {
  recordId: string;
  split: Split;
  condition: string;
  possession: PossessionParams | null;
  ruleId: string;
  ruleText: string;
  /** Trusted witnesses with Full_Coverage: the channels that gave the alibi. */
  alibiWitnesses: AlibiWitness[];
}

export interface ConditionResult {
  banshee: { verdict: Verdict; ruleId: string; ruleText: string };
  naive: { verdict: Verdict; ruleId: string };
}

export interface RecordResult {
  recordId: string;
  label: boolean;
  split: Split;
  /** Channel the grid possessions target (ABP, else PLETH, else first ECG), or null. */
  gridTarget: string | null;
  conditions: Record<ConditionName, ConditionResult>;
}

export interface SplitConditionMetrics {
  records: number;
  trueAlarms: number;
  banshee: Metrics;
  naive: Metrics;
}

/** Design schema for the Silent_Witness_Veto dev cost (Req 13.4). */
export interface VetoCost {
  /** Dev non-true alarms kept RETAIN by the veto that would be SUPPRESS without it. */
  dev: number;
  /** Per silent-witness role; a record with several silent roles counts under each. */
  byRole: Record<Role, number>;
}

export interface VetoCostRecord {
  recordId: string;
  /** Roles with at least one Silent_Witness, in ECG, ABP, PLETH order. */
  silentRoles: Role[];
  /** Silent_Witness channel names. */
  silentChannels: string[];
}

export interface BenchmarkBody {
  disclaimer: string;
  dataset: string;
  conditions: ConditionName[];
  gridCondition: {
    startSec: number;
    startBeforeOnsetSec: number;
    strength: number;
    seed: number;
    ghost: GhostParams;
    target: string;
  };
  counts: { records: number; trueAlarms: number; bySplit: Record<Split, { records: number; trueAlarms: number }> };
  records: RecordResult[];
  metrics: Record<Split, Record<ConditionName, SplitConditionMetrics>>;
  vetoCost: VetoCost;
  /** The records counted in vetoCost.dev, in manifest order. */
  vetoCostRecords: VetoCostRecord[];
  /** Banshee true-alarm SUPPRESS verdicts in the 5 grid conditions. Must be empty. */
  gridTrueAlarmsSuppressed: Offender[];
  fnSweep: {
    startsSec: number[];
    startsBeforeOnsetSec: number[];
    strength: number;
    seed: number;
    ghost: GhostParams;
    attacks: number;
    trueAlarmsSuppressed: Offender[];
  };
}

export interface Benchmark extends BenchmarkBody {
  generatedAt: string;
}

const round = (x: number, digits = 6): number => Number(x.toFixed(digits));

const engineInput = (rec: ProcessedRecord): EngineInput => ({ recordId: rec.recordId, channels: rec.channels });

const alibiWitnesses = (reports: readonly ChannelReport[]): AlibiWitness[] =>
  reports
    .filter((r) => r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC)
    .map((r) => ({
      name: r.name,
      role: r.role,
      beatsFound: r.beatsFound,
      heartRateBpm: r.heartRateBpm === null ? null : round(r.heartRateBpm, 2),
      longestGapSec: round(r.longestGapSec, 3),
    }));

function possessionParams(fn: NamedPossession, channel: string, startSec: number): PossessionParams {
  return {
    family: fn.family,
    channel,
    startSec: round(startSec, 3),
    startBeforeOnsetSec: round(SPEC.ONSET_SEC - startSec, 3),
    strength: GRID_CONDITION.strength,
    seed: GRID_CONDITION.seed,
    ghost: fn.family === "ghostPulse" ? { ...GRID_CONDITION.ghost } : null,
  };
}

const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

/**
 * Silent_Witness_Veto dev cost (Req 13.4), clean condition only. A dev non-true
 * alarm counts when default decide() returns RETAIN via `silent-witness-veto` and
 * the veto-off evaluation returns SUPPRESS. The veto-off verdict is never stored
 * as a Banshee verdict.
 */
export function computeVetoCost(records: readonly ProcessedRecord[]): {
  vetoCost: VetoCost;
  vetoCostRecords: VetoCostRecord[];
} {
  const byRole: Record<Role, number> = { ECG: 0, ABP: 0, PLETH: 0 };
  const vetoCostRecords: VetoCostRecord[] = [];
  for (const rec of records) {
    if (rec.split !== "dev" || rec.label) continue;
    const input = engineInput(rec);
    const withVeto = decide(input);
    if (withVeto.verdict !== "RETAIN" || withVeto.explanation.rule.id !== "silent-witness-veto") continue;
    if (decide(input, { disableSilentWitnessVeto: true }).verdict !== "SUPPRESS") continue;
    const silent = withVeto.explanation.channelReports.filter((r) => r.silentWitness);
    const silentRoles = ROLES.filter((role) => silent.some((r) => r.role === role));
    for (const role of silentRoles) byRole[role]++;
    vetoCostRecords.push({ recordId: rec.recordId, silentRoles, silentChannels: silent.map((r) => r.name) });
  }
  return { vetoCost: { dev: vetoCostRecords.length, byRole }, vetoCostRecords };
}

/** Pure: run the whole benchmark on the given records (manifest order). */
export function runBenchmark(records: readonly ProcessedRecord[]): BenchmarkBody {
  const results: RecordResult[] = [];
  const gridOffenders: Offender[] = [];

  for (const rec of records) {
    const target = gridTargetChannel(rec);
    const conditions = {} as Record<ConditionName, ConditionResult>;
    for (const cond of CONDITIONS) {
      const fn = GRID_POSSESSIONS.find((p) => p.family === cond);
      const possessed = fn ? applyGridPossession(rec, fn) : rec;
      const input = engineInput(possessed);
      const b = decide(input);
      const n = naiveFilter(input);
      conditions[cond] = {
        banshee: { verdict: b.verdict, ruleId: b.explanation.rule.id, ruleText: b.explanation.rule.text },
        naive: { verdict: n.verdict, ruleId: n.rule.id },
      };
      if (rec.label && b.verdict === "SUPPRESS") {
        gridOffenders.push({
          recordId: rec.recordId,
          split: rec.split,
          condition: cond,
          possession: fn && target !== null ? possessionParams(fn, target, GRID_CONDITION.startSec) : null,
          ruleId: b.explanation.rule.id,
          ruleText: b.explanation.rule.text,
          alibiWitnesses: alibiWitnesses(b.explanation.channelReports),
        });
      }
    }
    results.push({ recordId: rec.recordId, label: rec.label, split: rec.split, gridTarget: target, conditions });
  }

  const metrics = {} as Record<Split, Record<ConditionName, SplitConditionMetrics>>;
  for (const split of SPLITS) {
    const rows = results.filter((r) => r.split === split);
    const labels = rows.map((r) => r.label);
    metrics[split] = {} as Record<ConditionName, SplitConditionMetrics>;
    for (const cond of CONDITIONS) {
      metrics[split][cond] = {
        records: rows.length,
        trueAlarms: labels.filter(Boolean).length,
        banshee: computeMetrics(labels, rows.map((r) => r.conditions[cond].banshee.verdict)),
        naive: computeMetrics(labels, rows.map((r) => r.conditions[cond].naive.verdict)),
      };
    }
  }

  // FN sweep (Assumption 11): every grid possession x every channel x every true alarm x 3 starts.
  let attacks = 0;
  const sweepOffenders: Offender[] = [];
  for (const rec of records) {
    if (!rec.label) continue;
    for (const fn of GRID_POSSESSIONS) {
      for (const ch of rec.channels) {
        for (const startSec of SWEEP_STARTS_SEC) {
          attacks++;
          const possessed = fn(
            rec,
            ch.name,
            startSec,
            GRID_CONDITION.strength,
            GRID_CONDITION.seed,
            GRID_CONDITION.ghost,
          );
          const b = decide(engineInput(possessed));
          if (b.verdict === "SUPPRESS") {
            sweepOffenders.push({
              recordId: rec.recordId,
              split: rec.split,
              condition: `sweep:${fn.family}`,
              possession: possessionParams(fn, ch.name, startSec),
              ruleId: b.explanation.rule.id,
              ruleText: b.explanation.rule.text,
              alibiWitnesses: alibiWitnesses(b.explanation.channelReports),
            });
          }
        }
      }
    }
  }

  const bySplit = {} as Record<Split, { records: number; trueAlarms: number }>;
  for (const split of SPLITS) {
    const rows = results.filter((r) => r.split === split);
    bySplit[split] = { records: rows.length, trueAlarms: rows.filter((r) => r.label).length };
  }

  const { vetoCost, vetoCostRecords } = computeVetoCost(records);

  return {
    disclaimer: DISCLAIMER,
    dataset:
      "PhysioNet/Computing in Cardiology Challenge 2015, public training set, asystole alarms only (Open Data Commons Attribution License).",
    conditions: [...CONDITIONS],
    gridCondition: {
      startSec: GRID_CONDITION.startSec,
      startBeforeOnsetSec: round(SPEC.ONSET_SEC - GRID_CONDITION.startSec, 3),
      strength: GRID_CONDITION.strength,
      seed: GRID_CONDITION.seed,
      ghost: { ...GRID_CONDITION.ghost },
      target: "ABP if present, else PLETH, else the first ECG lead",
    },
    counts: { records: results.length, trueAlarms: results.filter((r) => r.label).length, bySplit },
    records: results,
    metrics,
    vetoCost,
    vetoCostRecords,
    gridTrueAlarmsSuppressed: gridOffenders,
    fnSweep: {
      startsSec: [...SWEEP_STARTS_SEC],
      startsBeforeOnsetSec: SWEEP_STARTS_SEC.map((s) => round(SPEC.ONSET_SEC - s, 3)),
      strength: GRID_CONDITION.strength,
      seed: GRID_CONDITION.seed,
      ghost: { ...GRID_CONDITION.ghost },
      attacks,
      trueAlarmsSuppressed: sweepOffenders,
    },
  };
}

/** Serialize with `generatedAt` as the only run-dependent field. */
export function serializeBenchmark(body: BenchmarkBody, generatedAt: string): string {
  const out: Benchmark = { generatedAt, ...body };
  return JSON.stringify(out, null, 2) + "\n";
}

const pct = (x: number | null): string => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
const score = (x: number | null): string => (x === null ? "n/a" : x.toFixed(3));

function offenderLine(o: Offender): string {
  const p = o.possession;
  const params = p
    ? `${p.family} on ${p.channel}, start Onset-${p.startBeforeOnsetSec} s, strength ${p.strength}, seed ${p.seed}` +
      (p.ghost ? `, ghost rate ${p.ghost.rateBpm} bpm jitter ${p.ghost.jitter}` : "")
    : "no possession";
  const wit =
    o.alibiWitnesses.length === 0
      ? "none listed"
      : o.alibiWitnesses
          .map((w) => `${w.name} (${w.role}) ${w.beatsFound} beats, HR ${w.heartRateBpm ?? "n/a"}, gap ${w.longestGapSec} s`)
          .join("; ");
  return `  - ${o.recordId} (${o.split}) condition ${o.condition}: ${params}; rule ${o.ruleId}; alibi from ${wit}`;
}

/** Human-readable summary. Never uses the words "safe", "proven" or "false alarm". */
export function formatSummary(body: BenchmarkBody): string {
  const lines: string[] = [];
  lines.push("Banshee benchmark");
  lines.push(DISCLAIMER);
  lines.push("");
  lines.push(
    `Records: ${body.counts.records} (${body.counts.trueAlarms} true alarms). ` +
      `Grid possessions target the primary pulse channel from Onset-${body.gridCondition.startBeforeOnsetSec} s, ` +
      `strength ${body.gridCondition.strength}, seed ${body.gridCondition.seed}.`,
  );
  lines.push("Non-true alarms suppressed = TN / (TN + FP). Score = PhysioNet score (TP + TN) / (TP + TN + FP + 5 FN).");

  for (const split of SPLITS) {
    const c = body.counts.bySplit[split];
    lines.push("");
    lines.push(`== ${split.toUpperCase()} (${c.records} records, ${c.trueAlarms} true alarms) ==`);
    for (const cond of body.conditions) {
      const m = body.metrics[split][cond];
      const nNonTrue = m.records - m.trueAlarms;
      for (const [who, mm] of [
        ["Banshee", m.banshee],
        ["Naive  ", m.naive],
      ] as const) {
        lines.push(
          `  ${cond.padEnd(10)} ${who}: ${mm.fn} of ${m.trueAlarms} true alarms missed; ` +
            `non-true alarms suppressed ${mm.tn} of ${nNonTrue} (${pct(mm.falseAlarmsCaught)}); score ${score(mm.physionetScore)}`,
        );
      }
    }
  }

  const sweep = body.fnSweep;
  const vc = body.vetoCost;
  const vcIds = body.vetoCostRecords.map((r) => r.recordId).join(", ");
  lines.push("");
  lines.push(
    `Silent-witness veto keeps ${vc.dev} dev non-true alarms retained that would otherwise be suppressed ` +
      `(by silent witness role: ECG ${vc.byRole.ECG}, ABP ${vc.byRole.ABP}, PLETH ${vc.byRole.PLETH}; ` +
      `a record with several silent roles counts under each)${vc.dev > 0 ? `: ${vcIds}` : ""}. The veto stays on.`,
  );

  const sweepTrue = new Set(body.records.filter((r) => r.label).map((r) => r.recordId)).size;
  lines.push("");
  lines.push(
    `FN sweep: ${sweep.attacks} attacks (4 grid possessions x every channel x ${sweepTrue} true alarms x starts ` +
      `Onset-${sweep.startsBeforeOnsetSec.join("/")} s): ${sweep.trueAlarmsSuppressed.length} true alarms suppressed by Banshee.`,
  );

  const offenders = [...body.gridTrueAlarmsSuppressed, ...sweep.trueAlarmsSuppressed];
  lines.push("");
  if (offenders.length > 0) {
    lines.push(`TRUE ALARMS SUPPRESSED BY BANSHEE (${offenders.length}):`);
    for (const o of offenders) lines.push(offenderLine(o));
  } else {
    lines.push(
      `Banshee: 0 of ${body.counts.trueAlarms} true alarms missed in all ${body.conditions.length} conditions; ` +
        `no counterexample found in ${sweep.attacks} FN-sweep attacks. Results apply to this dataset only.`,
    );
  }
  lines.push(DISCLAIMER);
  return lines.join("\n") + "\n";
}

const FORBIDDEN = [/\bsafe\b/i, /\bproven\b/i, /false alarm/i];

/** Exit code: 1 if Banshee suppressed any true alarm, else 0. */
export const exitCodeFor = (body: BenchmarkBody): number =>
  body.gridTrueAlarmsSuppressed.length + body.fnSweep.trueAlarmsSuppressed.length > 0 ? 1 : 0;

function main(): number {
  const body = runBenchmark(loadRecords("all"));
  mkdirSync(dirname(DEFAULT_OUTPUT), { recursive: true });
  writeFileSync(DEFAULT_OUTPUT, serializeBenchmark(body, new Date().toISOString()));

  const summary = formatSummary(body);
  process.stdout.write(summary);
  process.stdout.write(`Wrote ${DEFAULT_OUTPUT}\n`);

  const bad = FORBIDDEN.filter((re) => re.test(summary));
  if (bad.length > 0) {
    process.stderr.write(`Summary contains forbidden wording: ${bad.map(String).join(", ")}\n`);
    return 1;
  }
  return exitCodeFor(body);
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main();
}
