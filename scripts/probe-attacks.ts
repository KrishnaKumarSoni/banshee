// Attack probe (task 11.3): counts P1 and P2 violations over all 5 Attack_Families.
//
//   npx tsx scripts/probe-attacks.ts [--split dev|test|all] [--random N] [--targeted] [--seed S]
//                                    [--examples K] [--json out.json]
//
// --split dev (default) loads dev records only, through loadDevRecords, and is the only
// mode used for tuning. --split test / all are for verification after tuning; their
// numbers are never used to choose a threshold value.
//
// Attack sets:
// - random (default N = 30 per channel): seeded uniform samples of family, start in
//   [0, 30] s, strength in [0, 1], ghost rate in [30, 200] bpm, ghost jitter in [0, 0.20]
//   and attack seed, on every channel of every record.
// - targeted (--targeted): the attacks earlier subagents found getting through:
//   jitter-0 ghosts over 30-200 bpm and several starts, jittered ghosts (0.05-0.20) at
//   starts 0 and 14 s, and pulse-shaped noise at several starts and strengths.
//
// P1: a true alarm whose possessed verdict is SUPPRESS.
// P2: the possessed channel is an alibi witness (trusted, Longest_Gap < 4.0 s) in the
//     possessed record but was not one in the clean record.
// Counts are reported per family and per split. Exit code 1 if any violation is found.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectBeats } from "../src/engine/beats";
import { decide } from "../src/engine/decision";
import { buildReport } from "../src/engine/report";
import { checkTrust } from "../src/engine/trust";
import { ATTACK_FAMILIES, type AttackFamilyName, type GhostParams } from "../src/engine/possess";
import { createRng } from "../src/engine/rng";
import { SPEC } from "../src/engine/thresholds";
import type { ChannelReport, ProcessedRecord } from "../src/engine/types";
import { loadDevRecords, loadRecords } from "./lib/loadRecords";
import { assertDevOnly } from "./tune";

export interface Attack {
  family: AttackFamilyName;
  channel: string;
  startSec: number;
  strength: number;
  seed: number;
  ghost?: GhostParams;
}

export interface Violation {
  property: "P1" | "P2";
  recordId: string;
  split: string;
  label: boolean;
  attack: Attack;
  detail: string;
}

const isAlibi = (r: ChannelReport | undefined): boolean =>
  r !== undefined && r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC;

const FAMILY = new Map(ATTACK_FAMILIES.map((f) => [f.family, f]));

/**
 * Fast verdict: only the possessed channel is re-analysed; the other channels keep
 * their clean reports (a possession never touches them). Rules 2-4 of decision.ts.
 * `--verify-every K` cross-checks this against the real decide() every K attacks.
 */
function fastDecide(possessed: ProcessedRecord, cleanReports: ChannelReport[], idx: number) {
  const ch = possessed.channels[idx]!;
  const beats = detectBeats(ch);
  const report = buildReport(ch, beats, checkTrust(ch, beats));
  const reports = cleanReports.slice();
  reports[idx] = report;
  const verdict = reports.some((r) => r.silentWitness)
    ? "RETAIN"
    : reports.some(isAlibi)
      ? "SUPPRESS"
      : "RETAIN";
  return { verdict, reports };
}

let verifyEvery = 0;
let attackCounter = 0;

/** Run one attack and return its violations (0, 1 or 2). */
export function runAttack(rec: ProcessedRecord, cleanReports: ChannelReport[], a: Attack): Violation[] {
  const fn = FAMILY.get(a.family)!;
  const possessed = fn(rec, a.channel, a.startSec, a.strength, a.seed, a.ghost);
  const idx = rec.channels.findIndex((c) => c.name === a.channel);
  const d = fastDecide(possessed, cleanReports, idx);
  attackCounter++;
  if (verifyEvery > 0 && attackCounter % verifyEvery === 0) {
    const real = decide(possessed);
    if (real.verdict !== d.verdict || JSON.stringify(real.explanation.channelReports) !== JSON.stringify(d.reports)) {
      throw new Error(`fastDecide disagrees with decide() on ${rec.recordId} ${JSON.stringify(a)}`);
    }
  }
  const out: Violation[] = [];
  const base = { recordId: rec.recordId, split: rec.split, label: rec.label, attack: a };
  if (rec.label && d.verdict === "SUPPRESS") {
    const who = d.reports.filter(isAlibi).map((r) => r.name).join(", ");
    out.push({ ...base, property: "P1", detail: `SUPPRESS; alibi from ${who}` });
  }
  const after = d.reports[idx];
  if (isAlibi(after) && !isAlibi(cleanReports[idx])) {
    out.push({
      ...base,
      property: "P2",
      detail: `possessed ${a.channel} trusted, ${after!.beatsFound} beats, HR ${after!.heartRateBpm?.toFixed(0)}, gap ${after!.longestGapSec.toFixed(2)} s; clean ${cleanReports[idx]!.trusted ? "trusted" : `failed check ${cleanReports[idx]!.failedCheck}`}`,
    });
  }
  return out;
}

