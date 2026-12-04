import { afterEach, describe, expect, it } from "vitest";
import {
  decide,
  detectBeats,
  disconnect,
  DISPLAY_LABELS,
  freeze,
  ghostPulse,
  naiveFilter,
  noise,
  type ProcessedRecord,
} from "../engine/index";
import {
  analyse,
  analysePossessed,
  bannerText,
  clearAnalysisCache,
  gridPossession,
  possessionKey,
  toEngineInput,
  type PossessionConfig,
} from "./analysis";

const N = 3750;
function makeRecord(id: string, label = true): ProcessedRecord {
  const ecg = new Float64Array(N);
  const abp = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const tSec = i / 125;
    abp[i] = 90 + 20 * Math.max(0, Math.sin(2 * Math.PI * 1.2 * tSec)) ** 3;
  }
  return {
    recordId: id,
    label,
    split: "dev",
    fs: 125,
    channels: [
      { name: "II", role: "ECG", samples: ecg },
      { name: "ABP", role: "ABP", samples: abp },
    ],
  };
}

afterEach(() => clearAnalysisCache());

describe("analysis adapter", () => {
  it("toEngineInput carries only recordId and channels", () => {
    const rec = makeRecord("x1");
    const input = toEngineInput(rec);
    expect(Object.keys(input).sort()).toEqual(["channels", "recordId"]);
    expect(input.channels).toBe(rec.channels);
  });

  it("bannerText is the engine display label", () => {
    expect(bannerText("RETAIN")).toBe(DISPLAY_LABELS.RETAIN);
    expect(bannerText("SUPPRESS")).toBe(DISPLAY_LABELS.SUPPRESS);
  });

  it("analyse returns the engine's decision, naive result and beats per channel", () => {
    const rec = makeRecord("x2");
    const a = analyse(rec);
    if (!a.ok) throw new Error(a.message);
    const d = decide(toEngineInput(rec));
    expect(a.verdict).toBe(d.verdict);
    expect(a.explanation).toEqual(d.explanation);
    expect(a.naive).toEqual(naiveFilter(toEngineInput(rec)));
    expect(Object.keys(a.beats).sort()).toEqual(["ABP", "II"]);
  });

  it("memoizes by recordId and possession key", () => {
    const rec = makeRecord("x3");
    expect(analyse(rec)).toBe(analyse(rec));
    expect(analyse(rec, "other")).not.toBe(analyse(rec));
  });

  it("label does not change the result", () => {
    const a = analyse(makeRecord("x4", true));
    clearAnalysisCache();
    const b = analyse(makeRecord("x4", false));
    expect(b).toEqual(a);
  });

  it("returns an error result with no verdict when the engine throws", () => {
    const bad = { ...makeRecord("x5"), channels: null } as unknown as ProcessedRecord;
    const r = analyse(bad);
    expect(r.ok).toBe(false);
    expect("verdict" in r).toBe(false);
    if (!r.ok) expect(r.message).toContain("Engine error");
  });
});

const baseConfig: PossessionConfig = {
  channel: "ABP",
  family: "noise",
  startSec: 14,
  strength: 1,
  ghost: { rateBpm: 80, jitter: 0.05 },
  seed: 2015,
};

/** Deep snapshot of a record (typed arrays copied) for before/after comparison. */
const snapshot = (r: ProcessedRecord) => ({
  ...r,
  channels: r.channels.map((c) => ({ ...c, samples: Array.from(c.samples) })),
});

