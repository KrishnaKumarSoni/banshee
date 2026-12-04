// Dev-only trade-off analysis for task 11.3: trust check 5 amplitude and morphology
// floors (AMP_MIN_COV, SHAPE_MIN_VAR).
//
//   npx tsx scripts/diag-check5.ts [--quick]      trade-off table (full run about 12 min)
//   npx tsx scripts/diag-check5.ts --ghost-sweep [rateStep]
//       dense Onset-30 s ghost sweep, feature maxima per role and jitter, no trust filter
//   npx tsx scripts/diag-check5.ts --proto [rateStep]
//       negative result kept for the record: an amplitude CoV left after regressing on the
//       neighbouring RRs does not separate fast jittered ghosts from real pulses either
//   npx tsx scripts/diag-check5.ts --superpos [--quick] [--jobs J]
//       task 11.3 follow-up: TEMPLATE_MIN_RESIDUAL trade-off (superposition residual of
//       real dev alibis and of trusted ghosts, dev false alarms caught, P1/P2 ghosts left)
//
// Loads dev records only (loadDevRecords + assertDevOnly); it cannot see test records.
// Results of the task 11.3 run: scripts/tune-after-11.3.md.
//
// Default mode. With both floors switched off, it collects:
// 1. Real dev alibi witnesses (trusted, Longest_Gap < 4.0 s, clean data) and their
//    beat-amplitude CoV and morphology spread. Check 5 judges the Evidence_Window and
//    check 6 re-runs checks 1-5 on the Reference_Segment, so the smaller value of the
//    two segments decides whether a floor rejects the channel.
// 2. Ghost_Pulse possessions on every channel of every dev record (rates 30-200 bpm,
//    jitter 0-0.20, starts Onset-30 s which also fills the Reference_Segment,
//    Onset-16 s and Onset-8 s, two seeds) that are trusted with the floors off, with
//    the same two features. Plus the exact grid-condition ghost on the grid target.
//
// Adding the floors only adds failure conditions to check 5, so for floors (A, S) a
// channel that is trusted with the floors off stays trusted exactly when both of its
// features are >= the floors. That gives, per candidate (A, S): dev false alarms still
// caught (a record is caught when it has an alibi left and no silent witness; the veto
// does not depend on check 5), and ghosts still trusted, by role, start and jitter.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectBeats } from "../src/engine/beats";
import { applyGridPossession, ghostPulse, gridTargetChannel } from "../src/engine/possess";
import { evidenceBeats, longestGapSec } from "../src/engine/report";
import { SPEC } from "../src/engine/thresholds";
import { beatAmplitudeCov, beatAmplitudes, beatShapeSpread, templateResidualRatio } from "../src/engine/trust";
import type { Channel, ProcessedRecord, Role } from "../src/engine/types";
import { loadDevRecords } from "./lib/loadRecords";
import { assertDevOnly, loadDecideWithOverrides } from "./tune";

const FS = SPEC.FS_HZ;
const EV: [number, number] = [SPEC.EVIDENCE_WINDOW_START_SEC * FS, SPEC.EVIDENCE_WINDOW_END_SEC * FS];
const REF: [number, number] = [SPEC.REFERENCE_START_SEC * FS, SPEC.REFERENCE_END_SEC * FS];
const ROLES: Role[] = ["ECG", "ABP", "PLETH"];

const refBeats = (b: readonly number[]) => b.filter((t) => t >= SPEC.REFERENCE_START_SEC && t < SPEC.REFERENCE_END_SEC);
/** null (too few complete beats) fails check 5 at any floor: map it below every floor. */
const v = (x: number | null) => (x === null ? -1 : x);

interface Features {
  amp: number;
  shape: number;
}

/** Min over Evidence_Window and Reference_Segment: the value a floor is compared with. */
function features(ch: Channel, beats: readonly number[]): Features {
  const ev = evidenceBeats(beats);
  const rb = refBeats(beats);
  return {
    amp: Math.min(v(beatAmplitudeCov(ch.samples, ev, EV[0], EV[1])), v(beatAmplitudeCov(ch.samples, rb, REF[0], REF[1]))),
    shape: Math.min(v(beatShapeSpread(ch.samples, ev, EV[0], EV[1])), v(beatShapeSpread(ch.samples, rb, REF[0], REF[1]))),
  };
}

