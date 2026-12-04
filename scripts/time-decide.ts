// Times `decide` on the 122 clean records and prints the median and p95 (ms).
//
//   npx tsx scripts/time-decide.ts [out.json] [--reps N]
//
// With out.json, it also writes every record's full decision (verdict and explanation)
// so two engine versions can be compared byte for byte:
//   cmp before.json after.json
// Each record is decided once untimed (warm-up), then N times (default 1) timed; the
// record's time is the median of its N runs.

import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { decide } from "../src/engine/decision";
import { loadRecords } from "./lib/loadRecords";

const args = process.argv.slice(2);
const repsAt = args.indexOf("--reps");
const reps = repsAt >= 0 ? Math.max(1, Number(args[repsAt + 1])) : 1;
const out = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--reps");

const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)]!;
};
const pct = (xs: number[], p: number) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]!;
};

const records = loadRecords("all");
const times: { id: string; ms: number }[] = [];
const decisions: Record<string, unknown> = {};
for (const rec of records) {
  decisions[rec.recordId] = decide(rec);
  const runs: number[] = [];
  for (let k = 0; k < reps; k++) {
    const t0 = performance.now();
    decide(rec);
    runs.push(performance.now() - t0);
  }
  times.push({ id: rec.recordId, ms: median(runs) });
}
const ms = times.map((t) => t.ms);
const slowest = times.slice().sort((a, b) => b.ms - a.ms).slice(0, 5);
console.log(
  `decide on ${records.length} clean records: median ${median(ms).toFixed(1)} ms, ` +
    `p95 ${pct(ms, 0.95).toFixed(1)} ms, max ${Math.max(...ms).toFixed(1)} ms`,
);
console.log("slowest:", slowest.map((t) => `${t.id} ${t.ms.toFixed(0)} ms`).join(", "));
if (out) {
  writeFileSync(out, JSON.stringify(decisions, null, 1));
  console.log(`decisions written to ${out}`);
}
