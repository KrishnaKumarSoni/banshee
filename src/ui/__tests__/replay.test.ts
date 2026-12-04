import { describe, expect, it } from "vitest";
import { appReducer, initialState, type AppState } from "../../state";
import { hotkeyFor } from "../hotkeys";
import {
  CARD_INTERVAL_MS,
  FIRST_CARD_DELAY_MS,
  initialReplay,
  nextSequenceStep,
  replayReducer,
  reportVisibility,
  type ReplayState,
} from "../replay";

/** Runs the timed steps to the end, returning each (time, phase, revealed). */
function runSequence(start: ReplayState, count: number) {
  let s = start;
  let now = 0;
  const log: { at: number; phase: string; revealed: number }[] = [];
  for (let guard = 0; guard < 100; guard++) {
    const step = nextSequenceStep(s, count);
    if (!step) break;
    now += step.delayMs;
    s = replayReducer(s, step.action);
    log.push({ at: now, phase: s.phase, revealed: s.revealed });
  }
  return { end: s, log };
}

const atOnset = (): ReplayState => {
  const s = replayReducer(initialReplay, { type: "replay/select", autoplay: true });
  return replayReducer(s, { type: "replay/onset", run: s.run });
};

describe("replay sequence (Req 4.1, 4.2, 4.4, 4.8)", () => {
  it("defaults to 3x and idle", () => {
    expect(initialReplay.speed).toBe(3);
    expect(initialReplay.phase).toBe("idle");
  });

  it("onset raises the alarm and stops the Sweep", () => {
    const s = atOnset();
    expect(s.phase).toBe("alarm");
    expect(s.playing).toBe(false);
    expect(s.cursorSec).toBe(30);
  });

  it("reveals each card in order, >= 300 ms apart, then the rule, then the verdict", () => {
    const { end, log } = runSequence(atOnset(), 3);
    expect(log.map((e) => `${e.phase}:${e.revealed}`)).toEqual([
      "witnesses:1",
      "witnesses:2",
      "witnesses:3",
      "rule:3",
      "verdict:3",
    ]);
    expect(log[0]!.at).toBe(FIRST_CARD_DELAY_MS);
    for (let i = 1; i < 3; i++) expect(log[i]!.at - log[i - 1]!.at).toBeGreaterThanOrEqual(300);
    expect(CARD_INTERVAL_MS).toBeGreaterThanOrEqual(300);
    expect(end.phase).toBe("verdict");
    expect(reportVisibility(end)).toEqual({ showResult: true, revealCount: 3, showRule: true, showVerdict: true });
  });

  it("goes straight to the rule when there are no reports (engine error)", () => {
    const { log } = runSequence(atOnset(), 0);
    expect(log.map((e) => e.phase)).toEqual(["rule", "verdict"]);
  });

  it("Skip reaches the same end state as an unskipped run, from any phase", () => {
    const count = 4;
    const unskipped = runSequence(atOnset(), count).end;
    const sweeping = replayReducer(initialReplay, { type: "replay/select", autoplay: true });
    const skipped = replayReducer(sweeping, { type: "replay/skip", count });
    expect(skipped).toEqual(unskipped);
    // Skip mid-witnesses too.
    const mid = replayReducer(atOnset(), { type: "replay/reveal", run: 1, count });
    expect(replayReducer(mid, { type: "replay/skip", count })).toEqual(unskipped);
    // Skip at the verdict changes nothing.
    expect(replayReducer(unskipped, { type: "replay/skip", count })).toBe(unskipped);
    expect(nextSequenceStep(unskipped, count)).toBeNull();
  });

  it("ignores steps from a stale run", () => {
    const s = atOnset();
    const restarted = replayReducer(s, { type: "replay/restart" });
    expect(restarted.run).toBe(s.run + 1);
    expect(replayReducer(restarted, { type: "replay/onset", run: s.run })).toBe(restarted);
    expect(replayReducer(s, { type: "replay/reveal", run: s.run - 1, count: 2 })).toBe(s);
  });

  it("toggle plays, pauses, resumes, and after the verdict starts a fresh run", () => {
    let s = replayReducer(initialReplay, { type: "replay/toggle" });
    expect(s).toMatchObject({ phase: "sweeping", playing: true });
    s = replayReducer(s, { type: "replay/cursor", sec: 12.3 });
    s = replayReducer(s, { type: "replay/toggle" });
    expect(s).toMatchObject({ phase: "sweeping", playing: false, cursorSec: 12.3 });
    s = replayReducer(s, { type: "replay/toggle" });
    expect(s.playing).toBe(true);
    const done = replayReducer(s, { type: "replay/skip", count: 2 });
    const again = replayReducer(done, { type: "replay/toggle" });
    expect(again).toMatchObject({ phase: "sweeping", playing: true, cursorSec: 0, revealed: 0, run: done.run + 1 });
  });

  it("offers only 1x/2x/3x/6x and clamps the cursor", () => {
    let s = replayReducer(initialReplay, { type: "replay/speed", speed: 6 });
    expect(s.speed).toBe(6);
    expect(replayReducer(s, { type: "replay/speed", speed: 5 as never })).toBe(s);
    s = replayReducer(s, { type: "replay/cursor", sec: 99 });
    expect(s.cursorSec).toBe(30);
  });
});

describe("app reducer: record selection and Space", () => {
  const ward: AppState = { ...initialState, view: "ward" };

  it("selectRecord sets the record and starts a fresh run", () => {
    const s = appReducer(ward, { type: "selectRecord", id: "a103l", autoplay: true });
    expect(s.selectedRecordId).toBe("a103l");
    expect(s.replay).toMatchObject({ phase: "sweeping", playing: true, run: ward.replay.run + 1 });
    const quiet = appReducer(ward, { type: "selectRecord", id: "a103l", autoplay: false });
    expect(quiet.replay).toMatchObject({ phase: "idle", playing: false });
  });

  it("Space maps to togglePlay except on editable or activatable targets (Req 12.6, 12.7)", () => {
    const body = { tagName: "BODY" };
    expect(hotkeyFor({ key: " ", target: body })).toBe("togglePlay");
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]) {
      expect(hotkeyFor({ key: " ", target: { tagName } })).toBeNull();
    }
    expect(hotkeyFor({ key: " ", target: { tagName: "DIV", getAttribute: () => "button" } as never })).toBeNull();
    expect(hotkeyFor({ key: " ", target: body, repeat: true })).toBeNull();
  });
});
