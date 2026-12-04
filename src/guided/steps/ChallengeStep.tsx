// Challenge_Step: "Try to fool Banshee" (guided-experience Req 3.7, 10, 11, 20.2; A8.1).
// The four Guided_Faults with their Technical_Terms as secondary labels, the
// Fault_Target picker by Plain_Term, "Reset", the lay safety sentence and the
// Fault_Explanation. Display and intent only: the faulted record is built and
// judged by the engine (through analysePossessed) in GuidedStory, and every
// sentence comes from plainText.ts.

import { useId, useState } from "react";
import type { PossessionFamily } from "../../data/possessionTypes";
import type { Channel } from "../../engine/index";
import { t, type StringKey } from "../../strings";
import { sensorName } from "../vocabulary";

/** The Guided_Faults in display order (Req 10.1): plain label key and technical label key. */
export const GUIDED_FAULTS: readonly { family: PossessionFamily; plain: StringKey; tech: StringKey }[] = [
  { family: "disconnect", plain: "guided.fault.disconnect", tech: "possession.disconnect" },
  { family: "noise", plain: "guided.fault.noise", tech: "possession.noise" },
  { family: "freeze", plain: "guided.fault.freeze", tech: "possession.freeze" },
  { family: "ghostPulse", plain: "guided.fault.ghostPulse", tech: "possession.ghostPulse" },
];

/** Plain name of a Guided_Fault ("Fake a heartbeat"). */
export function faultName(family: PossessionFamily): string {
  const f = GUIDED_FAULTS.find((g) => g.family === family);
  return f ? t(f.plain) : family;
}

export interface ChallengeStepProps {
  /** The Selected_Record's channels, in record order. */
  channels: readonly Pick<Channel, "name" | "role">[];
  /** Preselected Fault_Target: the clean Alibi_Channel, else `gridTargetChannel` (Req 10.2). */
  defaultTarget: string | null;
  /** The applied fault, or null while clean. */
  applied: { family: PossessionFamily; channel: string } | null;
  /** Fault_Explanation for the applied fault; null while clean. */
  explanation: string | null;
  /** Plain engine-error text when the faulted run failed. */
  error: string | null;
  onApply: (family: PossessionFamily, channel: string) => void;
  onReset: () => void;
}

export function ChallengeStep({ channels, defaultTarget, applied, explanation, error, onApply, onReset }: ChallengeStepProps) {
  const targetId = useId();
  const titleId = useId();
  const [chosen, setChosen] = useState<string | null>(applied?.channel ?? defaultTarget ?? channels[0]?.name ?? null);
  const target = chosen !== null && channels.some((c) => c.name === chosen) ? chosen : (defaultTarget ?? channels[0]?.name ?? null);

  return (
    <section className="challenge" aria-labelledby={titleId} data-faulted={applied !== null || undefined}>
      <div className="challenge-head">
        <h2 id={titleId} className="challenge-title">
          {t("guided.challenge.title")}
        </h2>
        <p className="challenge-safety">{t("guided.safety")}</p>
      </div>
      <div className="challenge-controls">
        <div className="challenge-target">
          <label htmlFor={targetId} className="challenge-target-label">
            {t("guided.challenge.target")}
          </label>
          <span className="record-picker-select-wrap">
            <select
              id={targetId}
              className="record-picker-select challenge-target-select"
              value={target ?? ""}
              onChange={(e) => setChosen(e.target.value)}
            >
              {channels.map((c) => (
                <option key={c.name} value={c.name}>
                  {sensorName(c, channels).plain}
                </option>
              ))}
            </select>
            <svg className="record-picker-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2 4.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
        <div className="challenge-faults" role="group" aria-label={t("guided.challenge.faults")}>
          {GUIDED_FAULTS.map((f) => {
            const on = applied !== null && applied.family === f.family && applied.channel === target;
            return (
              <button
                key={f.family}
                type="button"
                className="challenge-fault"
                aria-pressed={on}
                disabled={target === null}
                onClick={() => target !== null && onApply(f.family, target)}
              >
                <span className="challenge-fault-plain">{t(f.plain)}</span>
                <span className="challenge-fault-tech term-tech">{t(f.tech)}</span>
              </button>
            );
          })}
          {/* aria-disabled, not disabled: focus stays on Reset after it clears the fault. */}
          <button
            type="button"
            className="btn-quiet challenge-reset"
            aria-disabled={applied === null}
            onClick={() => applied !== null && onReset()}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M3.5 8a4.5 4.5 0 104.5-4.5H5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M6.5 1L4 3.5 6.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t("guided.challenge.reset")}
          </button>
        </div>
      </div>
      {applied !== null && (explanation !== null || error !== null) ? (
        <p className="challenge-result" data-error={error !== null || undefined}>
          <span className="challenge-result-tag">{t("guided.challenge.faulted", { fault: faultName(applied.family) })}</span>
          <span className="challenge-result-text">{error ?? explanation}</span>
        </p>
      ) : null}
    </section>
  );
}
