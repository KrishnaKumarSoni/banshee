// Dev-only tuning report (Req 16.1): `npx tsx scripts/tune.ts [--set NAME=value ...] [--sweep NAME=v1,v2,...]`
//
// Loads ONLY dev records (loadDevRecords filters the manifest before any file is
// read) and asserts every loaded record has split "dev"; anything else is a hard
// error. Test numbers come from the bench only and are never used for tuning.
//
// Prints, on clean dev data: Banshee metrics, per-rule counts, the dev false
// alarms RETAINed by the silent-witness veto (by silent witness role and
// channel, with beats, longest gap, and whether a trusted covering alibi
// existed), a per-role trust-check failure histogram, and the dev FN count.
//
// Threshold overrides are script-local. The engine API and thresholds.ts are
// unchanged. For an override set, this script copies src/engine/*.ts into a
// temporary directory, rewrites only the copy's THRESHOLDS export to apply the
// overrides, and imports decide() from the copy. With no overrides it uses the
// real engine directly. Banshee's real verdicts are never affected.
//
// Exit code: 1 if any dev true alarm is SUPPRESSed under any evaluated setting.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decide as realDecide, type Decision } from "../src/engine/decision";
import { computeMetrics, type Metrics } from "../src/engine/metrics";
import { THRESHOLDS, type ThresholdName } from "../src/engine/thresholds";
import { checkTrust as realCheckTrust } from "../src/engine/trust";
import type { ChannelReport, EngineInput, ProcessedRecord, Role } from "../src/engine/types";
import { loadDevRecords } from "./lib/loadRecords";

export const DISCLAIMER =
  "Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only.";

const ENGINE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src/engine");
const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

export type DecideFn = (input: EngineInput) => Decision;
export type CheckTrustFn = typeof realCheckTrust;
export type Overrides = Partial<Record<ThresholdName, number>>;

/** Hard error if any record is not a dev record (Req 16.1). */
export function assertDevOnly(records: readonly ProcessedRecord[]): void {
  const bad = records.filter((r) => r.split !== "dev");
  if (bad.length > 0) {
    throw new Error(
      `tune.ts refuses to run on non-dev records (Req 16.1): ${bad.map((r) => `${r.recordId}=${r.split}`).join(", ")}`,
    );
  }
}

/** Validate NAME=value pairs against the real threshold names. */
export function parseOverride(arg: string): [ThresholdName, number[]] {
  const eq = arg.indexOf("=");
  if (eq <= 0) throw new Error(`Bad override "${arg}": expected NAME=value`);
  const name = arg.slice(0, eq);
  if (!Object.prototype.hasOwnProperty.call(THRESHOLDS, name)) {
    throw new Error(`Unknown threshold "${name}". Known: ${Object.keys(THRESHOLDS).join(", ")}`);
  }
  const values = arg
    .slice(eq + 1)
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => {
      const v = Number(s);
      if (!Number.isFinite(v)) throw new Error(`Bad value "${s}" for ${name}`);
      return v;
    });
  if (values.length === 0) throw new Error(`No value given for ${name}`);
  return [name as ThresholdName, values];
}

const THRESHOLDS_ANCHOR = "export const THRESHOLDS = Object.freeze({";
const TYPE_ANCHOR = "export type ThresholdName = keyof typeof THRESHOLDS;";

/**
 * Load a decide() whose thresholds have the given overrides applied, from a
 * temporary copy of src/engine. The real engine module is never modified.
 * Returns decide(), checkTrust() from the same patched copy, and a cleanup callback.
 */
