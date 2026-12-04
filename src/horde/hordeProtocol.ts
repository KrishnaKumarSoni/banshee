// Messages between hordeClient (main thread) and hordeWorker (haunted-ward task 9.1).

import type { HordeProgress, HordeResult } from "../engine";

export type HordeToWorker =
  | { type: "start"; baseUrl: string; budget: number; seed: number; batchSize?: number }
  | { type: "cancel" };

export type HordeFromWorker =
  | { type: "loading"; loaded: number; total: number }
  | { type: "progress"; progress: HordeProgress }
  | { type: "done"; result: HordeResult; partial: boolean }
  | { type: "error"; message: string };
