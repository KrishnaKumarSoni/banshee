// Data_Check_CLI (Req 12.1-12.3): `npm run datacheck`.
//
// Runs the detectors and trust checks on every true alarm on clean data and
// prints, per record and channel, what each witness shows, then Banshee's
// verdict and deciding rule. Output is Markdown and deterministic.
//
// Labels are used here only to select the true alarms. The engine never sees
// them: decide() receives an EngineInput of { recordId, channels } only (P5).
//
// Exit code: 1 if any true alarm is SUPPRESSed on clean data, else 0.

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decide, DISPLAY_LABELS } from "../src/engine/decision";
import type { ChannelReport, EngineInput, ProcessedRecord, Verdict } from "../src/engine/types";
import { loadRecords } from "./lib/loadRecords";

export const DISCLAIMER =
  "Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only.";

export interface DataCheckRow {
  recordId: string;
  split: string;
  verdict: Verdict;
  ruleId: string;
  ruleText: string;
  channelReports: ChannelReport[];
}

export interface DataCheckResult {
  rows: DataCheckRow[];
  suppressed: string[];
  markdown: string;
}

/** Escape a value for a Markdown table cell. */
const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

const fmtHr = (hr: number | null): string => (hr === null ? "n/a" : hr.toFixed(1));

function failedCheckText(r: ChannelReport): string {
  if (r.trusted) return "none";
  const base =
    r.failedCheck !== null ? `${r.failedCheck}: ${r.failedCheckName ?? "unnamed"}` : "analysis error";
  return r.failureDetail ? `${base} (${r.failureDetail})` : base;
}

function channelTable(reports: ChannelReport[]): string[] {
  const lines = [
    "| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |",
    "|---|---|---|---|---:|---:|---:|---|",
  ];
  for (const r of reports) {
    lines.push(
      `| ${cell(r.name)} | ${r.role} | ${r.trusted ? "trusted" : "untrusted"} | ${cell(failedCheckText(r))} | ` +
        `${r.beatsFound} | ${fmtHr(r.heartRateBpm)} | ${r.longestGapSec.toFixed(2)} | ${r.silentWitness ? "yes" : "no"} |`,
    );
  }
  return lines;
}

/** Pure: evaluate the given true-alarm records and build the Markdown report. */
export function runDataCheck(records: readonly ProcessedRecord[]): DataCheckResult {
  const trueAlarms = records
    .filter((r) => r.label === true)
    .slice()
    .sort((a, b) => (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0));

  const rows: DataCheckRow[] = trueAlarms.map((rec) => {
    // Only recordId and channels reach the engine.
    const input: EngineInput = { recordId: rec.recordId, channels: rec.channels };
    const { verdict, explanation } = decide(input);
    return {
      recordId: rec.recordId,
      split: rec.split,
      verdict,
      ruleId: explanation.rule.id,
      ruleText: explanation.rule.text,
      channelReports: explanation.channelReports,
    };
  });

  const suppressed = rows.filter((r) => r.verdict === "SUPPRESS").map((r) => r.recordId);
  const n = rows.length;
  const nDev = rows.filter((r) => r.split === "dev").length;
  const nTest = n - nDev;

  const out: string[] = [];
  out.push("# Banshee data check: true alarms on clean data");
  out.push("");
  out.push(`_${DISCLAIMER}_`);
  out.push("");
  out.push(
    `True alarms checked: ${n} (dev ${nDev}, test ${nTest}). Untuned engine thresholds; no tuning was done for this check.`,
  );
  out.push("");

  out.push("## Per-record witness reports");
  for (const row of rows) {
    out.push("");
    out.push(`### ${row.recordId} (${row.split})`);
    out.push("");
    out.push(...channelTable(row.channelReports));
    out.push("");
    out.push(`- Verdict: **${row.verdict}**: ${DISPLAY_LABELS[row.verdict]}`);
    out.push(`- Rule: \`${row.ruleId}\`: ${row.ruleText}`);
  }

  out.push("");
  out.push("## Summary");
  out.push("");
  out.push("| Record | Split | Verdict | Rule |");
  out.push("|---|---|---|---|");
  for (const row of rows) {
    out.push(`| ${row.recordId} | ${row.split} | ${row.verdict} | ${row.ruleId} |`);
  }
  out.push("");

  const ruleCounts = new Map<string, number>();
  for (const row of rows) ruleCounts.set(row.ruleId, (ruleCounts.get(row.ruleId) ?? 0) + 1);
  out.push("| Rule | True alarms |");
  out.push("|---|---:|");
  for (const [id, count] of [...ruleCounts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    out.push(`| ${id} | ${count} |`);
  }
  out.push("");

  if (suppressed.length > 0) {
    out.push("## TRUE ALARMS SUPPRESSED");
    out.push("");
    for (const id of suppressed) {
      const row = rows.find((r) => r.recordId === id)!;
      out.push(`- ${id} (${row.split}): rule \`${row.ruleId}\``);
    }
    out.push("");
  }
  out.push(`**${suppressed.length} of ${n} true alarms suppressed on clean data.**`);
  out.push("");
  out.push(`_${DISCLAIMER}_`);

  return { rows, suppressed, markdown: out.join("\n") + "\n" };
}

function main(): number {
  const result = runDataCheck(loadRecords("all"));
  process.stdout.write(result.markdown);
  return result.suppressed.length > 0 ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main();
}
