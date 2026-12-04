// Reasoning_Step (guided-experience Req 8, 5.2-5.7). One row per Channel_Report
// in Explanation order: the sensor by Plain_Term with its Technical_Term, its
// Sensor_Status, the plain failed-check phrase, beats found, heart rate and
// longest gap. The Alibi_Channel row is marked as the proof Banshee relied on.
// Ends with the deciding rule in one sentence, the rule id as a secondary term.
// Every value is the Channel_Report's own field, rounded as displayed.

import type { ChannelReport, Explanation } from "../../engine/index";
import { t } from "../../strings";
import { selectAlibi } from "../alibiChannel";
import {
  failedCheckPhrase,
  formatBpm,
  formatSec,
  ruleDefinition,
  ruleSentence,
  sensorStatus,
} from "../plainText";
import { TermChip, VocabChip } from "../TermChip";
import { roleTerm, sensorName } from "../vocabulary";
import { StatusIcon } from "./InvestigationStep";

export interface ReasoningStepProps {
  explanation: Explanation;
}

/** The displayed values of one row, exactly as rendered (exported for tests). */
export interface ReasoningRow {
  readonly name: string;
  readonly sensor: string;
  readonly status: string;
  readonly problem: string | null;
  readonly beats: string;
  readonly hr: string;
  readonly gap: string;
  readonly proof: boolean;
}

export function reasoningRows(explanation: Explanation): ReasoningRow[] {
  const alibi = selectAlibi(explanation);
  return explanation.channelReports.map((r: ChannelReport) => ({
    name: r.name,
    sensor: sensorName(r, explanation.channelReports).plain,
    status: sensorStatus(r).term.plain,
    problem: failedCheckPhrase(r.failedCheck),
    beats: String(r.beatsFound),
    hr:
      r.heartRateBpm === null
        ? t("guided.reasoning.noValue")
        : t("guided.reasoning.hrValue", { bpm: formatBpm(r.heartRateBpm) }),
    gap: t("guided.reasoning.gapValue", { sec: formatSec(r.longestGapSec) }),
    proof: alibi !== null && alibi.name === r.name,
  }));
}

export function ReasoningStep({ explanation }: ReasoningStepProps) {
  const rows = reasoningRows(explanation);
  const rule = ruleSentence(explanation);
  return (
    <section className="reasoning" aria-labelledby="reasoning-title">
      <h2 id="reasoning-title" className="reasoning-title">
        {t("guided.reasoning.title")}
      </h2>
      <ol className="reasoning-list" aria-label={t("guided.reasoning.list")}>
        {explanation.channelReports.map((r, i) => {
          const row = rows[i]!;
          const status = sensorStatus(r);
          return (
            <li key={r.name} className="reasoning-row" data-status={status.kind} data-proof={row.proof || undefined}>
              <StatusIcon kind={status.kind} />
              <div className="reasoning-row-body">
                <div className="reasoning-row-head">
                  <VocabChip term={roleTerm(r.role)} plain={row.sensor} className="reasoning-sensor" />
                  {row.proof ? (
                    <span className="reasoning-proof">
                      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                        <path d="M8 1.5l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.2l-4 2.3 1-4.4-3.4-3 4.5-.5z" fill="currentColor" />
                      </svg>
                      {t("guided.reasoning.proofMarker")}
                    </span>
                  ) : null}
                </div>
                <p className="reasoning-status">
                  <VocabChip term={status.term} />
                  {row.problem === null ? null : (
                    <span className="reasoning-problem">
                      <span className="guided-sr-only">{t("guided.reasoning.problem")}: </span>
                      {row.problem}
                    </span>
                  )}
                </p>
                <dl className="reasoning-nums">
                  <div>
                    <dt>{t("guided.reasoning.beats")}</dt>
                    <dd>{row.beats}</dd>
                  </div>
                  <div>
                    <dt>{t("guided.reasoning.hr")}</dt>
                    <dd>{row.hr}</dd>
                  </div>
                  <div>
                    <dt>{t("guided.reasoning.gap")}</dt>
                    <dd>{row.gap}</dd>
                  </div>
                </dl>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="reasoning-rule">
        <span className="reasoning-rule-text">{rule.text}</span>
        <TermChip plain={null} tech={rule.ruleId} definition={ruleDefinition(explanation)} />
      </p>
    </section>
  );
}
