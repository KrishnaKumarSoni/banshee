import { afterEach, describe, expect, it, vi } from "vitest";
import { createStartHorde, STOP_GRACE_MS, type HordeWorkerLike } from "../hordeClient";
import type { HordeFromWorker, HordeToWorker } from "../hordeProtocol";
import type { HordeProgress } from "../../engine";

class FakeWorker implements HordeWorkerLike {
  sent: HordeToWorker[] = [];
  terminated = false;
  onmessage: ((ev: MessageEvent<HordeFromWorker>) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  postMessage(msg: HordeToWorker): void {
    this.sent.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
  emit(msg: HordeFromWorker): void {
    this.onmessage?.({ data: msg } as MessageEvent<HordeFromWorker>);
  }
}

const progress: HordeProgress = {
  attacksTried: 7,
  trueAlarmsSilenced: 0,
  p2Violations: 0,
  counterexamples: [],
  perFamily: { disconnect: 2, noise: 2, freeze: 1, ghostPulse: 1, pulseShapedNoise: 1 } as HordeProgress["perFamily"],
};

function setup() {
  const w = new FakeWorker();
  const cb = { onLoading: vi.fn(), onProgress: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
  const handle = createStartHorde(() => w, () => "http://x/")({ budget: 100, seed: 42, ...cb });
  return { w, cb, handle };
}

afterEach(() => vi.useRealTimers());

describe("hordeClient", () => {
  it("starts the worker with budget, seed and base, and forwards messages", () => {
    const { w, cb } = setup();
    expect(w.sent[0]).toEqual({ type: "start", baseUrl: "http://x/", budget: 100, seed: 42 });
    w.emit({ type: "loading", loaded: 3, total: 122 });
    w.emit({ type: "progress", progress });
    expect(cb.onLoading).toHaveBeenCalledWith({ loaded: 3, total: 122 });
    expect(cb.onProgress).toHaveBeenCalledWith(progress);
  });

  it("stop sends cancel and the worker's done is passed through", () => {
    const { w, cb, handle } = setup();
    handle.stop();
    expect(w.sent[1]).toEqual({ type: "cancel" });
    const result = { ...progress, budget: 100, cancelled: true, summary: "s" };
    w.emit({ type: "done", result, partial: true });
    expect(cb.onDone).toHaveBeenCalledWith({ result, partial: true });
    expect(w.terminated).toBe(true);
  });

  it("terminates after the grace period without done and reports the last progress as partial", () => {
    vi.useFakeTimers();
    const { w, cb, handle } = setup();
    w.emit({ type: "progress", progress });
    handle.stop();
    vi.advanceTimersByTime(STOP_GRACE_MS - 1);
    expect(w.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(w.terminated).toBe(true);
    expect(cb.onDone).toHaveBeenCalledTimes(1);
    const done = cb.onDone.mock.calls[0]![0];
    expect(done.partial).toBe(true);
    expect(done.result.attacksTried).toBe(7);
    expect(done.result.summary).toBe("no counterexample found in 7 attacks");
    w.emit({ type: "done", result: { ...progress, budget: 100, cancelled: true, summary: "late" }, partial: true });
    expect(cb.onDone).toHaveBeenCalledTimes(1);
  });
});