export async function loadDecideWithOverrides(
  overrides: Overrides,
): Promise<{ decide: DecideFn; checkTrust: CheckTrustFn; cleanup: () => void }> {
  const names = Object.keys(overrides);
  if (names.length === 0) return { decide: realDecide, checkTrust: realCheckTrust, cleanup: () => {} };
  for (const n of names) {
    if (!Object.prototype.hasOwnProperty.call(THRESHOLDS, n)) throw new Error(`Unknown threshold "${n}"`);
  }

  const dir = mkdtempSync(join(tmpdir(), "banshee-tune-"));
  for (const f of readdirSync(ENGINE_DIR)) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
    writeFileSync(join(dir, f), readFileSync(join(ENGINE_DIR, f), "utf8"));
  }
  const src = readFileSync(join(ENGINE_DIR, "thresholds.ts"), "utf8");
  if (!src.includes(THRESHOLDS_ANCHOR) || !src.includes(TYPE_ANCHOR)) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error("thresholds.ts layout changed: cannot apply script-local overrides");
  }
  const patched = src
    .replace(THRESHOLDS_ANCHOR, "const BASE_THRESHOLDS = Object.freeze({")
    .replace(
      TYPE_ANCHOR,
      [
        `const TUNE_OVERRIDES: Record<string, number> = ${JSON.stringify(overrides)};`,
        "export const THRESHOLDS = Object.freeze(",
        "  Object.fromEntries(",
        "    Object.entries(BASE_THRESHOLDS).map(([k, v]) => [",
        "      k,",
        "      k in TUNE_OVERRIDES ? t(TUNE_OVERRIDES[k], v.unit, v.note) : v,",
        "    ]),",
        "  ),",
        ") as typeof BASE_THRESHOLDS;",
        TYPE_ANCHOR,
      ].join("\n"),
    );
  writeFileSync(join(dir, "thresholds.ts"), patched);

  const mod = (await import(pathToFileURL(join(dir, "decision.ts")).href)) as { decide: DecideFn };
  const th = (await import(pathToFileURL(join(dir, "thresholds.ts")).href)) as { THRESHOLDS: typeof THRESHOLDS };
  for (const [k, v] of Object.entries(overrides)) {
    if (th.THRESHOLDS[k as ThresholdName].value !== v) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(`Override ${k}=${v} did not take effect`);
    }
  }
  const trust = (await import(pathToFileURL(join(dir, "trust.ts")).href)) as { checkTrust: CheckTrustFn };
  return {
    decide: mod.decide,
    checkTrust: trust.checkTrust,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export interface VetoCase {
  recordId: string;
  silent: ChannelReport[];
  covering: ChannelReport[];
}

export interface DevEvaluation {
  n: number;
  nTrue: number;
  nFalse: number;
  metrics: Metrics;
  ruleCounts: Record<string, { trueAlarms: number; falseAlarms: number }>;
  suppressedTrue: string[];
  vetoFalse: VetoCase[];
  /** Dev false alarms RETAINed by the veto that would be SUPPRESS without it. */
  vetoCost: number;
  vetoCostByRole: Record<Role, number>;
  /** histogram[role][key]: key is "1".."6", "trusted" or "error". */
  histogram: Record<Role, Record<string, number>>;
  silentByRole: Record<Role, number>;
  channelsByRole: Record<Role, number>;
}

const isCovering = (r: ChannelReport): boolean => r.trusted && r.longestGapSec < 4.0;

/** Pure: evaluate decide() on dev records. Throws on any non-dev record. */
export function evaluateDev(records: readonly ProcessedRecord[], decide: DecideFn): DevEvaluation {
  assertDevOnly(records);
  const labels: boolean[] = [];
  const verdicts: Decision["verdict"][] = [];
  const ruleCounts: DevEvaluation["ruleCounts"] = {};
  const suppressedTrue: string[] = [];
  const vetoFalse: VetoCase[] = [];
  const histogram = Object.fromEntries(ROLES.map((r) => [r, {} as Record<string, number>])) as DevEvaluation["histogram"];
  const silentByRole = { ECG: 0, ABP: 0, PLETH: 0 };
  const channelsByRole = { ECG: 0, ABP: 0, PLETH: 0 };
  const vetoCostByRole = { ECG: 0, ABP: 0, PLETH: 0 };

  for (const rec of records) {
    const { verdict, explanation } = decide({ recordId: rec.recordId, channels: rec.channels });
    labels.push(rec.label);
    verdicts.push(verdict);
    const rc = (ruleCounts[explanation.rule.id] ??= { trueAlarms: 0, falseAlarms: 0 });
    if (rec.label) rc.trueAlarms++;
    else rc.falseAlarms++;
    if (rec.label && verdict === "SUPPRESS") suppressedTrue.push(rec.recordId);

    for (const r of explanation.channelReports) {
      channelsByRole[r.role]++;
      if (r.silentWitness) silentByRole[r.role]++;
      const key = r.trusted ? "trusted" : r.failedCheck === null ? "error" : String(r.failedCheck);
      histogram[r.role][key] = (histogram[r.role][key] ?? 0) + 1;
    }

    if (!rec.label && explanation.rule.id === "silent-witness-veto") {
      const silent = explanation.channelReports.filter((r) => r.silentWitness);
      const covering = explanation.channelReports.filter(isCovering);
      vetoFalse.push({ recordId: rec.recordId, silent, covering });
      if (covering.length > 0) {
        for (const role of new Set(silent.map((s) => s.role))) vetoCostByRole[role]++;
      }
    }
  }

  return {
    n: records.length,
    nTrue: labels.filter((l) => l).length,
    nFalse: labels.filter((l) => !l).length,
    metrics: computeMetrics(labels, verdicts),
    ruleCounts,
    suppressedTrue,
    vetoFalse,
    vetoCost: vetoFalse.filter((v) => v.covering.length > 0).length,
    vetoCostByRole,
    histogram,
    silentByRole,
    channelsByRole,
  };
}

const pct = (x: number | null): string => (x === null ? "n/a" : `${(100 * x).toFixed(1)}%`);
const num = (x: number | null): string => (x === null ? "n/a" : x.toFixed(3));
const hr = (x: number | null): string => (x === null ? "n/a" : x.toFixed(1));

export function formatEvaluation(ev: DevEvaluation, title: string): string {
  const m = ev.metrics;
  const out: string[] = [];
  out.push(`## ${title}`);
  out.push("");
  if (ev.suppressedTrue.length > 0) {
    out.push("### !!! DEV TRUE ALARMS SUPPRESSED !!!");
    out.push("");
    for (const id of ev.suppressedTrue) out.push(`- **${id}**`);
    out.push("");
  }
  out.push(`Dev records: ${ev.n} (${ev.nTrue} true alarms, ${ev.nFalse} false alarms).`);
  out.push("");
  out.push("| TP | FN | TN | FP | False alarms caught | PhysioNet score |");
  out.push("|---:|---:|---:|---:|---:|---:|");
  out.push(`| ${m.tp} | ${m.fn} | ${m.tn} | ${m.fp} | ${pct(m.falseAlarmsCaught)} (${m.tn}/${m.tn + m.fp}) | ${num(m.physionetScore)} |`);
  out.push("");
  out.push(`**${m.fn} of ${ev.nTrue} dev true alarms missed.**`);
  out.push("");

  out.push("### Rule counts");
  out.push("");
  out.push("| Rule | True alarms | False alarms |");
  out.push("|---|---:|---:|");
  for (const [id, c] of Object.entries(ev.ruleCounts).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    out.push(`| ${id} | ${c.trueAlarms} | ${c.falseAlarms} |`);
  }
  out.push("");

  out.push("### Dev false alarms RETAINed by silent-witness-veto");
  out.push("");
  out.push(
    `${ev.vetoFalse.length} dev false alarms hit the veto; ${ev.vetoCost} of them had a trusted covering alibi witness ` +
      `(would be SUPPRESS without the veto). Veto cost by silent role (a record counts once per role): ` +
      ROLES.map((r) => `${r} ${ev.vetoCostByRole[r]}`).join(", ") + ".",
  );
  out.push("");
  if (ev.vetoFalse.length > 0) {
    out.push("| Record | Silent witness | Role | Beats | HR (bpm) | Longest gap (s) | Trusted covering alibi |");
    out.push("|---|---|---|---:|---:|---:|---|");
    for (const v of ev.vetoFalse) {
      const alibi = v.covering.length > 0 ? v.covering.map((c) => `yes: ${c.name} (${c.role})`).join("; ") : "no";
      for (const s of v.silent) {
        out.push(`| ${v.recordId} | ${s.name} | ${s.role} | ${s.beatsFound} | ${hr(s.heartRateBpm)} | ${s.longestGapSec.toFixed(2)} | ${alibi} |`);
      }
    }
    out.push("");
    const byChannel = new Map<string, number>();
    for (const v of ev.vetoFalse) for (const s of v.silent) {
      const k = `${s.role} ${s.name}`;
      byChannel.set(k, (byChannel.get(k) ?? 0) + 1);
    }
    out.push("| Silent role + channel | Veto-retained dev false alarms |");
    out.push("|---|---:|");
    for (const [k, c] of [...byChannel.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) out.push(`| ${k} | ${c} |`);
    out.push("");
  }

  out.push("### Trust-check failure histogram (all dev channels, clean data)");
  out.push("");
  out.push("First failed check per channel. `error` = analysis error (untrusted, no check number).");
  out.push("");
  out.push("| Role | Channels | 1 flat | 2 clip/freeze | 3 noise | 4 rate | 5 variation | 6 shape | error | trusted | silent witnesses |");
  out.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const r of ROLES) {
    const h = ev.histogram[r];
    const g = (k: string) => h[k] ?? 0;
    out.push(
      `| ${r} | ${ev.channelsByRole[r]} | ${g("1")} | ${g("2")} | ${g("3")} | ${g("4")} | ${g("5")} | ${g("6")} | ${g("error")} | ${g("trusted")} | ${ev.silentByRole[r]} |`,
    );
  }
  out.push("");
  return out.join("\n");
}

function parseArgs(argv: string[]): { set: Overrides; sweeps: [ThresholdName, number[]][] } {
  const set: Overrides = {};
  const sweeps: [ThresholdName, number[]][] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs NAME=value`);
      return v;
    };
    if (a === "--set") {
      const [n, vs] = parseOverride(take());
      if (vs.length !== 1) throw new Error(`--set takes one value; use --sweep for lists`);
      set[n] = vs[0];
    } else if (a === "--sweep") {
      sweeps.push(parseOverride(take()));
    } else {
      throw new Error(`Unknown argument "${a}". Usage: tune.ts [--set NAME=value]... [--sweep NAME=v1,v2,...]...`);
    }
  }
  return { set, sweeps };
}

async function main(): Promise<number> {
  const { set, sweeps } = parseArgs(process.argv.slice(2));
  const records = loadDevRecords();
  assertDevOnly(records);

  const out: string[] = [];
  out.push("# Banshee dev tuning report (dev records only)");
  out.push("");
  out.push(`_${DISCLAIMER}_`);
  out.push("");
  out.push("Only dev records were loaded. Test numbers are produced by `npm run bench` and are never used for tuning.");
  out.push("");

  let anyFn = false;
  const setDesc = Object.keys(set).length === 0 ? "current thresholds.ts" : `overrides ${JSON.stringify(set)}`;
  {
    const { decide, cleanup } = await loadDecideWithOverrides(set);
    try {
      const ev = evaluateDev(records, decide);
      anyFn ||= ev.suppressedTrue.length > 0;
      out.push(formatEvaluation(ev, `Clean dev data: ${setDesc}`));
    } finally {
      cleanup();
    }
  }

  for (const [name, values] of sweeps) {
    out.push(`## Sweep ${name} (current ${THRESHOLDS[name].value} ${THRESHOLDS[name].unit})`);
    out.push("");
    out.push("| Value | TP | FN | TN | FP | False alarms caught | PhysioNet score | Veto-retained FA | Veto cost |");
    out.push("|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
    for (const v of values) {
      const { decide, cleanup } = await loadDecideWithOverrides({ ...set, [name]: v });
      try {
        const ev = evaluateDev(records, decide);
        const m = ev.metrics;
        const flag = m.fn > 0 ? " **!!! FN !!!**" : "";
        anyFn ||= m.fn > 0;
        out.push(
          `| ${v} | ${m.tp} | ${m.fn}${flag} | ${m.tn} | ${m.fp} | ${pct(m.falseAlarmsCaught)} | ${num(m.physionetScore)} | ${ev.vetoFalse.length} | ${ev.vetoCost} |`,
        );
      } finally {
        cleanup();
      }
    }
    out.push("");
  }

  if (anyFn) {
    out.push("## !!! AT LEAST ONE DEV TRUE ALARM WAS SUPPRESSED: DO NOT ADOPT THESE THRESHOLDS !!!");
    out.push("");
  }
  out.push(`_${DISCLAIMER}_`);
  process.stdout.write(out.join("\n") + "\n");
  if (anyFn) process.stderr.write("tune.ts: dev true alarm(s) SUPPRESSED\n");
  return anyFn ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      process.stderr.write(`tune.ts: ${e instanceof Error ? e.message : String(e)}\n`);
      process.exitCode = 2;
    },
  );
}
