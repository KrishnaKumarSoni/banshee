import { useEffect, useRef } from "react";
import type { AnalysisResult } from "../data/analysis";
import { engineErrorTitle } from "../data/analysis";
import { t } from "../strings";
import { VerdictBanner } from "./VerdictBanner";
import { WitnessCard } from "./WitnessCard";

export interface AlibiReportProps {
  recordId: string;
  /** Expert_Label from the manifest (display only), or null when unknown. */
  label: boolean | null;
  /** Engine result, or null before the alarm fires. */
  result: AnalysisResult | null;
  /** Number of witness statements shown, in Explanation order. */
  revealCount: number;
  showRule: boolean;
  showVerdict: boolean;
  className?: string;
}

/**
 * The Alibi_Report, laid out as a case file (Req 4.7): case number, witness
 * statements in Explanation order, deciding rule, verdict, Expert_Label.
 * Everything shown comes from the engine result; this component decides nothing.
 */
export function AlibiReport({ recordId, label, result, revealCount, showRule, showVerdict, className }: AlibiReportProps) {
  const reports = result?.ok ? result.explanation.channelReports : [];
  const shown = Math.max(0, Math.min(reports.length, Math.floor(revealCount)));
  const questioning = result?.ok === true && shown < reports.length;

  // When the case file scrolls internally (1440x900, 1280x720), keep the newest
  // statement, rule or verdict in view as it is revealed. Scrolls only this
  // container, never the page.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || el.scrollHeight <= el.clientHeight || typeof el.scrollTo !== "function") return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [shown, showRule, showVerdict]);

  return (
    <section className={["case-file", "panel", className].filter(Boolean).join(" ")} aria-label={t("report.title")}>
      <header className="case-head">
        <span className="dossier-heading">{t("report.title")}</span>
        <h2 className="case-number num">{t("report.caseNumber", { id: recordId })}</h2>
      </header>

      <div className="case-body" ref={bodyRef}>
        {result === null && <p className="case-note">{t("report.awaiting")}</p>}

        {result !== null && !result.ok && (
          <div className="case-error" role="alert">
            <p className="case-error-title">{engineErrorTitle()}</p>
            <p className="case-error-detail">{result.message}</p>
          </div>
        )}

        {result?.ok && (
          <>
            <section className="case-section" aria-label={t("report.witnesses")}>
              <h3 className="dossier-heading">{t("report.witnesses")}</h3>
              <ol className="case-witnesses">
                {reports.slice(0, shown).map((r, i) => (
                  <li key={`${r.name}-${i}`} className="case-reveal">
                    <WitnessCard report={r} index={i + 1} />
                  </li>
                ))}
              </ol>
              {questioning && (
                <p className="case-note" aria-live="polite">
                  {t("report.questioning")}
                </p>
              )}
            </section>

            {showRule && (
              <section className="case-section case-reveal" aria-label={t("report.rule")}>
                <h3 className="dossier-heading">{t("report.rule")}</h3>
                <p className="case-rule-text">{result.explanation.rule.text}</p>
                <p className="case-rule-id num">{t("report.ruleId", { id: result.explanation.rule.id })}</p>
              </section>
            )}

            {showVerdict && (
              <section className="case-section case-reveal" aria-label={t("report.verdict")}>
                <h3 className="dossier-heading">{t("report.verdict")}</h3>
                <VerdictBanner verdict={result.verdict} />
              </section>
            )}
          </>
        )}
      </div>

      {/* The expert label is the answer key: reveal it only with the verdict, never before (demo suspense). */}
      {label !== null && showVerdict && (
        <footer className="case-label case-reveal">{t(label ? "label.expertTrue" : "label.expertFalse")}</footer>
      )}
    </section>
  );
}