describe("analysePossessed", () => {
  it("maps each family to the engine's GRID_POSSESSIONS function", () => {
    expect(gridPossession("disconnect")).toBe(disconnect);
    expect(gridPossession("noise")).toBe(noise);
    expect(gridPossession("freeze")).toBe(freeze);
    expect(gridPossession("ghostPulse")).toBe(ghostPulse);
  });

  it("never mutates the clean record, for every family", () => {
    const clean = makeRecord("p1");
    const before = snapshot(clean);
    const channelRefs = clean.channels.map((c) => c.samples);
    for (const family of ["disconnect", "noise", "freeze", "ghostPulse"] as const) {
      const r = analysePossessed(clean, { ...baseConfig, family });
      expect(r.ok).toBe(true);
      expect(r.possessed).not.toBe(clean);
    }
    expect(snapshot(clean)).toEqual(before);
    clean.channels.forEach((c, i) => expect(c.samples).toBe(channelRefs[i]));
    // The clean analysis is still the clean one.
    const a = analyse(clean);
    if (!a.ok) throw new Error(a.message);
    expect(a.verdict).toBe(decide(toEngineInput(clean)).verdict);
  });

  it("results come from the engine possession, decide, naiveFilter and detectBeats", () => {
    const clean = makeRecord("p2");
    for (const family of ["disconnect", "noise", "freeze", "ghostPulse"] as const) {
      const c = { ...baseConfig, family };
      const r = analysePossessed(clean, c);
      if (!r.ok || !r.possessed) throw new Error(r.ok ? "no record" : r.message);
      const fn = gridPossession(family)!;
      const expected = fn(clean, c.channel, c.startSec, c.strength, c.seed, c.ghost);
      expect(snapshot(r.possessed)).toEqual(snapshot(expected));
      const input = toEngineInput(expected);
      const d = decide(input);
      expect(r.verdict).toBe(d.verdict);
      expect(r.explanation).toEqual(d.explanation);
      expect(r.naive).toEqual(naiveFilter(input));
      for (const ch of expected.channels) expect(r.beats[ch.name]).toEqual(detectBeats(ch));
      expect(r.config).toEqual(c);
    }
  });

  it("uses the shown seed", () => {
    const clean = makeRecord("p3");
    const a = analysePossessed(clean, { ...baseConfig, seed: 1 });
    const b = analysePossessed(clean, { ...baseConfig, seed: 2 });
    if (!a.possessed || !b.possessed) throw new Error("no record");
    const abp = (r: ProcessedRecord) => Array.from(r.channels[1]!.samples);
    expect(abp(a.possessed)).not.toEqual(abp(b.possessed));
    expect(abp(a.possessed)).toEqual(
      Array.from(noise(clean, "ABP", 14, 1, 1).channels[1]!.samples),
    );
  });

  it("memo key distinguishes every config field", () => {
    const variants: PossessionConfig[] = [
      { ...baseConfig, channel: "II" },
      { ...baseConfig, family: "freeze" },
      { ...baseConfig, startSec: 14.5 },
      { ...baseConfig, strength: 0.5 },
      { ...baseConfig, ghost: { ...baseConfig.ghost, rateBpm: 81 } },
      { ...baseConfig, ghost: { ...baseConfig.ghost, jitter: 0.1 } },
      { ...baseConfig, seed: 2016 },
    ];
    const keys = new Set([baseConfig, ...variants].map(possessionKey));
    expect(keys.size).toBe(variants.length + 1);
    expect(possessionKey({ ...baseConfig, ghost: { ...baseConfig.ghost } })).toBe(
      possessionKey(baseConfig),
    );

    const clean = makeRecord("p4");
    const first = analysePossessed(clean, baseConfig);
    expect(analysePossessed(clean, { ...baseConfig, ghost: { ...baseConfig.ghost } })).toBe(first);
    for (const v of variants) expect(analysePossessed(clean, v)).not.toBe(first);
  });

  it("possessed and clean memo entries never collide", () => {
    const clean = makeRecord("p5");
    const c = analyse(clean);
    const p = analysePossessed(clean, { ...baseConfig, family: "disconnect" });
    expect(p).not.toBe(c);
    expect(analyse(clean)).toBe(c);
  });

  it("toEngineInput of the possessed record still carries only recordId and channels", () => {
    const r = analysePossessed(makeRecord("p6"), baseConfig);
    if (!r.possessed) throw new Error("no record");
    expect(Object.keys(toEngineInput(r.possessed)).sort()).toEqual(["channels", "recordId"]);
  });

  it("returns an error with no verdict for an unknown family", () => {
    const bad = { ...baseConfig, family: "pulseShapedNoise" } as unknown as PossessionConfig;
    const r = analysePossessed(makeRecord("p7"), bad);
    expect(r.ok).toBe(false);
    expect("verdict" in r).toBe(false);
    expect(r.possessed).toBeNull();
  });
});