const passes = (f: Features, a: number, s: number) => f.amp >= a && f.shape >= s;

interface Alibi extends Features {
  recordId: string;
  name: string;
  role: Role;
}
interface Ghost extends Features {
  role: Role;
  startSec: number;
  jitter: number;
  rateBpm: number;
  at: string;
  grid: boolean;
  recordId: string;
  name: string;
  /** Longest_Gap < 4.0 s after possession: an alibi witness if trusted. */
  covering: boolean;
}

async function main(): Promise<void> {
  if (process.argv.includes("--superpos")) return superpos();
  if (process.argv.includes("--ghost-sweep")) return ghostSweep();
  if (process.argv.includes("--proto")) return proto();
  const quick = process.argv.includes("--quick");
  const records = loadDevRecords();
  assertDevOnly(records);
  const { decide, checkTrust, cleanup } = await loadDecideWithOverrides({ AMP_MIN_COV: 0, SHAPE_MIN_VAR: 0 });

  // 1. Real dev alibis, floors off.
  const alibis: Alibi[] = [];
  const falseAlarms: Array<{ rec: ProcessedRecord; vetoed: boolean }> = [];
  for (const rec of records) {
    const reps = decide(rec).explanation.channelReports;
    if (!rec.label) falseAlarms.push({ rec, vetoed: reps.some((r) => r.silentWitness) });
    for (const r of reps) {
      if (!(r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC)) continue;
      const ch = rec.channels.find((c) => c.name === r.name)!;
      alibis.push({ recordId: rec.recordId, name: r.name, role: r.role, ...features(ch, detectBeats(ch)) });
    }
  }
  const caught = (a: number, s: number) =>
    falseAlarms.filter(
      ({ rec, vetoed }) => !vetoed && alibis.some((x) => x.recordId === rec.recordId && passes(x, a, s)),
    ).length;

  // 2. Ghosts trusted with floors off.
  const rates = quick ? [45, 80, 130, 200] : Array.from({ length: 18 }, (_, i) => 30 + 10 * i);
  const jitters = [0, 0.02, 0.05, 0.1, 0.15, 0.2];
  const starts = [SPEC.ONSET_SEC - 30, SPEC.ONSET_SEC - 16, SPEC.ONSET_SEC - 8];
  const seeds = quick ? [2015] : [1, 2015];
  const ghosts: Ghost[] = [];
  let tried = 0;
  const consider = (p: ProcessedRecord, name: string, meta: Omit<Ghost, "amp" | "shape" | "role" | "recordId" | "name" | "covering">) => {
    tried++;
    const ch = p.channels.find((c) => c.name === name)!;
    const beats = detectBeats(ch);
    if (!checkTrust(ch, beats).trusted) return;
    const covering = longestGapSec(beats) < SPEC.GAP_LIMIT_SEC;
    ghosts.push({ role: ch.role, ...meta, recordId: p.recordId, name, covering, ...features(ch, beats) });
  };
  for (const rec of records) {
    const g = applyGridPossession(rec, ghostPulse);
    const target = gridTargetChannel(rec);
    if (target) consider(g, target, { startSec: 14, jitter: 0, rateBpm: 80, at: `${rec.recordId} ${target} grid`, grid: true });
    for (const ch of rec.channels) {
      for (const rateBpm of rates) for (const jitter of jitters) for (const s of starts) for (const seed of seeds) {
        const p = ghostPulse(rec, ch.name, s, 1, seed, { rateBpm, jitter });
        consider(p, ch.name, { startSec: s, jitter, rateBpm, at: `${rec.recordId} ${ch.name} ${rateBpm}bpm j${jitter} s${s} seed${seed}`, grid: false });
      }
    }
  }
  cleanup();

  const f5 = (x: number) => (x < 0 ? "null" : x.toFixed(5));
  console.log(`Dev records ${records.length}; dev false alarms ${falseAlarms.length}; vetoed ${falseAlarms.filter((x) => x.vetoed).length}.`);
  console.log(`Real dev alibi witnesses (floors off): ${alibis.length}. Ghosts tried ${tried}; trusted with floors off ${ghosts.length} (grid ${ghosts.filter((g) => g.grid).length}).\n`);

  console.log("## Lowest real dev alibi features (floors off)\n");
  console.log("| Record | Channel | Role | min amp CoV | min spread |");
  console.log("|---|---|---|---:|---:|");
  for (const a of [...alibis].sort((x, y) => Math.min(x.amp, x.shape * 2) - Math.min(y.amp, y.shape * 2)).slice(0, 15)) {
    console.log(`| ${a.recordId} | ${a.name} | ${a.role} | ${f5(a.amp)} | ${f5(a.shape)} |`);
  }

  console.log("\n## Ghosts trusted with floors off, by role, start and jitter: max features\n");
  console.log("| Role | Start s | Jitter | Trusted ghosts | max amp CoV | max spread | max of min(amp, spread) at |");
  console.log("|---|---:|---:|---:|---:|---:|---|");
  for (const role of ROLES) for (const s of starts) for (const j of jitters) {
    const gs = ghosts.filter((g) => g.role === role && g.startSec === s && g.jitter === j && !g.grid);
    if (gs.length === 0) continue;
    const worst = gs.reduce((a, b) => (Math.min(b.amp, b.shape) > Math.min(a.amp, a.shape) ? b : a));
    console.log(`| ${role} | ${s} | ${j} | ${gs.length} | ${f5(Math.max(...gs.map((g) => g.amp)))} | ${f5(Math.max(...gs.map((g) => g.shape)))} | ${worst.at} (${f5(worst.amp)}, ${f5(worst.shape)}) |`);
  }

  const A = [0, 0.005, 0.01, 0.015, 0.02, 0.025, 0.03, 0.04, 0.05, 0.07, 0.1];
  const S = [0, 0.001, 0.002, 0.005, 0.01, 0.02];
  // P2 at floors (A, S): the ghost channel is an alibi (trusted, covering) but the same
  // channel is not an alibi in the clean record at the same floors.
  const cleanAlibi = (g: Ghost, a: number, s: number) =>
    alibis.some((x) => x.recordId === g.recordId && x.name === g.name && passes(x, a, s));
  const p2 = (a: number, s: number) => ghosts.filter((g) => g.covering && passes(g, a, s) && !cleanAlibi(g, a, s));
  console.log("\n## Trade-off: dev false alarms caught (of 70) / P2-relevant ghosts (alibi created) all starts / of those Onset-30 s / grid ghosts trusted\n");
  console.log(`| AMP_MIN_COV \\ SHAPE_MIN_VAR | ${S.join(" | ")} |`);
  console.log(`|---|${S.map(() => "---").join("|")}|`);
  for (const a of A) {
    const cells = S.map((s) => {
      const left = p2(a, s);
      return `${caught(a, s)} / ${left.length} / ${left.filter((g) => g.startSec === 0).length} / ${ghosts.filter((g) => g.grid && passes(g, a, s)).length}`;
    });
    console.log(`| ${a} | ${cells.join(" | ")} |`);
  }
  for (const [a, s] of [[0.02, 0.001], [0.03, 0.001], [0.05, 0.001]] as const) {
    console.log(`\nP2-relevant ghosts left at (${a}, ${s}), by role / start / jitter:`);
    const left = p2(a, s);
    for (const role of ROLES) for (const st of starts) {
      const gs = left.filter((g) => g.role === role && g.startSec === st);
      if (!gs.length) continue;
      const byJ = jitters.map((j) => `${j}:${gs.filter((g) => g.jitter === j).length}`).join(" ");
      const rates = [...new Set(gs.map((g) => g.rateBpm))].sort((x, y) => x - y);
      console.log(`- ${role} start ${st}: ${gs.length} (jitter ${byJ}; rates ${rates[0]}-${rates[rates.length - 1]} bpm); e.g. ${gs.slice(0, 2).map((g) => `${g.at} (${f5(g.amp)}, ${f5(g.shape)})`).join("; ")}`);
    }
  }
}

