import { describe, expect, it } from "vitest";
import { GRID_CONDITION } from "../../engine/index";
import type { PossessionConfig } from "../../data/possessionTypes";
import { appReducer, initialState, type AppState } from "../../state";
import { sceneActions, sceneKeyFor } from "../sceneHotkeys";

const ready = (s: AppState = initialState) => appReducer(s, { type: "guided/case", status: "ready" });
const fault: PossessionConfig = {
  channel: "PLETH",
  family: "noise",
  startSec: GRID_CONDITION.startSec,
  strength: GRID_CONDITION.strength,
  seed: GRID_CONDITION.seed,
  ghost: { ...GRID_CONDITION.ghost },
};

describe("guided state (Req 1.1, 1.6, 3.1)", () => {
  it("lands on the Problem_Step, verifying", () => {
    expect(initialState.view).toBe("guided");
    expect(initialState.guided).toMatchObject({ step: "problem", caseStatus: "verifying", fault: null });
  });

  it("does not start the story until the case is verified", () => {
    expect(appReducer(initialState, { type: "guided/advance" })).toBe(initialState);
    for (const status of ["unavailable", "error"] as const) {
      const s = appReducer(initialState, { type: "guided/case", status, message: "x" });
      expect(appReducer(s, { type: "guided/advance" }).guided.step).toBe("problem");
    }
  });

  it("advances through the steps in order and stops at reasoning", () => {
    let s = ready();
    const seen = [s.guided.step];
    for (let i = 0; i < 6; i++) {
      s = appReducer(s, { type: "guided/advance" });
      seen.push(s.guided.step);
    }
    expect(seen).toEqual(["problem", "replay", "investigation", "verdict", "reasoning", "reasoning", "reasoning"]);
  });

  it("skips to the verdict only from replay or investigation", () => {
    const replay = appReducer(ready(), { type: "guided/advance" });
    expect(appReducer(replay, { type: "guided/skipToVerdict" }).guided.step).toBe("verdict");
    expect(appReducer(ready(), { type: "guided/skipToVerdict" }).guided.step).toBe("problem");
  });

  it("accepts a fault and the expert reveal only after the verdict", () => {
    const early = appReducer(ready(), { type: "guided/applyFault", fault });
    expect(early.guided.fault).toBeNull();
    let s = ready();
    for (let i = 0; i < 3; i++) s = appReducer(s, { type: "guided/advance" });
    s = appReducer(s, { type: "guided/applyFault", fault });
    expect(s.guided.fault).toEqual(fault);
    s = appReducer(s, { type: "guided/toggleExpertReveal" });
    expect(s.guided.expertReveal).toBe(true);
    const replayed = appReducer(s, { type: "guided/replay" });
    expect(replayed.guided).toMatchObject({ step: "replay", fault: null, expertReveal: false });
  });
});

describe("Expert_Mode open/close (Req 15.2, 15.4, 15.5)", () => {
  it("restores the same step, case and fault on close", () => {
    let s = ready();
    for (let i = 0; i < 3; i++) s = appReducer(s, { type: "guided/advance" });
    s = appReducer(s, { type: "guided/applyFault", fault });
    const story = s.guided;
    s = appReducer(s, { type: "openExpert", view: "ward", recordId: "rec1" });
    expect(s.view).toBe("ward");
    expect(s.selectedRecordId).toBe("rec1");
    s = appReducer(s, { type: "setView", view: "grid" });
    s = appReducer(s, { type: "openExpert", view: "lab" });
    s = appReducer(s, { type: "closeExpert" });
    expect(s.view).toBe("guided");
    expect(s.guided).toBe(story);
    expect(s.guidedReturn).toBeNull();
  });

  it("closeExpert is a no-op on the story", () => {
    expect(appReducer(initialState, { type: "closeExpert" })).toBe(initialState);
  });
});

describe("scene hotkeys (Req 15.6, 16.7)", () => {
  const body = { tagName: "BODY" };

  it("maps 1-4 and ignores text inputs, modifiers and repeats", () => {
    expect([1, 2, 3, 4].map((n) => sceneKeyFor({ key: String(n), target: body }))).toEqual([1, 2, 3, 4]);
    expect(sceneKeyFor({ key: "5", target: body })).toBeNull();
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(sceneKeyFor({ key: "1", target: { tagName } })).toBeNull();
    }
    expect(sceneKeyFor({ key: "1", target: body, metaKey: true })).toBeNull();
    expect(sceneKeyFor({ key: "1", target: body, repeat: true })).toBeNull();
  });

  const rec = {
    recordId: "r1",
    channels: [
      { name: "II", role: "ECG" as const, samples: new Float64Array(0) },
      { name: "ABP", role: "ABP" as const, samples: new Float64Array(0) },
    ],
  };

  const run = (s: AppState, scene: 1 | 2 | 3 | 4, r = rec as typeof rec | null) =>
    sceneActions(scene, s, r).reduce(appReducer, s);

  it("1 and 2 open the Ward on the verified record and start the replay", () => {
    const s = run(initialState, 1);
    expect(s.view).toBe("ward");
    expect(s.selectedRecordId).toBe("r1");
    expect(s.replay.playing).toBe(true);
    expect(s.guidedReturn).toBe(initialState.guided);
  });

  it("3 opens the Lab with noise on the grid target, 3 again switches to ghost pulse", () => {
    const first = run(initialState, 3);
    expect(first.view).toBe("lab");
    expect(first.possession).toMatchObject({ channel: "ABP", family: "noise" });
    const second = run(first, 3);
    expect(second.possession.family).toBe("ghostPulse");
    expect(run(second, 3).possession.family).toBe("noise");
  });

  it("4 opens the grid, 4 again the Horde", () => {
    const grid = run(initialState, 4);
    expect(grid.view).toBe("grid");
    expect(run(grid, 4).view).toBe("horde");
    expect(run(run(grid, 4), 4).view).toBe("grid");
  });

  it("closing after a scene hotkey returns to the story", () => {
    expect(appReducer(run(initialState, 4), { type: "closeExpert" }).view).toBe("guided");
  });
});
