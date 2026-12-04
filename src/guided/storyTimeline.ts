// The Story_Timeline (guided-experience Req 3.2): every timed phase duration of the
// Guided_Story in one configuration object, plus a pure helper that lays the
// phases end to end. Times are seconds from Play_Control activation.

export interface StoryTimeline {
  /** Replay of the 30 s Story_Case to Onset (Req 3.3: 5.0 s ± 0.5 s). */
  readonly replaySec: number;
  /** Replay speed that plays 30 s of signal in `replaySec` (Assumption 10: 6×). */
  readonly replaySpeed: number;
  /** Original monitor alarm shown before the investigation. */
  readonly alarmSec: number;
  /** Spacing between sensor results (Req 3.5: 0.3-2.0 s). */
  readonly perSensorSec: number;
  /** At most this many sensor slots count towards the investigation length. */
  readonly maxSensors: number;
  /** Verdict_Headline shown alone before the Reasoning_Step rows appear (after the 16 s budget). */
  readonly verdictHoldSec: number;
}

export const STORY_TIMELINE: StoryTimeline = Object.freeze({
  replaySec: 5.0,
  replaySpeed: 6,
  alarmSec: 1.0,
  perSensorSec: 1.3,
  maxSensors: 4,
  verdictHoldSec: 1.2,
});

export interface PhaseStarts {
  readonly replay: number;
  readonly alarm: number;
  readonly investigation: number;
  /** When each sensor's result appears, in Explanation order. */
  readonly sensors: readonly number[];
  readonly verdict: number;
}

/**
 * Start time of every phase for a Story_Case with `channelCount` channels.
 * Each phase starts when the previous one ends. The investigation lasts
 * `perSensorSec × min(channelCount, maxSensors)`; with more channels than
 * `maxSensors` the results share that span evenly, so the verdict time never grows.
 * Sensor i's result appears at the end of its slot.
 */
export function phaseStart(timeline: StoryTimeline, channelCount: number): PhaseStarts {
  const n = Number.isFinite(channelCount) ? Math.max(0, Math.floor(channelCount)) : 0;
  const replay = 0;
  const alarm = replay + timeline.replaySec;
  const investigation = alarm + timeline.alarmSec;
  const span = timeline.perSensorSec * Math.min(n, timeline.maxSensors);
  const step = n === 0 ? 0 : span / n;
  const sensors = Array.from({ length: n }, (_, i) => investigation + step * (i + 1));
  const verdict = investigation + span;
  return { replay, alarm, investigation, sensors, verdict };
}
