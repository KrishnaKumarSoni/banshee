// Problem_Step: the first screen of the Guided_Story (guided-experience Req 1.1,
// 1.2, 1.6, 2.5, 21.5). Wordmark, one problem sentence with the runtime
// Problem_Statistic, and exactly one primary control, "Play the alarm".

import { useEffect, useRef } from "react";
import type { GuidedCaseStatus } from "../../state";
import { t } from "../../strings";
import type { ProblemStatistic } from "../plainText";

export interface ProblemStepProps {
  /** Null while manifest.json is loading. */
  statistic: ProblemStatistic | null;
  caseStatus: GuidedCaseStatus;
  /** Plain error text when caseStatus is "error". */
  caseMessage: string | null;
  /** Must call audio unlock() synchronously, inside the click gesture (Req 1.3). */
  onPlay: () => void;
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

export function ProblemStep({ statistic, caseStatus, caseMessage, onPlay }: ProblemStepProps) {
  const playRef = useRef<HTMLButtonElement>(null);
  const ready = caseStatus === "ready";

  // The step needs an action: move focus to Play once it is usable (Req 16.2).
  useEffect(() => {
    if (ready) playRef.current?.focus();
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
