// App state (design "Data Models: App state"). One reducer, no state library.
// Later tasks add actions for possession, horde and hotkeys.

import type { PossessionConfig, PossessionFamily } from "./data/possessionTypes";
import {
  initialPossession,
  isPossessionAction,
  possessionReducer,
  SESSION_SEED,
  type LabPossession,
  type PossessionAction,
} from "./ui/possessionConfig";
import { initialReplay, replayReducer, type ReplayAction, type ReplayState } from "./ui/replay";

export type { PossessionFamily };

/** "guided" is the default landing (guided-experience Req 1.1). "start" is the superseded haunted-ward gate. */
export type View = "guided" | "start" | "ward" | "lab" | "grid" | "horde";

/** Views reachable from the TopBar tabs, in tab order. */
export const SHELL_VIEWS = ["ward", "lab", "grid", "horde"] as const satisfies readonly View[];
export type ShellView = (typeof SHELL_VIEWS)[number];

export type ReplayPhase = "idle" | "sweeping" | "alarm" | "witnesses" | "rule" | "verdict";
export type ReplaySpeed = 1 | 2 | 3 | 6;
export type HordeStatus = "idle" | "loading" | "running" | "done" | "stopped" | "error";
export type HordeBudget = 1000 | 10000 | 50000;

// ── Guided_Story state (guided-experience design "State model additions") ──

/** Linear Story_Steps after the Problem_Step. Challenge and Expert_Reveal live on verdict/reasoning. */
export const GUIDED_STEPS = ["problem", "replay", "investigation", "verdict", "reasoning"] as const;
export type GuidedStep = (typeof GUIDED_STEPS)[number];

/** "error": the manifest or a record failed to load (Req 21.5); `caseMessage` names what failed. */
export type GuidedCaseStatus = "verifying" | "ready" | "unavailable" | "error";

export interface GuidedState {
  step: GuidedStep;
  /** Index into the Story_Timeline phases of the current step; drives reveals. */
  phase: number;
  /**
   * Selected_Record id (Amendment A2). null until the runtime-verified
   * Default_Case resolves; `guided/case` then fills it, so the default is
   * afterwards an ordinary selection with nothing marking it special.
   */
  caseId: string | null;
  /** null = clean. Built from GRID_CONDITION by the Challenge_Step. */
  fault: PossessionConfig | null;
  expertReveal: boolean;
  caseStatus: GuidedCaseStatus;
  /** Plain error text when caseStatus is "error". */
  caseMessage: string | null;
}

export const initialGuided: GuidedState = {
  step: "problem",
  phase: 0,
  caseId: null,
  fault: null,
  expertReveal: false,
  caseStatus: "verifying",
  caseMessage: null,
};

/** Steps at or after the Verdict_Headline (Req 12.1, 15.5). */
export const isPostVerdict = (step: GuidedStep): boolean => step === "verdict" || step === "reasoning";

export type GuidedAction =
  /** Case load settled. `recordId` fills `caseId` only while it is still null (the initial default). */
  | { type: "guided/case"; status: GuidedCaseStatus; message?: string | null; recordId?: string | null }
  /** Next linear step. From the Problem_Step only when the case is ready. */
  | { type: "guided/advance" }
  | { type: "guided/phase"; phase: number }
  | { type: "guided/skipToVerdict" }
  /** Restart the current Story_Case from the Replay_Step (Req 3.10). */
  | { type: "guided/replay" }
  | { type: "guided/applyFault"; fault: PossessionConfig }
  | { type: "guided/resetFault" }
  | { type: "guided/toggleExpertReveal" }
  /** Choose a recording (Amendment A2.2, A2.3): back to the landing for that record, clean, reveal closed. */
  | { type: "guided/selectRecord"; id: string };

export function isGuidedAction(a: { type: string }): a is GuidedAction {
  return a.type.startsWith("guided/");
}

export function guidedReducer(s: GuidedState, a: GuidedAction): GuidedState {
  switch (a.type) {
    case "guided/case":
      return { ...s, caseStatus: a.status, caseMessage: a.message ?? null, caseId: s.caseId ?? a.recordId ?? null };
    case "guided/advance": {
      if (s.step === "problem" && s.caseStatus !== "ready") return s;
      const next = GUIDED_STEPS[GUIDED_STEPS.indexOf(s.step) + 1];
      return next === undefined ? s : { ...s, step: next, phase: 0 };
    }
    case "guided/phase":
      return a.phase === s.phase ? s : { ...s, phase: a.phase };
    case "guided/skipToVerdict":
      return s.step === "replay" || s.step === "investigation" ? { ...s, step: "verdict", phase: 0 } : s;
    case "guided/replay":
      return s.caseStatus !== "ready" ? s : { ...s, step: "replay", phase: 0, fault: null, expertReveal: false };
    case "guided/applyFault":
      return isPostVerdict(s.step) ? { ...s, fault: a.fault } : s;
    case "guided/resetFault":
      return s.fault === null ? s : { ...s, fault: null };
    case "guided/toggleExpertReveal":
      return isPostVerdict(s.step) ? { ...s, expertReveal: !s.expertReveal } : s;
    case "guided/selectRecord":
      return {
        ...s,
        caseId: a.id,
        step: "problem",
        phase: 0,
        fault: null,
        expertReveal: false,
        // Re-selecting the loaded record keeps it ready: no new load will settle it.
        caseStatus: a.id === s.caseId ? s.caseStatus : "verifying",
        caseMessage: a.id === s.caseId ? s.caseMessage : null,
      };
  }
}