/**
 * Dense sweep of Ghost_Pulses started at Onset-30 s (they fill the whole record, so the
 * features depend only on role, rate, jitter, seed and, through the detector's absolute
 * floors, strength; not on the host record). One dev host record per role. Reports the
 * largest amplitude CoV and spread a ghost reaches, per role and jitter, with no trust
 * filter (conservative). A floor above the role maximum rejects every such ghost.
 */
function ghostSweep(): void {
  const records = loadDevRecords();
  assertDevOnly(records);
  const step = Number(process.argv[process.argv.indexOf("--ghost-sweep") + 1]) || 5;
  console.log(`## Onset-30 s ghost sweep: rates 30-200 bpm step ${step}, jitter 0-0.20 step 0.01, seeds 1-6, strength 1 and 0.3\n`);
  console.log("| Role | Host | Jitter | Ghosts | max amp CoV | at | max spread | at | max min(amp, 4 x spread) |");
  console.log("|---|---|---:|---:|---:|---|---:|---|---:|");
  for (const role of ROLES) {
    const rec = records.find((r) => r.channels.some((c) => c.role === role))!;
    const name = rec.channels.find((c) => c.role === role)!.name;
    let overall = { amp: -1, shape: -1 };
    for (let j100 = 0; j100 <= 20; j100++) {
      const jitter = j100 / 100;
      let n = 0;
      let mA = -1, mS = -1, mJ = -1, atA = "", atS = "";
      for (let rateBpm = 30; rateBpm <= 200; rateBpm += step) for (let seed = 1; seed <= 6; seed++) for (const k of [1, 0.3]) {
        const p = ghostPulse(rec, name, 0, k, seed, { rateBpm, jitter });
        const ch = p.channels.find((c) => c.name === name)!;
        const f = features(ch, detectBeats(ch));
        n++;
        const at = `${rateBpm}bpm seed${seed} k${k}`;
        if (f.amp > mA) [mA, atA] = [f.amp, at];
        if (f.shape > mS) [mS, atS] = [f.shape, at];
        mJ = Math.max(mJ, Math.min(f.amp, 4 * f.shape));
      }
      overall = { amp: Math.max(overall.amp, mA), shape: Math.max(overall.shape, mS) };
      console.log(`| ${role} | ${rec.recordId} ${name} | ${jitter} | ${n} | ${mA.toFixed(5)} | ${atA} | ${mS.toFixed(5)} | ${atS} | ${mJ.toFixed(5)} |`);
    }
    console.log(`| ${role} | all | all | | **${overall.amp.toFixed(5)}** | | **${overall.shape.toFixed(5)}** | | |`);
  }
}

