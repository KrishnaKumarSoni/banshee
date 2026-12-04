// Investigation_Step panel (guided-experience Req 3.5, 7.2). Banshee questions
// each sensor in Explanation order. Sensor i's result appears at the start of
// its Story_Timeline slot and stays highlighted for the whole slot, so the last
// result is readable before the verdict. Results are STORY_TIMELINE.perSensorSec
// apart (shared evenly above maxSensors), and the step ends exactly at the
// phaseStart verdict time. Phase = index of the sensor currently shown.

import { useEffect, useRef } from "react";
import type { Explanation } from "../../engine/index";
import { t } from "../../strings";
import type { ChannelEvidence } from "../annotationModel";
import { sensorStatus, type SensorStatusKind } from "../plainText";
import { phaseStart, STORY_TIMELINE, type StoryTimeline } from "../storyTimeline";
import { sensorName } from "../vocabulary";
import { AlarmBanner } from "./ReplayStep";

export interface InvestigationSchedule {
  /** Seconds after the step starts at which sensor i's result appears. */
  readonly resultAt: readonly number[];
  /** Seconds after the step starts at which the verdict follows. */
  readonly doneAt: number;
}

/** Result and end times relative to the Investigation_Step start, from phaseStart. */
export function investigationSchedule(timeline: StoryTimeline, channelCount: number): InvestigationSchedule {
  const p = phaseStart(timeline, channelCount);
  const n = p.sensors.length;
  const span = p.verdict - p.investigation;
  const step = n === 0 ? 0 : span / n;
  return { resultAt: Array.from({ length: n }, (_, i) => step * i), doneAt: span };
}

export interface InvestigationStepProps {
  evidence: readonly ChannelEvidence[];
  explanation: Explanation;
  /** Index of the sensor whose result is shown last. */
  phase: number;
  onPhase: (phase: number) => void;
  onDone: () => void;
  timeline?: StoryTimeline;
}

export function InvestigationStep({
  evidence,
  explanation,
  phase,
  onPhase,
  onDone,
  timeline = STORY_TIMELINE,
}: InvestigationStepProps) {
  const cb = useRef({ onPhase, onDone });
  cb.current = { onPhase, onDone };
  const count = evidence.length;

  useEffect(() => {
    const { resultAt, doneAt } = investigationSchedule(timeline, count);
    const ids = resultAt.slice(1).map((sec, k) => setTimeout(() => cb.current.onPhase(k + 1), sec * 1000));
    ids.push(setTimeout(() => cb.current.onDone(), doneAt * 1000));
    return () => ids.forEach(clearTimeout);
  }, [timeline, count]);

  return (
    <div className="investigation">
      <div className="investigation-head">
        <AlarmBanner size="compact" />
        <h1 id="stage-title" className="investigation-heading">
          {t("guided.investigation.heading")}
        </h1>
      </div>
      <ol className="sensor-list">
        {evidence.map((ev, i) => {
          const name = sensorName(ev.report, explanation.channelReports);
          const shown = i <= phase;
          const status = sensorStatus(ev.report);
          return (
            <li
              key={ev.report.name}
              className="sensor-item"
              data-state={i === phase ? "current" : shown ? "done" : "pending"}
              data-status={shown ? status.kind : undefined}
              aria-current={i === phase ? "step" : undefined}
            >
              <StatusIcon kind={shown ? status.kind : null} />
              <span className="sensor-text">
                <span className="sensor-name">
                  {name.plain}
                  <span className="term-tech">{name.tech}</span>
                </span>
                {shown ? (
                  <span className="sensor-status">
                    {status.term.plain}
                    <span className="term-tech">{status.term.tech}</span>
                  </span>
                ) : (
                  <span className="sensor-status sensor-status-pending">{"\u2026"}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Shape per Sensor_Status, so status never rests on colour: check, flat line, cross; ring while pending. */
export function StatusIcon({ kind }: { kind: SensorStatusKind | null }) {
  return (
    <svg className="sensor-icon" data-kind={kind ?? "pending"} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={kind === null ? "3 3" : undefined} />
      {kind === "trusted" ? <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {kind === "silent" ? <path d="M6.5 12h11" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /> : null}
      {kind === "untrusted" ? <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /> : null}
    </svg>
  );
}
