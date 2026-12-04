// Problem_Step: the landing view (guided-experience Req 1.1, 1.2, 1.6, 2.5,
// 21.5; Amendment A2.1, A2.5, A4.1). Wordmark, one problem sentence with the
// runtime Problem_Statistic, the provenance of the Selected_Record, and exactly
// one primary control, "Check this alarm".

import { useEffect, useRef, type ReactNode } from "react";
import type { ProcessedRecord } from "../../engine/index";
import type { GuidedCaseStatus } from "../../state";
import { t } from "../../strings";
import type { ProblemStatistic } from "../plainText";
import { sensorName } from "../vocabulary";

export interface ProblemStepProps {
  /** Null while manifest.json is loading. */
  statistic: ProblemStatistic | null;
  caseStatus: GuidedCaseStatus;
  /** Plain error text when caseStatus is "error". */
  caseMessage: string | null;
  /** The Selected_Record once loaded; null while loading or unavailable. */
  record: Pick<ProcessedRecord, "recordId" | "channels"> | null;
  /** Must call audio unlock() synchronously, inside the click gesture (Req 1.3, A4.2). */
  onPlay: () => void;
  /** "Choose a recording" and "Random recording", at the end of the provenance row (A2.2, A2.3). */
  picker?: ReactNode;
}

// Decorative trace: a few heartbeats, then the line goes flat. Static geometry.
const W = 960;
const H = 96;
const Y = 60;
function beat(x: number): string {
  return `L${x} ${Y} Q${x + 7} ${Y - 5} ${x + 14} ${Y} L${x + 21} ${Y} L${x + 24} ${Y + 7} L${x + 29} ${Y - 46} L${x + 34} ${Y + 12} L${x + 38} ${Y} L${x + 48} ${Y} Q${x + 57} ${Y - 12} ${x + 66} ${Y}`;
}
const TRACE = (() => {
  const parts = [`M0 ${Y}`];
  for (let x = 30; x + 66 <= 420; x += 100) parts.push(beat(x));
  parts.push(`L${W} ${Y}`);
  return parts.join(" ");
})();

const STATUS_ID = "problem-status";

export function ProblemStep({ statistic, caseStatus, caseMessage, record, onPlay, picker }: ProblemStepProps) {
  const playRef = useRef<HTMLButtonElement>(null);
  const ready = caseStatus === "ready";

  // The step needs an action: move focus to Play once it is usable (Req 16.2),
  // unless the viewer is already using a control (e.g. the Recording_Picker).
  useEffect(() => {
    const active = document.activeElement;
    if (ready && (active === null || active === document.body)) playRef.current?.focus();
  }, [ready]);

  const status =
    caseStatus === "verifying"
      ? statistic === null
        ? t("guided.loading")
        : t("guided.verifying")
      : caseStatus === "unavailable"
        ? t("guided.unavailable.default")
        : caseStatus === "error"
          ? (caseMessage ?? t("guided.unavailable.default"))
          : null;

  return (
    <section className="problem" aria-labelledby="problem-wordmark">
      <h1 id="problem-wordmark" className="wordmark problem-wordmark">
        {t("brand.wordmark")}
      </h1>

      <div className="problem-trace" aria-hidden="true">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="problem-trace-svg">
          <path className="problem-trace-glow" d={TRACE} />
          <path className="problem-trace-line" d={TRACE} />
        </svg>
      </div>

      <p className="problem-sentence" data-ready={statistic !== null}>
        {statistic?.text ?? "\u00a0"}
      </p>

      <Provenance record={record} pending={caseStatus === "verifying"} picker={picker ?? null} />

      <div className="problem-actions">
        <button
          ref={playRef}
          type="button"
          className="btn-play"
          disabled={!ready}
          aria-describedby={ready ? undefined : STATUS_ID}
          onClick={onPlay}
        >
          <svg className="btn-play-icon" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
            <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
          </svg>
          {t("guided.play")}
        </button>
        <div id={STATUS_ID} className="problem-status" role="status" data-kind={caseStatus}>
          {status === null ? null : (
            <>
              <p className="problem-status-text">{status}</p>
              {caseStatus === "verifying" ? (
                <p className="problem-status-reason">{t("guided.playDisabledReason")}</p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Provenance of the Selected_Record (A2.1): record id, sensors by Plain_Term,
 * and the dataset source. The same markup for every record, the default
 * included (A2.5). Reads only `recordId` and `channels`: never label or split.
 * The row leaves room at its end for the "Choose a recording" control (task 7.1).
 */
function Provenance({
  record,
  pending,
  picker,
}: {
  record: ProblemStepProps["record"];
  pending: boolean;
  picker: ReactNode;
}) {
  if (record === null && !pending && picker === null) return null;
  // One element in every state, so the picker keeps focus while a newly chosen record loads.
  return (
    <section
      className="provenance"
      data-pending={record === null ? "true" : undefined}
      aria-labelledby={record === null ? undefined : "provenance-title"}
    >
      {record === null ? (
        <p className="provenance-pending" aria-hidden="true">
          {pending ? t("guided.provenance.pending") : "\u00a0"}
        </p>
      ) : (
        <div className="provenance-body">
          <h2 id="provenance-title" className="provenance-title">
            {t("guided.provenance.title")}
          </h2>
          <p className="provenance-record">{t("guided.provenance.record", { id: record.recordId })}</p>
          <ul className="provenance-chips" aria-label={t("guided.provenance.sensors")}>
            {record.channels.map((c) => (
              <li key={c.name} className="provenance-chip" data-role={c.role}>
                <span className="provenance-chip-swatch" aria-hidden="true" />
                {sensorName(c, record.channels).plain}
              </li>
            ))}
          </ul>
          <p className="provenance-source">{t("guided.provenance.source")}</p>
        </div>
      )}
      {picker}
    </section>
  );
}
