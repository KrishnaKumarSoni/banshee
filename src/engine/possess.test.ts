import { describe, expect, it } from "vitest";
import { detectBeats } from "./beats";
import {
  applyGridPossession,
  disconnect,
  freeze,
  ghostBeatTimes,
  ghostPulse,
  GRID_CONDITION,
  GRID_POSSESSIONS,
  gridTargetChannel,
  noise,
  startIndex,
} from "./possess";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, ProcessedRecord, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;

function wave(name: string, role: Role, seed: number, base: number, amp: number): Channel {
  const rng = createRng(seed);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) s[i] = base + amp * Math.sin((2 * Math.PI * i) / FS) + 0.01 * rng.normal();
  return { name, role, samples: s };
}

function record(): ProcessedRecord {
  return {
    recordId: "syn1",
    label: true,
    split: "dev",
    fs: 125,
    channels: [wave("II", "ECG", 1, 0, 0.5), wave("ABP", "ABP", 2, 80, 20), wave("PLETH", "PLETH", 3, 1, 0.5)],
  };
}

const copy = (r: ProcessedRecord) => r.channels.map((c) => Float64Array.from(c.samples));
const START = 14.0;
const S0 = 1750; // 14.0 s * 125 Hz

describe("possessions", () => {
  it("maps start time to the first sample at or after it", () => {
    expect(startIndex(14.0, N)).toBe(1750);
    expect(startIndex(14.001, N)).toBe(1751);
    expect(startIndex(0, N)).toBe(0);
    expect(startIndex(30, N)).toBe(N);
    expect(startIndex(-5, N)).toBe(0);
    expect(startIndex(99, N)).toBe(N);
    expect(startIndex(NaN, N)).toBe(0);
  });

  for (const fn of GRID_POSSESSIONS) {
    it(`${fn.family}: pure, local to target from start, keeps sample counts, deterministic`, () => {
      const rec = record();
      const before = copy(rec);
      const out = fn(rec, "ABP", START, 1, 42, { rateBpm: 90, jitter: 0 });
      // Input untouched.
      rec.channels.forEach((c, k) => expect(c.samples).toEqual(before[k]));
      expect(out).not.toBe(rec);
      // Non-target channels and pre-start samples unchanged; counts kept.
      expect(out.channels.map((c) => c.name)).toEqual(["II", "ABP", "PLETH"]);
      out.channels.forEach((c, k) => expect(c.samples.length).toBe(before[k]!.length));
      expect(out.channels[0]!.samples).toEqual(before[0]);
      expect(out.channels[2]!.samples).toEqual(before[2]);
      expect(out.channels[1]!.samples.subarray(0, S0)).toEqual(before[1]!.subarray(0, S0));
      expect(out.channels[1]!.samples.subarray(S0)).not.toEqual(before[1]!.subarray(S0));
      // Same arguments, same output.
      const again = fn(rec, "ABP", START, 1, 42, { rateBpm: 90, jitter: 0 });
      expect(again.channels[1]!.samples).toEqual(out.channels[1]!.samples);
      // Label and split carried through.
      expect(out.label).toBe(rec.label);
      expect(out.split).toBe(rec.split);
    });
  }

  it("leaves samples after Onset untouched", () => {
    const rec = record();
    const long = new Float64Array(N + 100).fill(7);
    rec.channels[1] = { name: "ABP", role: "ABP", samples: long };
    for (const fn of GRID_POSSESSIONS) {
      const out = fn(rec, "ABP", 0, 1, 5);
      expect(Array.from(out.channels[1]!.samples.subarray(N))).toEqual(new Array(100).fill(7));
    }
  });

  it("disconnect sets target samples from start to Onset to 0", () => {
    const out = disconnect(record(), "ABP", START, 1, 1);
    expect(out.channels[1]!.samples.subarray(S0).every((v) => v === 0)).toBe(true);
  });

  it("freeze holds the last value before start, or the first sample at record start", () => {
    const rec = record();
    const held = rec.channels[1]!.samples[S0 - 1]!;
    const out = freeze(rec, "ABP", START, 1, 1);
    expect(out.channels[1]!.samples.subarray(S0).every((v) => v === held)).toBe(true);
    const whole = freeze(rec, "ABP", 0, 1, 1);
    const first = rec.channels[1]!.samples[0]!;
    expect(whole.channels[1]!.samples.every((v) => v === first)).toBe(true);
  });

  it("noise amplitude scales with strength and is zero at strength 0", () => {
    const rec = record();
    const dev = (k: number) => {
      const out = noise(rec, "ABP", START, k, 9).channels[1]!.samples;
      let s = 0;
      for (let i = S0; i < N; i++) s += (out[i]! - rec.channels[1]!.samples[i]!) ** 2;
      return Math.sqrt(s / (N - S0));
    };
    expect(dev(0)).toBe(0);
    const weak = dev(0.25);
    const strong = dev(1);
    expect(strong).toBeGreaterThan(3 * weak);
    // Strong: noise RMS comparable to the reference amplitude (~40 mmHg peak-to-peak).
    expect(strong).toBeGreaterThan(20);
    // Different seeds differ.
    expect(noise(rec, "ABP", START, 1, 9).channels[1]!.samples).not.toEqual(
      noise(rec, "ABP", START, 1, 10).channels[1]!.samples,
    );
  });

  it("ghost pulse at jitter 0 has identical intervals and is detected at the given rate", () => {
    for (const rateBpm of [30, 80, 200]) {
      const beats = ghostBeatTimes(START, 3, { rateBpm, jitter: 0 });
      const period = 60 / rateBpm;
      for (let k = 1; k < beats.length; k++) {
        expect(Math.abs(beats[k]! - beats[k - 1]! - period)).toBeLessThan(1 / FS);
      }
      expect(beats[0]!).toBeGreaterThanOrEqual(START);
      expect(beats[beats.length - 1]!).toBeLessThan(SPEC.ONSET_SEC);
    }
    const out = ghostPulse(record(), "ABP", 0, 1, 3, { rateBpm: 80, jitter: 0 });
    const detected = detectBeats(out.channels[1]!).filter((t) => t >= START);
    const rate = (60 * (detected.length - 1)) / (detected[detected.length - 1]! - detected[0]!);
    expect(Math.abs(rate - 80)).toBeLessThan(3);
  });

  it("ghost pulse clamps rate and jitter into the spec ranges", () => {
    const a = ghostBeatTimes(START, 1, { rateBpm: 1000, jitter: 5 });
    const b = ghostBeatTimes(START, 1, { rateBpm: 200, jitter: 0.2 });
    expect(a).toEqual(b);
  });

  it("an unknown channel leaves every channel unchanged", () => {
    const rec = record();
    const out = noise(rec, "nope", START, 1, 1);
    out.channels.forEach((c, k) => expect(c.samples).toEqual(rec.channels[k]!.samples));
  });
});