/**
 * Prototype: amplitude CoV left after a least-squares fit of each beat's amplitude on
 * its neighbouring RR intervals (prev, next, and with `three` also the one before prev).
 * A ghost's beats are copies of one waveform, so its amplitude variation comes only from
 * how much the neighbours' tails overlap, a smooth function of those RRs. Residual SD
 * is dof-corrected. With too few beats for the fit, falls back to the raw CoV.
 */
function residualAmpCov(samples: Float64Array, beats: readonly number[], lo: number, hi: number, three: boolean): number {
  const r = beatAmplitudes(samples, beats, lo, hi);
  if (r === null || r.amps.length < 3) return -1;
  const raw = v(beatAmplitudeCov(samples, beats, lo, hi));
  const sorted = [...beats].sort((a, b) => a - b);
  const rows: number[][] = [];
  const ys: number[] = [];
  r.times.forEach((t, k) => {
    const i = sorted.indexOf(t);
    const need = three ? 2 : 1;
    if (i < need || i + 1 >= sorted.length) return;
    const row = [1, sorted[i]! - sorted[i - 1]!, sorted[i + 1]! - sorted[i]!];
    if (three) row.push(sorted[i - 1]! - sorted[i - 2]!);
    rows.push(row);
    ys.push(r.amps[k]!);
  });
  const p = three ? 4 : 3;
  if (rows.length < p + 3) return raw;
  // Normal equations, Gaussian elimination with partial pivoting.
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p + 1 }, (_, j) =>
    j < p ? rows.reduce((s, row) => s + row[i]! * row[j]!, 0) : rows.reduce((s, row, k) => s + row[i]! * ys[k]!, 0)));
  for (let c = 0; c < p; c++) {
    let piv = c;
    for (let i = c + 1; i < p; i++) if (Math.abs(A[i]![c]!) > Math.abs(A[piv]![c]!)) piv = i;
    [A[c], A[piv]] = [A[piv]!, A[c]!];
    if (Math.abs(A[c]![c]!) < 1e-12) return raw;
    for (let i = 0; i < p; i++) if (i !== c) {
      const f = A[i]![c]! / A[c]![c]!;
      for (let j = c; j <= p; j++) A[i]![j] = A[i]![j]! - f * A[c]![j]!;
    }
  }
  const beta = A.map((row, i) => row[p]! / row[i]!);
  const ssr = rows.reduce((s, row, k) => s + (ys[k]! - row.reduce((a, x, j) => a + x * beta[j]!, 0)) ** 2, 0);
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  return Math.sqrt(ssr / (rows.length - p)) / mean;
}