export interface AppState {
  view: View;
  guided: GuidedState;
  /** Snapshot of the story while Expert_Mode is open; restored on close (Req 15.4). */
  guidedReturn: GuidedState | null;
  sceneStep: { lab: 0 | 1; four: 0 | 1 };
  selectedRecordId: string | null;
  replay: ReplayState;
  /** Possession Lab config, kept in Assumption 8 ranges by possessionReducer. */
  possession: LabPossession;
  muted: boolean;
  legendVisible: boolean;
  horde: {
    status: HordeStatus;
    budget: HordeBudget;
    seed: number;
    loaded: number;
    // Typed as the engine's HordeProgress / HordeResult once the engine exports
    // them (alibi-engine task 14). Until then the shell never reads these.
    last: unknown | null;
    perFamily: Record<string, number> | null;
    startedAt: number | null;
    result: unknown | null;
  };
  error: { kind: "record" | "preset" | "benchmark"; message: string } | null;
}

export type AppAction =
  | { type: "enterWard" }
  | { type: "setView"; view: ShellView }
  | { type: "dismissError" }
  | { type: "toggleMute" }
  /** Make `id` the Ward's current record and start a fresh replay sequence. */
  | { type: "selectRecord"; id: string; autoplay: boolean }
  /**
   * Open Expert_Mode at `view` (Req 15.2, 15.5, 15.6). From the story, the story
   * state is snapshotted into guidedReturn. `recordId` makes that record current.
   */
  | {
      type: "openExpert";
      view: ShellView;
      recordId?: string | null;
      autoplay?: boolean;
      sceneStep?: Partial<AppState["sceneStep"]>;
    }
  /** Close Expert_Mode and restore the story step, case and fault (Req 15.4). */
  | { type: "closeExpert" }
  | GuidedAction
  | PossessionAction
  | ReplayAction;

const DEFAULT_SEED = SESSION_SEED;

export const initialState: AppState = {
  view: "guided",
  guided: initialGuided,
  guidedReturn: null,
  sceneStep: { lab: 0, four: 0 },
  selectedRecordId: null,
  replay: initialReplay,
  possession: initialPossession,
  muted: false,
  legendVisible: false,
  horde: {
    status: "idle",
    budget: 10000,
    seed: DEFAULT_SEED,
    loaded: 0,
    last: null,
    perFamily: null,
    startedAt: null,
    result: null,
  },
  error: null,
};

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "enterWard":
      return state.view === "start" ? { ...state, view: "ward" } : state;
    case "setView":
      return state.view === action.view ? state : { ...state, view: action.view };
    case "openExpert": {
      const fromStory = state.view === "guided";
      let next: AppState = {
        ...state,
        view: action.view,
        guidedReturn: fromStory ? state.guided : state.guidedReturn,
        sceneStep: { ...state.sceneStep, ...action.sceneStep },
      };
      if (action.recordId) {
        next = appReducer(next, { type: "selectRecord", id: action.recordId, autoplay: action.autoplay ?? false });
      }
      return next;
    }
    case "closeExpert":
      if (state.view === "guided") return state;
      return { ...state, view: "guided", guided: state.guidedReturn ?? state.guided, guidedReturn: null };
    case "dismissError":
      return state.error === null ? state : { ...state, error: null };
    case "toggleMute":
      return { ...state, muted: !state.muted };
    case "selectRecord":
      return {
        ...state,
        selectedRecordId: action.id,
        replay: replayReducer(state.replay, { type: "replay/select", autoplay: action.autoplay }),
      };
    default: {
      if (isGuidedAction(action)) {
        const guided = guidedReducer(state.guided, action);
        return guided === state.guided ? state : { ...state, guided };
      }
      if (isPossessionAction(action)) {
        const possession = possessionReducer(state.possession, action);
        return possession === state.possession ? state : { ...state, possession };
      }
      const replay = replayReducer(state.replay, action);
      return replay === state.replay ? state : { ...state, replay };
    }
  }
}