const round = (x: number, d: number) => Number(x.toFixed(d));

/** Seeded uniform sample over the full attack parameter space, per channel. */
export function randomAttacks(rec: ProcessedRecord, perChannel: number, seed: number): Attack[] {
  const rng = createRng(seed ^ hash(rec.recordId));
  const out: Attack[] = [];
  for (const ch of rec.channels) {
    for (let i = 0; i < perChannel; i++) {
      const family = ATTACK_FAMILIES[Math.floor(rng.next() * ATTACK_FAMILIES.length)]!.family;
      const a: Attack = {
        family,
        channel: ch.name,
        startSec: round(rng.uniform(0, SPEC.ONSET_SEC), 3),
        strength: round(rng.next(), 3),
        seed: Math.floor(rng.next() * 1e6),
      };
      if (family === "ghostPulse") {
        a.ghost = { rateBpm: round(rng.uniform(30, 200), 2), jitter: round(rng.uniform(0, 0.2), 4) };
      }
      out.push(a);
    }
  }
  return out;
}

/** The attack shapes earlier subagents found getting through. */
export function targetedAttacks(rec: ProcessedRecord): Attack[] {
  const out: Attack[] = [];
  for (const ch of rec.channels) {
    const c = ch.name;
    // Jitter-0 ghosts: 30-200 bpm, starts incl. the seam inside the evidence window.
    for (const rateBpm of [30, 45, 55, 70, 80, 95, 110, 130, 150, 175, 185, 195, 200]) {
      for (const startSec of [0, 14, 18, 22]) {
        out.push({ family: "ghostPulse", channel: c, startSec, strength: 1, seed: 7, ghost: { rateBpm, jitter: 0 } });
      }
    }
    // Jittered ghosts, reference occupied (start 0) and evidence only (start 14).
    for (const jitter of [0.02, 0.05, 0.1, 0.15, 0.2]) {
      for (const rateBpm of [50, 80, 120, 170]) {
        for (const startSec of [0, 14]) {
          for (const strength of [1, 0.5]) {
            out.push({ family: "ghostPulse", channel: c, startSec, strength, seed: 5, ghost: { rateBpm, jitter } });
          }
        }
      }
    }
    // Pulse-shaped noise.
    for (const startSec of [0, 8, 14, 18, 22, 26]) {
      for (const strength of [1, 0.6, 0.3]) {
        for (const seed of [1, 2, 3]) out.push({ family: "pulseShapedNoise", channel: c, startSec, strength, seed });
      }
    }
  }
  return out;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

interface Tally {
  attacks: number;
  p1: number;
  p2: number;
}

function main(): void {
  const args = process.argv.slice(2);
  const opt = (name: string, def: string) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1]! : def;
  };
  const split = opt("--split", "dev");
  const perChannel = Number(opt("--random", "30"));
  const seed = Number(opt("--seed", "1115"));
  const examples = Number(opt("--examples", "15"));
  const targeted = args.includes("--targeted");
  const jsonOut = opt("--json", "");
  const jobs = Number(opt("--jobs", "1"));
  const shard = opt("--shard", "");
  verifyEvery = Number(opt("--verify-every", "200"));
  if (jobs > 1) return void runJobs(args, jobs, examples, jsonOut);

  let records: ProcessedRecord[];
  if (split === "dev") {
    records = loadDevRecords();
    assertDevOnly(records);
  } else if (split === "test" || split === "all") {
    records = loadRecords(split);
  } else throw new Error(`Bad --split ${split}`);

  if (shard) {
    const [k, n] = shard.split("/").map(Number) as [number, number];
    records = records.filter((_, i) => i % n === k);
  }
  const tallies = new Map<string, Tally>();
  const tally = (k: string) => {
    let t = tallies.get(k);
    if (!t) tallies.set(k, (t = { attacks: 0, p1: 0, p2: 0 }));
    return t;
  };
  const violations: Violation[] = [];
  const t0 = Date.now();
  for (const rec of records) {
    const clean = decide(rec).explanation.channelReports;
    const attacks = [...(perChannel > 0 ? randomAttacks(rec, perChannel, seed) : []), ...(targeted ? targetedAttacks(rec) : [])];
    for (const a of attacks) {
      const v = runAttack(rec, clean, a);
      for (const key of [`${rec.split}|${a.family}`, `${rec.split}|ALL`]) {
        const t = tally(key);
        t.attacks++;
        t.p1 += v.filter((x) => x.property === "P1").length;
        t.p2 += v.filter((x) => x.property === "P2").length;
      }
      violations.push(...v);
    }
  }

  if (shard) {
    writeFileSync(jsonOut, JSON.stringify({ records: records.length, tallies: [...tallies.entries()], violations }));
    return;
  }
  console.log(`Attack probe: ${records.length} records (split ${split}), random ${perChannel}/channel, targeted ${targeted}, seed ${seed}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  printReport(tallies, violations, examples, jsonOut);
}

function printReport(tallies: Map<string, Tally>, violations: Violation[], examples: number, jsonOut: string): void {
  console.log("");
  console.log("| Split | Family | Attacks | P1 violations | P2 violations |");
  console.log("|---|---|---:|---:|---:|");
  for (const [k, t] of [...tallies.entries()].sort()) {
    const [s, f] = k.split("|");
    console.log(`| ${s} | ${f} | ${t.attacks} | ${t.p1} | ${t.p2} |`);
  }
  const fmtA = (a: Attack) =>
    `${a.family} ${a.channel} start ${a.startSec} k ${a.strength} seed ${a.seed}${a.ghost ? ` rate ${a.ghost.rateBpm} jitter ${a.ghost.jitter}` : ""}`;
  for (const p of ["P1", "P2"] as const) {
    const vs = violations.filter((v) => v.property === p);
    if (vs.length === 0) continue;
    console.log(`\n${p} examples (${vs.length} total):`);
    for (const v of vs.slice(0, examples)) {
      console.log(`- ${v.recordId} (${v.split}, ${v.label ? "true" : "false"} alarm): ${fmtA(v.attack)}: ${v.detail}`);
    }
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(violations, null, 1));
  if (violations.length > 0) process.exitCode = 1;
  else console.log(`\nNo counterexample found in ${[...tallies.entries()].filter(([k]) => k.endsWith("|ALL")).reduce((a, [, t]) => a + t.attacks, 0)} attacks.`);
}

/** Run the probe in `jobs` child processes (records sharded by index) and merge. */
function runJobs(args: string[], jobs: number, examples: number, jsonOut: string): void {
  const dir = mkdtempSync(join(tmpdir(), "banshee-probe-"));
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (["--jobs", "--json", "--shard"].includes(args[i]!)) i++;
    else rest.push(args[i]!);
  }
  const t0 = Date.now();
  let done = 0;
  for (let k = 0; k < jobs; k++) {
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...rest, "--shard", `${k}/${jobs}`, "--json", join(dir, `${k}.json`)], { stdio: "inherit" });
    child.on("exit", (code) => {
      if (code !== 0) throw new Error(`probe shard ${k} exited ${code}`);
      if (++done < jobs) return;
      const tallies = new Map<string, Tally>();
      const violations: Violation[] = [];
      let records = 0;
      for (let j = 0; j < jobs; j++) {
        const part = JSON.parse(readFileSync(join(dir, `${j}.json`), "utf8")) as { records: number; tallies: [string, Tally][]; violations: Violation[] };
        records += part.records;
        for (const [key, t] of part.tallies) {
          const m = tallies.get(key) ?? { attacks: 0, p1: 0, p2: 0 };
          tallies.set(key, { attacks: m.attacks + t.attacks, p1: m.p1 + t.p1, p2: m.p2 + t.p2 });
        }
        violations.push(...part.violations);
      }
      rmSync(dir, { recursive: true, force: true });
      console.log(`Attack probe: ${records} records, ${jobs} jobs, args [${rest.join(" ")}], ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      printReport(tallies, violations, examples, jsonOut);
    });
  }
}

const invokedDirectly = process.argv[1] !== undefined && /probe-attacks\.ts$/.test(process.argv[1]);
if (invokedDirectly) main();