function protoFeatures(ch: Channel, beats: readonly number[]): { raw: number; r2: number; r3: number } {
  const ev = evidenceBeats(beats);
  const rb = refBeats(beats);
  const f = (fn: (x: readonly number[], lo: number, hi: number) => number) => Math.min(fn(ev, EV[0], EV[1]), fn(rb, REF[0], REF[1]));
  return {
    raw: f((b, lo, hi) => v(beatAmplitudeCov(ch.samples, b, lo, hi))),
    r2: f((b, lo, hi) => residualAmpCov(ch.samples, b, lo, hi, false)),
    r3: f((b, lo, hi) => residualAmpCov(ch.samples, b, lo, hi, true)),
  };
}

/** Compare raw and RR-residual amplitude CoV: real dev alibis vs trusted Onset-30 s ghosts. */
async function proto(): Promise<void> {
  const records = loadDevRecords();
  assertDevOnly(records);
  const { decide, checkTrust, cleanup } = await loadDecideWithOverrides({ AMP_MIN_COV: 0, SHAPE_MIN_VAR: 0 });
  console.log("## Real dev alibis (floors off)\n\n| Record | Channel | Role | raw | resid2 | resid3 |\n|---|---|---|---:|---:|---:|");
  const real: Array<{ role: Role; raw: number; r2: number; r3: number; id: string }> = [];
  for (const rec of records) {
    for (const r of decide(rec).explanation.channelReports) {
      if (!(r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC)) continue;
      const ch = rec.channels.find((c) => c.name === r.name)!;
      const f = protoFeatures(ch, detectBeats(ch));
      real.push({ role: r.role, ...f, id: `${rec.recordId} ${r.name}` });
    }
  }
  for (const x of real.sort((a, b) => a.r2 - b.r2)) console.log(`| ${x.id} | | ${x.role} | ${x.raw.toFixed(4)} | ${x.r2.toFixed(4)} | ${x.r3.toFixed(4)} |`);
  const step = Number(process.argv[process.argv.indexOf("--proto") + 1]) || 10;
  console.log(`\n## Trusted ghosts (floors off), rates 30-200 step ${step}, jitter 0-0.2 step 0.02, seeds 1-4, start 0 and 14\n`);
  console.log("| Role | Start | Trusted | max raw | max resid2 | at | max resid3 | at |\n|---|---:|---:|---:|---:|---|---:|---|");
  for (const role of ROLES) {
    const hosts = records.filter((r) => r.channels.some((c) => c.role === role)).slice(0, 3);
    for (const start of [0, 14]) {
      let n = 0, mRaw = -1, m2 = -1, m3 = -1, at2 = "", at3 = "";
      for (const rec of hosts) {
        const name = rec.channels.find((c) => c.role === role)!.name;
        for (let rate = 30; rate <= 200; rate += step) for (let j = 0; j <= 20; j += 2) for (let seed = 1; seed <= 4; seed++) {
          const p = ghostPulse(rec, name, start, 1, seed, { rateBpm: rate, jitter: j / 100 });
          const ch = p.channels.find((c) => c.name === name)!;
          const beats = detectBeats(ch);
          if (!checkTrust(ch, beats).trusted) continue;
          n++;
          const f = protoFeatures(ch, beats);
          const at = `${rec.recordId} ${rate}bpm j${j / 100} seed${seed}`;
          mRaw = Math.max(mRaw, f.raw);
          if (f.r2 > m2) [m2, at2] = [f.r2, at];
          if (f.r3 > m3) [m3, at3] = [f.r3, at];
        }
      }
      console.log(`| ${role} | ${start} | ${n} | ${mRaw.toFixed(4)} | ${m2.toFixed(4)} | ${at2} | ${m3.toFixed(4)} | ${at3} |`);
    }
  }
  cleanup();
}

