// Dev-only diagnostic for task 10.3: RR CoV that check 5 sees for a jitter-0 ghost pulse.
// Applies ghostPulse (jitter 0) to every channel of every dev record over a grid of
// rates, start times and seeds, and reports the detected Evidence_Window RR CoV
// distribution, per rate. `npx tsx scripts/diag-ghost.ts`
import { detectBeats } from "../src/engine/beats";
import { evidenceBeats } from "../src/engine/report";
import { checkTrust } from "../src/engine/trust";
import { ghostPulse } from "../src/engine/possess";
import { loadDevRecords } from "./lib/loadRecords";
import { assertDevOnly } from "./tune";

const records = loadDevRecords();
assertDevOnly(records);

function cov(b: number[]): number {
  const rr: number[] = [];
  for (let i = 1; i < b.length; i++) rr.push(b[i]! - b[i - 1]!);
  if (rr.length === 0) return NaN;
  const m = rr.reduce((a, c) => a + c, 0) / rr.length;
  return Math.sqrt(rr.reduce((a, c) => a + (c - m) ** 2, 0) / rr.length) / m;
}

const rates = [30, 40, 50, 60, 70, 80, 90, 100, 113, 127, 140, 150, 163, 175, 187, 199, 200];
const starts = [0, 14, 22];
const seeds = [1, 2015, 77];
const strengths = [1, 0.3];
// "Clean" ghosts: the detector found exactly the ghost's beats in the Evidence_Window
// (count matches, every RR within 2 samples of the period). These are the ones whose
// regularity check 5 must catch; the others fail for detector reasons.
const cleanCovs: number[] = [];
const trustedByStart: Record<string, number> = {};
const trustedExamples: string[] = [];
const fails: Record<string, number> = {};
for (const rate of rates) {
  let maxClean = 0;
  const period = 60 / rate;
  for (const rec of records) for (const ch of rec.channels) for (const s of starts) for (const seed of seeds) for (const k of strengths) {
    const p = ghostPulse(rec, ch.name, s, k, seed, { rateBpm: rate, jitter: 0 });
    const pc = p.channels.find((c) => c.name === ch.name)!;
    const beats = detectBeats(pc);
    const ev = evidenceBeats(beats);
    const c = cov(ev);
    const t = checkTrust(pc, beats);
    const key = `start${s}:${t.failedCheck === null ? "TRUSTED" : t.failedCheck}`;
    fails[key] = (fails[key] ?? 0) + 1;
    if (t.failedCheck === null) {
      trustedByStart[s] = (trustedByStart[s] ?? 0) + 1;
      if (trustedExamples.length < 15) trustedExamples.push(`${rec.recordId} ${ch.name} rate ${rate} start ${s} seed ${seed} k ${k} cov ${c.toFixed(5)}`);
    }
    let clean = ev.length >= 3;
    for (let i = 1; clean && i < ev.length; i++) if (Math.abs(ev[i]! - ev[i - 1]! - period) > 2 / 125) clean = false;
    if (clean && Number.isFinite(c)) {
      cleanCovs.push(c);
      if (c > maxClean) maxClean = c;
    }
  }
  console.log(`rate ${rate}: max RR CoV of cleanly detected ghosts ${maxClean.toFixed(5)}`);
}
cleanCovs.sort((a, b) => a - b);
const q = (p: number) => cleanCovs[Math.floor(p * (cleanCovs.length - 1))]!.toFixed(5);
console.log(`clean ghosts: n ${cleanCovs.length}, median ${q(0.5)}, p99 ${q(0.99)}, p99.9 ${q(0.999)}, max ${q(1)}`);
console.log("trusted by start:", trustedByStart);
console.log("trusted examples:\n" + trustedExamples.join("\n"));
console.log("first failed check counts:", fails);
