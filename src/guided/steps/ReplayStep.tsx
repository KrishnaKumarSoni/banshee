// Replay_Step panel (guided-experience Req 3.1, 3.3, 3.4). Phase 0: the 30 s
// replay sweeps at STORY_TIMELINE.replaySpeed under a one-line caption.
// Phase 1: the original monitor alarm, "Heart stopped" with ASYSTOLE as the
// secondary term, held for STORY_TIMELINE.alarmSec, then the story moves on.
// The tone and the "Alarm: heart stopped" announcement fire from the stage's
// onOnset handler in GuidedStory, once per run.

import { useEffect, useRef } from "react";
import { t } from "../../strings";
import { STORY_TIMELINE } from "../storyTimeline";

/** Replay_Step phases. */
export const REPLAY_PHASE = { sweep: 0, alarm: 1 } as const;

export interface ReplayStepProps {
  phase: number;
  /** Called once the alarm has been shown for alarmSec. */
  onDone: () => void;
}

export function ReplayStep({ phase, onDone }: ReplayStepProps) {
  const alarm = phase >= REPLAY_PHASE.alarm;
  // Latest callback without restarting the timer on every render.
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!alarm) return;
    const id = setTimeout(() => done.current(), STORY_TIMELINE.alarmSec * 1000);
    return () => clearTimeout(id);
  }, [alarm]);

  if (!alarm) {
    return (
      <h1 id="stage-title" className="stage-caption">
        {t("guided.replay.caption", { speed: STORY_TIMELINE.replaySpeed })}
      </h1>
    );
  }
  return <AlarmBanner size="large" />;
}

/** The monitor's alarm: icon, plain term, technical term. Never colour alone. */
export function AlarmBanner({ size }: { size: "large" | "compact" }) {
  const Heading = size === "large" ? "h1" : "p";
  return (
    <div className="alarm-banner" data-size={size}>
      <svg className="alarm-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2l10.5 19h-21z" fill="currentColor" />
        <path d="M11 9h2v6h-2zM11 16.5h2v2h-2z" fill="#000" />
      </svg>
      <Heading id={size === "large" ? "stage-title" : undefined} className="alarm-text">
        <span className="alarm-plain">{t("guided.alarm.plain")}</span>
        <span className="alarm-tech">{t("guided.alarm.tech")}</span>
      </Heading>
    </div>
  );
}
