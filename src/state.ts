// App state (design "Data Models: App state"). One reducer, no state library.
// Later tasks add actions for possession, horde and hotkeys.

import type { PossessionFamily } from "./data/possessionTypes";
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

export type View = "start" | "ward" | "lab" | "grid" | "horde";

/** Views reachable from the TopBar tabs, in tab order. */
export const SHELL_VIEWS = ["ward", "lab", "grid", "horde"] as const satisfies readonly View[];
export type ShellView = (typeof SHELL_VIEWS)[number];

export type ReplayPhase = "idle" | "sweeping" | "alarm" | "witnesses" | "rule" | "verdict";
export type ReplaySpeed = 1 | 2 | 3 | 6;
export type HordeStatus = "idle" | "loading" | "running" | "done" | "stopped" | "error";
export type HordeBudget = 1000 | 10000 | 50000;

export interface AppState {
  view: View;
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
  | PossessionAction
  | ReplayAction;

const DEFAULT_SEED = SESSION_SEED;

export const initialState: AppState = {
  view: "start",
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
      if (isPossessionAction(action)) {
        const possession = possessionReducer(state.possession, action);
        return possession === state.possession ? state : { ...state, possession };
      }
      const replay = replayReducer(state.replay, action);
      return replay === state.replay ? state : { ...state, replay };
    }
  }
}
