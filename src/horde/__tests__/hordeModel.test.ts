import { describe, expect, it } from "vitest";
import {
  MAX_LIVE_GHOSTS,
  attacksPerGhost,
  counterexampleCards,
  finalText,
  foldAll,
  foldProgress,
  ghostsForDelta,
  ghostsToSpawn,
  initialHordeDisplay,
} from "../hordeModel";
import type { HordeCounterexample, HordeProgress } from "../hordeTypes";

const ev = (attacksTried: number, extra: Partial<HordeProgress> = {}): HordeProgress => ({
  attacksTried,
  trueAlarmsSilenced: 0,
  p2Violations: 0,
  counterexamples: [],
  ...extra,
});

const cx: HordeCounterexample = {
  recordId: "a103l",
  family: "ghostPulse",
  channel: "ABP",
  startSec: 285.5,
  strength: 0.7,
  rate: 72,
  jitter: 0.05,
  seed: 42,
  property: "P1",
};

describe("hordeModel", () => {
  it("copies counters from the last event", () => {
    const s = foldAll(10_000, [
      ev(100, { perFamily: { noise: 100 } }),
      ev(250, { p2Violations: 3, perFamily: { noise: 150, freeze: 100 } }),
    ]);
    expect(s.counters).toEqual({
      attacksTried: 250,
      trueAlarmsSilenced: 0,
      p2Violations: 3,
      counterexampleCount: 0,
      perFamily: { noise: 150, freeze: 100 },
    });
  });

  it("hides per-family counts when the engine reports none, and accepts worker-supplied counts", () => {
    expect(foldAll(1000, [ev(10)]).counters?.perFamily).toBeNull();
    const s = foldProgress(initialHordeDisplay(1000), ev(10), { disconnect: 10 });
    expect(s.counters?.perFamily).toEqual({ disconnect: 10 });
  });

  it("spawns ceil(delta / attacksPerGhost) ghosts and none for a zero delta", () => {
    expect(attacksPerGhost(1000)).toBe(1);
    expect(attacksPerGhost(10_000)).toBe(5);
    expect(ghostsForDelta(12, 10_000)).toBe(3);
    expect(ghostsForDelta(0, 10_000)).toBe(0);
    const s = foldAll(10_000, [ev(12), ev(12), ev(20)]);
    expect(s.ghostsRequested).toBe(3 + 0 + 2);
    expect(s.lastSpawn).toBe(2);
  });

  it("caps live ghosts at 300", () => {
    expect(MAX_LIVE_GHOSTS).toBe(300);
    expect(ghostsToSpawn(50, 280)).toBe(20);
    expect(ghostsToSpawn(50, 300)).toBe(0);
    expect(ghostsToSpawn(5, 0)).toBe(5);
  });

  it("shows the clean sentence with X = last attacksTried only when nothing was reported", () => {
    const s = foldAll(1000, [ev(400), ev(1000)]);
    const f = finalText(s.counters!, false);
    expect(f.clean).toBe(true);
    expect(f.headline).toBe("No counterexample found in 1000 attacks");
    expect(f.partialLabel).toBeNull();
  });

  it("reports silenced true alarms honestly and never shows the clean sentence", () => {
    const s = foldAll(1000, [ev(500, { trueAlarmsSilenced: 1, counterexamples: [cx] })]);
    expect(s.lastBatchHadCounterexample).toBe(true);
    const f = finalText(s.counters!, false);
    expect(f.clean).toBe(false);
    expect(f.headline).toContain("1 true alarms silenced");
    expect(f.headline).not.toContain("No counterexample");
  });

  it("labels a stopped run as partial", () => {
    const f = finalText(ev(321), true);
    expect(f.partialLabel).toBe("Partial run: stopped after 321 attacks");
    expect(f.headline).toBe("No counterexample found in 321 attacks");
  });

  it("builds counterexample cards with label lookup and optional rate/jitter", () => {
    const noGhost: HordeCounterexample = { ...cx, family: "noise", rate: undefined, jitter: undefined, property: "P2" };
    delete noGhost.rate;
    delete noGhost.jitter;
    const cards = counterexampleCards([cx, noGhost], (id) => (id === "a103l" ? false : undefined));
    expect(cards[0]).toEqual({
      recordId: "a103l",
      label: false,
      family: "ghostPulse",
      channel: "ABP",
      startSec: 285.5,
      strength: 0.7,
      rate: 72,
      jitter: 0.05,
      seed: 42,
      property: "P1",
    });
    expect(cards[1]).toMatchObject({ family: "noise", rate: null, jitter: null, property: "P2" });
  });
});
