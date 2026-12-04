// Expert_Reveal (guided-experience Req 12). A separate control, offered only
// after the Verdict_Headline, opens a separate panel with the experts' finding
// (the manifest Label) and whether Banshee's clean verdict agrees with it.
// The Label is read only here, only when the panel is open, and never reaches
// the engine: the verdict was computed answer-blind before this mounts.

import type { Verdict } from "../../engine/index";
import { t } from "../../strings";
import { expertReveal } from "../plainText";
import { TermChip } from "../TermChip";
import { term } from "../vocabulary";

export const EXPERT_PANEL_ID = "guided-expert-panel";

export interface ExpertRevealButtonProps {
  open: boolean;
  onToggle: () => void;
}

/** "What did the experts say?" (Req 12.2). */
export function ExpertRevealButton({ open, onToggle }: ExpertRevealButtonProps) {
  return (
    <button
      type="button"
      className="btn-secondary expert-reveal-btn"
      aria-expanded={open}
      aria-controls={open ? EXPERT_PANEL_ID : undefined}
      onClick={onToggle}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M2 3h9l3 3v7H2z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M5 7h6M5 10h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {t("guided.expert.button")}
    </button>
  );
}

export interface ExpertRevealPanelProps {
  /** Manifest Label of the Story_Case: true = asystole. */
  label: boolean;
  /** Clean engine Verdict for the Story_Case. */
  cleanVerdict: Verdict;
}

/** The experts' finding, structurally and visually apart from the verdict (Req 12.3-12.5). */
export function ExpertRevealPanel({ label, cleanVerdict }: ExpertRevealPanelProps) {
  const r = expertReveal(label, cleanVerdict);
  return (
    <aside id={EXPERT_PANEL_ID} className="expert-reveal" aria-labelledby="expert-reveal-title">
      <h2 id="expert-reveal-title" className="expert-reveal-title">
        {t("guided.expert.title")}
      </h2>
      <p className="expert-reveal-finding">
        {r.finding}
        <TermChip plain={null} tech={r.tech} definition={term("asystole").def} />
      </p>
      <p className="expert-reveal-agreement" data-agrees={r.agrees}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          {r.agrees ? (
            <path d="M3 8.5l3 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M3 6h10M3 10h10M11 3L5 13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          )}
        </svg>
        {r.agreement}
      </p>
    </aside>
  );
}
