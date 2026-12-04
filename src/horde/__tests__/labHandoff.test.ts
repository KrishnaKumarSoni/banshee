// Counterexample → Possession_Lab hand-off (haunted-ward Req 9.7).
import { describe, expect, it } from "vitest";
import { appReducer, initialState } from "../../state";
import { canOpenInLab, labHandoffActions } from "../labHandoff";
import type { HordeCounterexample } from "../hordeTypes";

const cx: HordeCounterexample = {
  recordId: "a161l",
  family: "ghostPulse",
  channel: "ABP",
  startSec: 12.5,
  strength: 0.8,
  rate: 88,
  jitter: 0.03,
  seed: 4242,
  property: "P1",
};

describe("labHandoffActions", () => {
  it("selects the record, sets every possession parameter and opens the Lab", () => {
    const s = labHandoffActions(cx).reduce(appReducer, { ...initialState, view: "horde" });
    expect(s.view).toBe("lab");
    expect(s.selectedRecordId).toBe("a161l");
    expect(s.possession).toEqual({
      channel: "ABP",
      family: "ghostPulse",
      startSec: 12.5,
      strength: 0.8,
      ghost: { rateBpm: 88, jitter: 0.03 },
      seed: 4242,
    });
  });

  it("keeps ghost params when the counterexample has none", () => {
    const s = labHandoffActions({ ...cx, family: "noise", rate: undefined, jitter: undefined }).reduce(
      appReducer,
      initialState,
    );
    expect(s.possession.family).toBe("noise");
    expect(s.possession.ghost).toEqual(initialState.possession.ghost);
  });

  it("returns no actions for the Horde-only pulse-shaped noise", () => {
    expect(canOpenInLab({ family: "pulseShapedNoise" })).toBe(false);
    expect(labHandoffActions({ ...cx, family: "pulseShapedNoise" })).toEqual([]);
  });
});
