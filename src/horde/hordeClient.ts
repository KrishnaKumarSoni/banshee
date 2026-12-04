// Horde worker client (haunted-ward task 9.1). Implements StartHorde for HordeView.
// stop() asks the worker to cancel; if no `done` arrives within STOP_GRACE_MS the
// worker is terminated and onDone gets the last engine progress with partial: true.

import { hordeSummary, type HordeProgress, type HordeResult } from "../engine";
import { relativeBase } from "../data/paths";
import type { HordeHandle, StartHorde, StartHordeOptions } from "./hordeClientTypes";
import type { HordeFromWorker, HordeToWorker } from "./hordeProtocol";

export const STOP_GRACE_MS = 2000;

/** The Worker surface the client uses (tests pass a fake). */
export interface HordeWorkerLike {
  postMessage(msg: HordeToWorker): void;
  terminate(): void;
  onmessage: ((ev: MessageEvent<HordeFromWorker>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
}

const defaultCreateWorker = (): HordeWorkerLike =>
  new Worker(new URL("./hordeWorker.ts", import.meta.url), { type: "module" }) as unknown as HordeWorkerLike;

/** Absolute data base, because worker-relative URLs resolve against the worker script. */
function absoluteBase(): string {
  const base = relativeBase(import.meta.env?.BASE_URL);
  if (typeof document === "undefined") return base;
  return new URL(base, document.baseURI).href;
}

/** Result built from the last engine progress when the worker had to be terminated. */
function resultFromProgress(p: HordeProgress | null, budget: number): HordeResult {
  const progress: HordeProgress = p ?? {
    attacksTried: 0,
    trueAlarmsSilenced: 0,
    p2Violations: 0,
    counterexamples: [],
    perFamily: {} as HordeProgress["perFamily"],
  };
  return { ...progress, budget, cancelled: true, summary: hordeSummary(progress) };
}

export function createStartHorde(
  createWorker: () => HordeWorkerLike = defaultCreateWorker,
  baseUrl: () => string = absoluteBase,
): StartHorde {
  return (opts: StartHordeOptions): HordeHandle => {
    const worker = createWorker();
    let finished = false;
    let last: HordeProgress | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (): void => {
      finished = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      worker.terminate();
    };

    worker.onmessage = (ev) => {
      if (finished) return;
      const msg = ev.data;
      switch (msg.type) {
        case "loading":
          opts.onLoading({ loaded: msg.loaded, total: msg.total });
          break;
        case "progress":
          last = msg.progress;
          opts.onProgress(msg.progress);
          break;
        case "done":
          finish();
          opts.onDone({ result: msg.result, partial: msg.partial });
          break;
        case "error":
          finish();
          opts.onError(msg.message);
          break;
      }
    };
    worker.onerror = (ev) => {
      if (finished) return;
      finish();
      opts.onError(ev.message || "Horde worker failed");
    };

    worker.postMessage({ type: "start", baseUrl: baseUrl(), budget: opts.budget, seed: opts.seed });

    return {
      stop() {
        if (finished || timer !== null) return;
        worker.postMessage({ type: "cancel" });
        timer = setTimeout(() => {
          if (finished) return;
          finish();
          opts.onDone({ result: resultFromProgress(last, opts.budget), partial: true });
        }, STOP_GRACE_MS);
      },
    };
  };
}

/** The real runner: one module Worker per run. */
export const startHorde: StartHorde = createStartHorde();