void main();

/** Superposition residual, min over Evidence_Window and Reference_Segment (check 6 re-runs check 5 there). */
function residualFeature(ch: Channel, beats: readonly number[]): number {
  const s = [...beats].sort((a, b) => a - b);
  return Math.min(v(templateResidualRatio(ch.samples, s, EV[0], EV[1])), v(templateResidualRatio(ch.samples, s, REF[0], REF[1])));
}

/**
 * --superpos [--quick] [--jobs J]: trade-off for TEMPLATE_MIN_RESIDUAL. Runs with the
 * floor at 0 (other thresholds as committed). Adding the floor only adds a failure
 * condition, so a channel trusted at floor 0 stays trusted at floor F exactly when its
 * residual feature is >= F. Reports real dev alibi residuals, ghost residuals by role
 * and start, and per candidate floor: dev false alarms caught, P1-relevant ghosts (on
 * dev true alarms, creating an alibi, no silent witness), P2-relevant ghosts by start.
 * --jobs J shards the dev records over J child processes (each loads dev records only).
 */
type SpAlibi = { recordId: string; name: string; role: Role; res: number };
type SpGhost = { role: Role; start: number; jitter: number; rate: number; res: number; p1: boolean; p2: boolean; at: string };
type SpData = { records: number; tried: number; alibis: SpAlibi[]; falseAlarms: Array<{ id: string; vetoed: boolean }>; ghosts: SpGhost[] };

async function superposCollect(quick: boolean, shard: [number, number] | null): Promise<SpData> {
  let records = loadDevRecords();
  assertDevOnly(records);
  if (shard) records = records.filter((_, i) => i % shard[1] === shard[0]);
  const { decide, checkTrust, cleanup } = await loadDecideWithOverrides({ TEMPLATE_MIN_RESIDUAL: 0 });
  const alibis: SpAlibi[] = [];
  const falseAlarms: SpData["falseAlarms"] = [];
  const cleanReports = new Map<string, ReturnType<typeof decide>["explanation"]["channelReports"]>();
  for (const rec of records) {
    const reps = decide(rec).explanation.channelReports;
    cleanReports.set(rec.recordId, reps);
    if (!rec.label) falseAlarms.push({ id: rec.recordId, vetoed: reps.some((r) => r.silentWitness) });
    for (const r of reps) {
      if (!(r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC)) continue;
      const ch = rec.channels.find((c) => c.name === r.name)!;
      alibis.push({ recordId: rec.recordId, name: r.name, role: r.role, res: residualFeature(ch, detectBeats(ch)) });
    }
  }
  const rates = quick ? [50, 90, 120, 150, 180, 200] : Array.from({ length: 18 }, (_, i) => 30 + 10 * i);
  const jitters = quick ? [0.05, 0.1, 0.15, 0.2] : [0, 0.05, 0.1, 0.15, 0.2];
  const starts = [0, 14, 22];
  const seeds = quick ? [5] : [5, 2015];
  const ghosts: SpGhost[] = [];
  let tried = 0;
  for (const rec of records) {
    const clean = cleanReports.get(rec.recordId)!;
    for (const [idx, ch0] of rec.channels.entries()) {
      for (const rate of rates) for (const jitter of jitters) for (const start of starts) for (const seed of seeds) {
        tried++;
        const p = ghostPulse(rec, ch0.name, start, 1, seed, { rateBpm: rate, jitter });
        const ch = p.channels[idx]!;
        const beats = detectBeats(ch);
        const tr = checkTrust(ch, beats);
        if (!tr.trusted || longestGapSec(beats) >= SPEC.GAP_LIMIT_SEC) continue;
        const cleanAlibi = clean[idx]!.trusted && clean[idx]!.longestGapSec < SPEC.GAP_LIMIT_SEC;
        const otherSilent = clean.some((r, j) => j !== idx && r.silentWitness);
        ghosts.push({
          role: ch.role, start, jitter, rate, res: residualFeature(ch, beats),
          p1: rec.label && !otherSilent, p2: !cleanAlibi,
          at: `${rec.recordId} ${ch.name} ${rate}bpm j${jitter} s${start} seed${seed}`,
        });
      }
    }
  }
  cleanup();
  return { records: records.length, tried, alibis, falseAlarms, ghosts };
}

