// Dev-only diagnostic for task 10.3: per-channel trust details for checks 5 and 6.
// `npx tsx scripts/diag-trust.ts` — loads ONLY dev records (asserted).
import { detectBeats } from "../src/engine/beats";
import { checkTrust } from "../src/engine/trust";
import { evidenceBeats } from "../src/engine/report";
import { loadDevRecords } from "./lib/loadRecords";
import { assertDevOnly } from "./tune";

const records = loadDevRecords();
assertDevOnly(records);

function cov(beats: number[]): number {
  const rr: number[] = [];
  for (let i = 1; i < beats.length; i++) rr.push(beats[i]! - beats[i - 1]!);
  if (rr.length === 0) return NaN;
  const m = rr.reduce((a, b) => a + b, 0) / rr.length;
  return Math.sqrt(rr.reduce((a, b) => a + (b - m) ** 2, 0) / rr.length) / m;
}

const rows: string[] = [];
const covs: { role: string; cov: number; label: boolean; check: number | null }[] = [];
for (const rec of records) {
  for (const ch of rec.channels) {
    const beats = detectBeats(ch);
    const t = checkTrust(ch, beats);
    const ev = evidenceBeats(beats);
    const c = cov(ev);
    if (t.failedCheck === null || t.failedCheck >= 4) covs.push({ role: ch.role, cov: c, label: rec.label, check: t.failedCheck });
    if (t.failedCheck === 5 || t.failedCheck === 6) {
      rows.push(`${rec.recordId}\t${rec.label ? "TRUE" : "false"}\t${ch.name}\t${ch.role}\tcheck ${t.failedCheck}\tevBeats ${ev.length}\tRRcov ${c.toFixed(4)}\t${t.detail}`);
    }
  }
}
console.log(rows.join("\n"));
console.log("\nRR CoV of channels reaching check 4+ (role, cov, label, failedCheck), sorted:");
for (const r of covs.sort((a, b) => a.cov - b.cov)) console.log(`${r.role}\t${r.cov.toFixed(4)}\t${r.label}\t${r.check}`);
