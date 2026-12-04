// Measures Horde_Runner speed in Node: batch times at the default batch size and
// wall time for an N-attack run over all records. Usage: tsx scripts/time-horde.ts [N]
import { DEFAULT_HORDE_BATCH_SIZE, runHorde } from "../src/engine/horde";
import { loadRecords } from "./lib/loadRecords";

const budget = Number(process.argv[2] ?? 1000);
const records = loadRecords("all").map((record) => ({ record, label: record.label }));
const batchMs: number[] = [];
let last = performance.now();
const t0 = last;
const result = await runHorde({
  records, budget, seed: 2026,
  onBatch: () => { const now = performance.now(); batchMs.push(now - last); last = now; },
});
const wall = (performance.now() - t0) / 1000;
const sorted = batchMs.slice().sort((a, b) => a - b);
const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!.toFixed(1);
console.log(`records ${records.length}, budget ${budget}, default batch ${DEFAULT_HORDE_BATCH_SIZE}`);
console.log(`wall ${wall.toFixed(1)} s, ${(result.attacksTried / wall).toFixed(1)} attacks/s`);
console.log(`batch ms (incl. yield): median ${q(0.5)}, p90 ${q(0.9)}, p99 ${q(0.99)}, max ${q(1)}`);
console.log(`per family ${JSON.stringify(result.perFamily)}`);
console.log(result.summary);
for (const c of result.counterexamples) console.log(JSON.stringify(c));
