// The monitor stage shared by the Replay_Step and the Investigation_Step
// (guided-experience Req 3.1, 3.9, 7, 16.8). It stays mounted across both
// steps, so the canvas never blanks between them. It composes the existing
// MonitorCanvas (unchanged), the HTML Annotation overlay, the canvas text
// alternative, the step's text panel and the "Skip to verdict" control.

import { useEffect, useRef, type ReactNode } from "react";
import { MonitorCanvas } from "../../components/MonitorCanvas";
import type { ProcessedRecord } from "../../engine/index";
import { t } from "../../strings";
import { Annotations } from "../Annotations";
import type { Annotation } from "../annotationModel";

export interface MonitorStageProps {
  record: ProcessedRecord;
  beats: Readonly<Record<string, readonly number[]>>;
  /** Sweep runs while true. */
  playing: boolean;
  speed: number;
  /** Pins the cursor (null while sweeping). */
  cursorOverride: number | null;
  onOnset: () => void;
  annotations: readonly Annotation[];
  activeChannel: string | null;
  /** True once the monitor alarm has fired: the monitor frame turns to alarm. */
  alarm: boolean;
  /** Text alternative for the waveforms (Req 16.8). */
  altText: string;
  onSkip: () => void;
  children: ReactNode;
}

export function MonitorStage({
  record,
  beats,
  playing,
  speed,
  cursorOverride,
  onOnset,
  annotations,
  activeChannel,
  alarm,
  altText,
  onSkip,
  children,
}: MonitorStageProps) {
  const skipRef = useRef<HTMLButtonElement>(null);

  // Play unmounts with the Problem_Step and focus falls to the page. Put it on
  // Skip, the only control here, instead of leaving it nowhere. Focus already
  // inside the page (e.g. the chrome) is left alone: these phases are timed.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) skipRef.current?.focus();
  }, []);

  return (
    <section className="stage" data-alarm={alarm} aria-labelledby="stage-title">
      <figure className="stage-figure">
        <div className="stage-monitor">
          <MonitorCanvas
            record={record}
            beats={beats}
            playing={playing}
            speed={speed}
            cursorOverride={cursorOverride}
            onOnset={onOnset}
          />
          <Annotations channels={record.channels} annotations={annotations} activeChannel={activeChannel} />
        </div>
        <figcaption className="guided-sr-only">{altText}</figcaption>
      </figure>
      <div className="stage-panel">
        <div className="stage-panel-body">{children}</div>
        <button ref={skipRef} type="button" className="btn-quiet stage-skip" onClick={onSkip}>
          {t("guided.skip")}
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3 3l6 5-6 5zM10 3h2v10h-2z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </section>
  );
}
