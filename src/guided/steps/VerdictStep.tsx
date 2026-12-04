// Verdict_Step (guided-experience Req 4, 5.6, 16.2). The Verdict_Headline is
// the largest text on screen; under it the Reason_Line and, as a smaller
// secondary label, the engine Display_Label. The state is carried by an icon
// and text as well as colour (Req 4.8). Everything shown is the engine's
// verdict, rule and reports, put into words by plainText.ts. The wail and the
// announcement are played by GuidedStory on arrival, not here.

import { useEffect, useRef } from "react";
import type { Explanation, Verdict } from "../../engine/index";
import { t } from "../../strings";
import { reasonLine, secondaryLabel, verdictHeadline } from "../plainText";
import { TermChip } from "../TermChip";
import { verdictTerm } from "../vocabulary";

export interface VerdictStepProps {
  verdict: Verdict;
  explanation: Explanation;
  /** Move focus to the headline when it mounts (arrival at the verdict, Req 16.2). */
  focusOnMount: boolean;
}

export function VerdictStep({ verdict, explanation, focusOnMount }: VerdictStepProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reason = reasonLine(explanation);
  const vt = verdictTerm(verdict);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
    // Only on mount: later re-renders (the reasoning step) keep focus where the user put it.
  }, []);

  return (
    <section className="verdict" data-verdict={verdict} aria-labelledby="verdict-title">
      <p className="verdict-kicker">{t("guided.verdict.title")}</p>
      <div className="verdict-head">
        <VerdictIcon verdict={verdict} />
        <h1 id="verdict-title" ref={headingRef} tabIndex={-1} className="verdict-headline" data-toggletip-avoid="">
          {verdictHeadline(verdict)}
        </h1>
      </div>
      <p className="verdict-reason" data-technical={reason.technicalDetail || undefined}>
        {reason.text}
      </p>
      <p className="verdict-label">
        <TermChip plain={null} tech={secondaryLabel(verdict)} definition={vt.def} />
      </p>
    </section>
  );
}

/**
 * Shape per verdict, so the state never rests on colour (Req 4.8): RETAIN is a
 * sounding bell with sound waves; SUPPRESS is a bell with a pause sign.
 */
function VerdictIcon({ verdict }: { verdict: Verdict }) {
  const label = t(verdict === "RETAIN" ? "guided.verdict.iconRetain" : "guided.verdict.iconSuppress");
  return (
    <svg className="verdict-icon" data-verdict={verdict} viewBox="0 0 48 48" role="img" aria-label={label}>
      <path
        d="M24 6c-7 0-12 5.5-12 12.5V28l-4 6h32l-4-6v-9.5C36 11.5 31 6 24 6z"
        fill={verdict === "RETAIN" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M19.5 38a4.5 4.5 0 009 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {verdict === "RETAIN" ? (
        <path
          d="M5 14a20 20 0 014-8M43 14a20 20 0 00-4-8"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      ) : (
        <path d="M21 15v10M27 15v10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      )}
    </svg>
  );
}
