// Ward replay and alibi check sequence (Req 3.2, 3.3, 4.1, 4.2, 4.4, 4.8).
// Pure: a reducer over the replay slice of AppState and a scheduler that says
// which step comes next and after how long. WardView owns the timers and the
// audio side effects; nothing here touches the DOM, audio or the engine.
//
// Phases: idle → sweeping → alarm → witnesses(i) → rule → verdict.

import type { ReplayPhase, ReplaySpeed } from "../state";

export interface ReplayState {
  playing: boolean;
  speed: ReplaySpeed;
  cursorSec: number; // 0..30
  phase: ReplayPhase;
  revealed: number;
  /**
   * Sequence id. Bumped by every new sequence (record change, restart, replay
   * after the verdict), so stale timers and once-per-run audio can tell runs apart.
   */
  run: number;
}

export const REPLAY_SPEEDS = [1, 2, 3, 6] as const satisfies readonly ReplaySpeed[];
export const DEFAULT_SPEED: ReplaySpeed = 3;
export const ONSET_CURSOR_SEC = 30;

/** Alarm shown → first Witness_Card. */
export const FIRST_CARD_DELAY_MS = 600;
/** Between Witness_Cards, and last card → rule (≥ 300 ms, Req 4.2). */
export const CARD_INTERVAL_MS = 400;
/** Rule → Verdict_Banner. */
export const RULE_TO_VERDICT_MS = 500;

export const initialReplay: ReplayState = {
  playing: false,
  speed: DEFAULT_SPEED,
  cursorSec: 0,
  phase: "idle",
  revealed: 0,
  run: 0,
};

export type ReplayAction =
  /** A new record became current. Resets the sequence; autoplay starts the Sweep. */
  | { type: "replay/select"; autoplay: boolean }
  /** Play/pause (Space). After Onset it starts a fresh run. */
  | { type: "replay/toggle" }
  /** Restart from Onset-30 s and play. */
  | { type: "replay/restart" }
  | { type: "replay/speed"; speed: ReplaySpeed }
  | { type: "replay/cursor"; sec: number }
  /** The running Sweep reached Onset in run `run`. */
  | { type: "replay/onset"; run: number }
  | { type: "replay/reveal"; run: number; count: number }
  | { type: "replay/rule"; run: number }
  | { type: "replay/verdict"; run: number }
  /** Jump to the end state with all `count` witness cards shown (Req 4.8). */
  | { type: "replay/skip"; count: number };

const PHASE_RANK: Record<ReplayPhase, number> = {
  idle: 0,
  sweeping: 1,
  alarm: 2,
  witnesses: 3,
  rule: 4,
  verdict: 5,
};

/** True once the alarm has fired in this run (alarm, witnesses, rule or verdict). */
export function alarmRaised(phase: ReplayPhase): boolean {
  return PHASE_RANK[phase] >= PHASE_RANK.alarm;
}

const clampCursor = (sec: number): number =>
  Number.isFinite(sec) ? Math.min(ONSET_CURSOR_SEC, Math.max(0, sec)) : 0;

const freshRun = (s: ReplayState, playing: boolean): ReplayState => ({
  ...s,
  playing,
  cursorSec: 0,
  phase: playing ? "sweeping" : "idle",
  revealed: 0,
  run: s.run + 1,
});

export function replayReducer(s: ReplayState, a: ReplayAction): ReplayState {
  switch (a.type) {
    case "replay/select":
      return freshRun(s, a.autoplay);
    case "replay/toggle":
      if (s.phase === "idle") return { ...s, playing: true, phase: "sweeping" };
      if (s.phase === "sweeping") return { ...s, playing: !s.playing };
      return freshRun(s, true);
    case "replay/restart":
      return freshRun(s, true);
    case "replay/speed":
      return REPLAY_SPEEDS.includes(a.speed) && a.speed !== s.speed ? { ...s, speed: a.speed } : s;
    case "replay/cursor": {
      if (s.phase !== "sweeping" && s.phase !== "idle") return s;
      const sec = clampCursor(a.sec);
      return sec === s.cursorSec ? s : { ...s, cursorSec: sec };
    }
    case "replay/onset":
      if (a.run !== s.run || s.phase !== "sweeping") return s;
      return { ...s, playing: false, cursorSec: ONSET_CURSOR_SEC, phase: "alarm", revealed: 0 };
    case "replay/reveal":
      if (a.run !== s.run || (s.phase !== "alarm" && s.phase !== "witnesses")) return s;
      return { ...s, phase: "witnesses", revealed: Math.min(Math.max(0, a.count), s.revealed + 1) };
    case "replay/rule":
      if (a.run !== s.run || (s.phase !== "alarm" && s.phase !== "witnesses")) return s;
      return { ...s, phase: "rule" };
    case "replay/verdict":
      if (a.run !== s.run || s.phase !== "rule") return s;
      return { ...s, phase: "verdict" };
    case "replay/skip":
      if (s.phase === "verdict") return s;
      return {
        ...s,
        playing: false,
        cursorSec: ONSET_CURSOR_SEC,
        phase: "verdict",
        revealed: Math.max(0, a.count),
      };
  }
}

export interface SequenceStep {
  delayMs: number;
  action: ReplayAction;
}

/**
 * The next timed step of the alibi check, or null when nothing is scheduled
 * (idle, sweeping, or the verdict is shown). `count` is the number of
 * Channel_Reports in the Explanation (0 when the engine errored).
 */
export function nextSequenceStep(s: ReplayState, count: number): SequenceStep | null {
  const run = s.run;
  switch (s.phase) {
    case "alarm":
      return count > 0
        ? { delayMs: FIRST_CARD_DELAY_MS, action: { type: "replay/reveal", run, count } }
        : { delayMs: FIRST_CARD_DELAY_MS, action: { type: "replay/rule", run } };
    case "witnesses":
      return s.revealed < count
        ? { delayMs: CARD_INTERVAL_MS, action: { type: "replay/reveal", run, count } }
        : { delayMs: CARD_INTERVAL_MS, action: { type: "replay/rule", run } };
    case "rule":
      return { delayMs: RULE_TO_VERDICT_MS, action: { type: "replay/verdict", run } };
    default:
      return null;
  }
}

/** What the Alibi_Report shows for a replay state. */
export function reportVisibility(s: ReplayState): { showResult: boolean; revealCount: number; showRule: boolean; showVerdict: boolean } {
  return {
    showResult: alarmRaised(s.phase),
    revealCount: s.revealed,
    showRule: s.phase === "rule" || s.phase === "verdict",
    showVerdict: s.phase === "verdict",
  };
}
