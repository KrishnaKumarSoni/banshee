import { describe, expect, it } from "vitest";
import { GRID_POSSESSIONS } from "../../engine/index";
import { appReducer, initialState } from "../../state";
import {
  clampJitter,
  clampRateBpm,
  clampStartSec,
  clampStrength,
  initialPossession,
  LAB_FAMILIES,
  normalizeSeed,
  possessionReducer,
  rerollSeed,
  toPossessionConfig,
  type LabPossession,
} from "../possessionConfig";

describe("possession clamps (Req 7.1, Assumption 8)", () => {
  it("snaps start to the 0.5 s grid inside [0, 30]", () => {
    expect(clampStartSec(12.26)).toBe(12.5);
    expect(clampStartSec(12.24)).toBe(12);
    expect(clampStartSec(-3)).toBe(0);
    expect(clampStartSec(-0.1)).toBe(0);
    expect(Object.is(clampStartSec(-0.1), -0)).toBe(false);
    expect(clampStartSec(31)).toBe(30);
    expect(clampStartSec(Infinity)).toBe(30);
    expect(clampStartSec(NaN, 7.5)).toBe(7.5);
  });

  it("clamps strength to [0, 1], rate to [30, 200] bpm and jitter to [0, 0.20]", () => {
    expect(clampStrength(1.4)).toBe(1);
    expect(clampStrength(-0.2)).toBe(0);
    expect(clampStrength(0.35)).toBe(0.35);
    expect(clampRateBpm(10)).toBe(30);
    expect(clampRateBpm(250)).toBe(200);
    expect(clampRateBpm(88)).toBe(88);
    expect(clampJitter(0.5)).toBe(0.2);
    expect(clampJitter(-1)).toBe(0);
    expect(clampJitter(0.07)).toBe(0.07);
  });

  it("keeps the previous value for NaN input", () => {
    expect(clampStrength(NaN, 0.4)).toBe(0.4);
    expect(clampRateBpm(NaN, 90)).toBe(90);
    expect(clampJitter(NaN, 0.1)).toBe(0.1);
  });
});

describe("seed (fixed per session, reroll)", () => {
  it("starts on the session seed and rerolls deterministically to a different seed", () => {
    expect(initialState.possession.seed).toBe(initialPossession.seed);
    const a = rerollSeed(13);
    expect(a).not.toBe(13);
    expect(rerollSeed(13)).toBe(a);
    expect(Number.isInteger(a) && a >= 0 && a <= 0xffffffff).toBe(true);
    expect(normalizeSeed(-1)).toBe(0xffffffff);
    expect(normalizeSeed(NaN, 5)).toBe(5);
  });
});

describe("possessionReducer", () => {
  const run = (s: LabPossession, ...as: Parameters<typeof possessionReducer>[1][]) =>
    as.reduce(possessionReducer, s);

  it("offers exactly the engine's four GRID_POSSESSIONS and rejects others", () => {
    expect(LAB_FAMILIES).toEqual(GRID_POSSESSIONS.map((f) => f.family));
    expect(LAB_FAMILIES).toEqual(["disconnect", "noise", "freeze", "ghostPulse"]);
    const s = possessionReducer(initialPossession, { type: "possession/family", family: "pulseShapedNoise" as never });
    expect(s).toBe(initialPossession);
    expect(possessionReducer(initialPossession, { type: "possession/family", family: "ghostPulse" }).family).toBe(
      "ghostPulse",
    );
  });

  it("clamps every raw control input", () => {
    const s = run(
      initialPossession,
      { type: "possession/start", sec: 42 },
      { type: "possession/strength", value: 9 },
      { type: "possession/rate", bpm: 5 },
      { type: "possession/jitter", value: 0.9 },
    );
    expect(s).toMatchObject({ startSec: 30, strength: 1, ghost: { rateBpm: 30, jitter: 0.2 } });
  });

  it("keeps a channel the record has, else picks the record's first channel", () => {
    let s = possessionReducer(initialPossession, { type: "possession/channels", names: ["II", "ABP"] });
    expect(s.channel).toBe("II");
    s = possessionReducer(s, { type: "possession/channel", channel: "ABP" });
    expect(possessionReducer(s, { type: "possession/channels", names: ["V", "ABP"] }).channel).toBe("ABP");
    expect(possessionReducer(s, { type: "possession/channels", names: ["PLETH"] }).channel).toBe("PLETH");
    expect(possessionReducer(s, { type: "possession/channels", names: [] }).channel).toBeNull();
  });

  it("is wired into the app reducer and yields a config only once a channel is chosen", () => {
    expect(toPossessionConfig(initialState.possession)).toBeNull();
    let app = appReducer(initialState, { type: "possession/channels", names: ["ABP"] });
    app = appReducer(app, { type: "possession/reroll" });
    expect(app.possession.channel).toBe("ABP");
    expect(app.possession.seed).toBe(rerollSeed(initialPossession.seed));
    expect(toPossessionConfig(app.possession)).toMatchObject({ channel: "ABP", family: "noise" });
    // Unrelated actions leave the possession slice alone.
    expect(appReducer(app, { type: "toggleMute" }).possession).toBe(app.possession);
  });
});
