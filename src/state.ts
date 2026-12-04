// App state (design "Data Models: App state"). One reducer, no state library.
// Later tasks add actions for possession, horde and hotkeys.

import { initialReplay, replayReducer, type ReplayAction, type ReplayState } from "./ui/replay";

export type View = "start" | "ward" | "lab" | "grid" | "horde";

/** Views reachable from the TopBar tabs, in tab order. */
export const SHELL_VIEWS = ["ward", "lab", "grid", "horde"] as const satisfies readonly View[];
export type ShellView = (typeof SHELL_VIEWS)[number];

export type ReplayPhase = "idle" | "sweeping" | "alarm" | "witnesses" | "rule" | "verdict";
export type ReplaySpeed = 1 | 2 | 3 | 6;
export type PossessionFamily = "disconnect" | "noise" | "freeze" | "ghostPulse";
export type HordeStatus = "idle" | "loading" | "running" | "done" | "stopped" | "error";
export type HordeBudget = 1000 | 10000 | 50000;

export interface AppState {
  view: View;
  sceneStep: { lab: 0 | 1; four: 0 | 1 };
  selectedRecordId: string | null;
  replay: ReplayState;
  possession: {
    channel: string | null;
    family: PossessionFamily;
    startSec: number; // 0..30, step 0.5
    strength: number; // 0..1
    ghost: { rateBpm: number; jitter: number }; // 30..200, 0..0.20
    seed: number;
  };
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
  | ReplayAction;

const DEFAULT_SEED = 13;

export const initialState: AppState = {
  view: "start",
  sceneStep: { lab: 0, four: 0 },
  selectedRecordId: null,
  replay: initialReplay,
  possession: {
    channel: null,
    family: "noise",
    startSec: 15,
    strength: 1,
    ghost: { rateBpm: 72, jitter: 0.05 },
    seed: DEFAULT_SEED,
  },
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
      const replay = replayReducer(state.replay, action);
      return replay === state.replay ? state : { ...state, replay };
    }
  }
}