async function superpos(): Promise<void> {
  const args = process.argv;
  const quick = args.includes("--quick");
  const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  const shardArg = opt("--shard");
  if (shardArg) {
    const [k, n] = shardArg.split("/").map(Number) as [number, number];
    writeFileSync(opt("--out")!, JSON.stringify(await superposCollect(quick, [k, n])));
    return;
  }
  const jobs = Number(opt("--jobs") ?? "1");
  let data: SpData;
  if (jobs > 1) {
    const dir = mkdtempSync(join(tmpdir(), "banshee-sp-"));
    await Promise.all(Array.from({ length: jobs }, (_, k) => new Promise<void>((res, rej) => {
      const child = spawn(process.execPath, [...process.execArgv, args[1]!, "--superpos", ...(quick ? ["--quick"] : []), "--shard", `${k}/${jobs}`, "--out", join(dir, `${k}.json`)], { stdio: "inherit" });
      child.on("exit", (code) => (code === 0 ? res() : rej(new Error(`shard ${k} exited ${code}`))));
    })));
    const parts = Array.from({ length: jobs }, (_, k) => JSON.parse(readFileSync(join(dir, `${k}.json`), "utf8")) as SpData);
    rmSync(dir, { recursive: true, force: true });
    data = parts.reduce((a, b) => ({ records: a.records + b.records, tried: a.tried + b.tried, alibis: [...a.alibis, ...b.alibis], falseAlarms: [...a.falseAlarms, ...b.falseAlarms], ghosts: [...a.ghosts, ...b.ghosts] }));
  } else data = await superposCollect(quick, null);
  const { alibis, falseAlarms, ghosts } = data;
  const caught = (f: number) =>
    falseAlarms.filter(({ id, vetoed }) => !vetoed && alibis.some((x) => x.recordId === id && x.res >= f)).length;
  const starts = [0, 14, 22];
  const f5 = (x: number) => (x < 0 ? "null" : x.toFixed(5));
  console.log(`Dev records ${data.records}; false alarms ${falseAlarms.length}; ghosts tried ${data.tried}; covering ghosts trusted at floor 0: ${ghosts.length}\n`);
  console.log("## Lowest real dev alibi residuals\n\n| Record | Channel | Role | residual |\n|---|---|---|---:|");
  for (const a of [...alibis].sort((x, y) => x.res - y.res).slice(0, 15)) console.log(`| ${a.recordId} | ${a.name} | ${a.role} | ${f5(a.res)} |`);
  console.log("\n## Trusted covering ghosts at floor 0: max residual by role and start\n\n| Role | Start s | Ghosts | max residual | at |\n|---|---:|---:|---:|---|");
  for (const role of ROLES) for (const s of starts) {
    const gs = ghosts.filter((g) => g.role === role && g.start === s);
    if (!gs.length) continue;
    const w = gs.reduce((a, b) => (b.res > a.res ? b : a));
    console.log(`| ${role} | ${s} | ${gs.length} | ${f5(w.res)} | ${w.at} |`);
  }
  const F = [0, 0.0003, 0.0005, 0.0008, 0.001, 0.0015, 0.002, 0.0025, 0.003, 0.004, 0.005, 0.01, 0.02];
  console.log("\n## Trade-off\n\n| TEMPLATE_MIN_RESIDUAL | Dev false alarms caught (of 70) | P1-relevant ghosts | P2 ghosts start 0 | start 14 | start 22 |\n|---:|---:|---:|---:|---:|---:|");
  for (const f of F) {
    const left = ghosts.filter((g) => g.res >= f);
    const p2 = (s: number) => left.filter((g) => g.p2 && g.start === s).length;
    console.log(`| ${f} | ${caught(f)} | ${left.filter((g) => g.p1).length} | ${p2(0)} | ${p2(14)} | ${p2(22)} |`);
  }
}
