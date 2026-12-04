// The post-verdict screen (guided-experience Req 3.6, 3.10, 4, 7.6, 8, 12).
// One layout for the Verdict_Step and the Reasoning_Step, so the headline
// stays put and keeps focus while the reasoning rows arrive:
//
//   ┌ verdict (headline, reason, Display_Label) ─┬ Replay · experts ┐
//   │                                            │ [Expert_Reveal]  │
//   ├ monitor at Onset, "Proof of heartbeat" ────┼ reasoning rows   ┤
//   └ (challenge slot, task 7) ──────────────────┴──────────────────┘
//
// At the Verdict_Step the headline is shown alone for STORY_TIMELINE.verdictHoldSec,
// then the story advances to the Reasoning_Step.

import { useEffect, useRef, type ReactNode } from "react";
import { MonitorCanvas, type PossessedSegment } from "../../components/MonitorCanvas";
import { ONSET_SEC, type ProcessedRecord, type Verdict, type Explanation } from "../../engine/index";
import { t } from "../../strings";
import { Annotations } from "../Annotations";
import type { Annotation } from "../annotationModel";
import { STORY_TIMELINE } from "../storyTimeline";
import { ExpertRevealButton, ExpertRevealPanel } from "./ExpertReveal";
import type { LiveTiming } from "../liveTiming";
import { ReasoningStep } from "./ReasoningStep";
import { TimingLine } from "./TimingLine";
import { VerdictStep } from "./VerdictStep";

export interface VerdictScreenProps {
  step: "verdict" | "reasoning";
  record: ProcessedRecord;
  beats: Readonly<Record<string, readonly number[]>>;
  verdict: Verdict;
  explanation: Explanation;
  annotations: readonly Annotation[];
  /** Canvas text alternative (Req 16.8). */
  altText: string;
  /** Manifest Label, passed only while the Expert_Reveal is open (Req 12.1). */
  expertLabel: boolean | null;
  expertOpen: boolean;
  onToggleExpert: () => void;
  onReplay: () => void;
  /** Verdict_Step → Reasoning_Step after the hold. */
  onAdvance: () => void;
  /** Challenge_Step controls (task 7). */
  challenge?: ReactNode;
  /** Live proof of analysis (Req A5); null when no measurement exists. */
  timing?: LiveTiming | null;
  /** Faulted channel and fault start: MonitorCanvas strokes it violet to Onset (Req 10.6). */
  possessed?: PossessedSegment | null;
  /** The Recording_Picker, so another recording can be chosen from here (A2.2). */
  picker?: ReactNode;
  /** The clean Verdict, for the Expert_Reveal agreement while a fault is shown (Req 12.4). Defaults to `verdict`. */
  cleanVerdict?: Verdict;
}

export function VerdictScreen({
  step,
  record,
  beats,
  verdict,
  explanation,
  annotations,
  altText,
  expertLabel,
  expertOpen,
  onToggleExpert,
  onReplay,
  onAdvance,
  challenge,
  timing = null,
  possessed = null,
  picker = null,
  cleanVerdict,
}: VerdictScreenProps) {
  const advance = useRef(onAdvance);
  advance.current = onAdvance;
  // Focus the headline only when the story arrives at the verdict, not when it is restored at the reasoning.
  const arrived = useRef(step === "verdict");

  useEffect(() => {
    if (step !== "verdict") return;
    const id = setTimeout(() => advance.current(), STORY_TIMELINE.verdictHoldSec * 1000);
    return () => clearTimeout(id);
  }, [step]);

  return (
    <div className="verdict-screen" data-step={step} data-verdict={verdict}>
      <div className="verdict-screen-verdict">
        <VerdictStep verdict={verdict} explanation={explanation} focusOnMount={arrived.current} />
        {timing ? <TimingLine timing={timing} /> : null}
      </div>
      <div className="verdict-screen-aside">
        <div className="verdict-actions">
          <button type="button" className="btn-secondary" onClick={onReplay}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3.5 8a4.5 4.5 0 104.5-4.5H5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M6.5 1L4 3.5 6.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t("guided.replay")}
          </button>
          <ExpertRevealButton open={expertOpen} onToggle={onToggleExpert} />
        </div>
        {expertOpen && expertLabel !== null ? (
          <ExpertRevealPanel label={expertLabel} cleanVerdict={cleanVerdict ?? verdict} />
        ) : null}
        {picker}
      </div>
      <figure className="verdict-screen-monitor">
        <div className="stage-monitor">
          <MonitorCanvas
            record={record}
            beats={beats}
            playing={false}
            speed={1}
            cursorOverride={ONSET_SEC}
            possessed={possessed}
          />
          <Annotations channels={record.channels} annotations={annotations} activeChannel={null} />
        </div>
        <figcaption className="guided-sr-only">{altText}</figcaption>
        {challenge}
      </figure>
      <div className="verdict-screen-reasoning" data-shown={step === "reasoning"}>
        {step === "reasoning" ? <ReasoningStep explanation={explanation} /> : null}
      </div>
    </div>
  );
}
