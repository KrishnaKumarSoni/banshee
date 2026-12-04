// The runner interface the Horde_View depends on (haunted-ward task 9.4).
// The worker client (task 9.1) implements it; tests pass a fake. The view never
// imports the engine's runHorde.

import type { HordeProgress, HordeResult } from "./hordeTypes";

export interface HordeLoading {
  loaded: number;
  total: number;
}

export interface HordeDone {
  result: HordeResult;
  /** True when the run stopped before the budget (Stop pressed). */
  partial: boolean;
}

export interface StartHordeOptions {
  budget: number;
  seed: number;
  onLoading(p: HordeLoading): void;
  onProgress(p: HordeProgress): void;
  onDone(r: HordeDone): void;
  onError(message: string): void;
}

export interface HordeHandle {
  /** Request cancellation; the runner still reports `onDone` with `partial: true`. */
  stop(): void;
}

export type StartHorde = (opts: StartHordeOptions) => HordeHandle;