describe("verification grid", () => {
  it("lists exactly the 4 grid possessions in order", () => {
    expect(GRID_POSSESSIONS.map((f) => f.family)).toEqual(["disconnect", "noise", "freeze", "ghostPulse"]);
  });

  it("uses Assumption 10 parameters", () => {
    expect(GRID_CONDITION.startSec).toBe(14);
    expect(GRID_CONDITION.strength).toBe(1);
    expect(GRID_CONDITION.seed).toBe(2015);
    expect(GRID_CONDITION.ghost.jitter).toBe(0);
  });

  it("targets ABP, else PLETH, else the first ECG lead", () => {
    const rec = record();
    expect(gridTargetChannel(rec)).toBe("ABP");
    expect(gridTargetChannel({ channels: rec.channels.filter((c) => c.role !== "ABP") })).toBe("PLETH");
    expect(gridTargetChannel({ channels: [rec.channels[0]!] })).toBe("II");
    expect(gridTargetChannel({ channels: [] })).toBeNull();
  });

  it("applyGridPossession equals calling the function with the grid parameters", () => {
    const rec = record();
    const c = GRID_CONDITION;
    for (const fn of GRID_POSSESSIONS) {
      expect(applyGridPossession(rec, fn)).toEqual(fn(rec, "ABP", c.startSec, c.strength, c.seed, c.ghost));
    }
  });
});
