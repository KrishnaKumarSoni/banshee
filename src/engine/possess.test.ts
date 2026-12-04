import { describe, expect, it } from "vitest";
import { detectBeats } from "./beats";
import {
  applyGridPossession,
  ATTACK_FAMILIES,
  disconnect,
  freeze,
  ghostBeatTimes,
  ghostPulse,
  GRID_CONDITION,
  GRID_POSSESSIONS,
  gridTargetChannel,
  noise,
  pulseShapedNoise,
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

  it("ghost pulse with jitter > 0 varies intervals within [period(1-j), period(1+j)]", () => {
    for (const rateBpm of [30, 80, 200]) {
      for (const jitter of [0.05, 0.2]) {
        const period = 60 / rateBpm;
        const beats = ghostBeatTimes(0, 7, { rateBpm, jitter });
        const rr = beats.slice(1).map((t, k) => t - beats[k]!);
        expect(rr.length).toBeGreaterThan(5);
        for (const d of rr) {
          expect(d).toBeGreaterThanOrEqual(period * (1 - jitter) - 1e-9);
          expect(d).toBeLessThanOrEqual(period * (1 + jitter) + 1e-9);
        }
        // Not periodic: intervals spread by more than one sample.
        expect(Math.max(...rr) - Math.min(...rr)).toBeGreaterThan(1 / FS);
      }
    }
  });

  it("ghost pulse jitter is deterministic per seed and keeps the mean rate near rateBpm", () => {
    const p = { rateBpm: 80, jitter: 0.2 };
    expect(ghostBeatTimes(0, 11, p)).toEqual(ghostBeatTimes(0, 11, p));
    expect(ghostBeatTimes(0, 11, p)).not.toEqual(ghostBeatTimes(0, 12, p));
    const rec = record();
    expect(ghostPulse(rec, "ABP", 0, 1, 11, p)).toEqual(ghostPulse(rec, "ABP", 0, 1, 11, p));
    let sum = 0;
    let n = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const beats = ghostBeatTimes(0, seed, p);
      sum += beats[beats.length - 1]! - beats[0]!;
      n += beats.length - 1;
    }
    const meanRate = 60 / (sum / n);
    expect(Math.abs(meanRate - 80)).toBeLessThan(80 * 0.02);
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

/** Fraction of (mean-removed) signal power at DFT bins inside [lo, hi] Hz. */
function bandPowerFraction(x: Float64Array, lo: number, hi: number): number {
  const L = x.length;
  const mean = x.reduce((s, v) => s + v, 0) / L;
  let inBand = 0;
  let total = 0;
  for (let m = 1; m <= Math.floor(L / 2); m++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < L; i++) {
      const ph = (2 * Math.PI * m * i) / L;
      re += (x[i]! - mean) * Math.cos(ph);
      im -= (x[i]! - mean) * Math.sin(ph);
    }
    const p = re * re + im * im;
    const f = (m * FS) / L;
    total += p;
    if (f >= lo && f <= hi) inBand += p;
  }
  return inBand / total;
}

describe("pulse-shaped noise (Horde and tests only)", () => {
  it("is pure, local to the target from start, keeps sample counts, and is deterministic", () => {
    const rec = record();
    const before = copy(rec);
    const out = pulseShapedNoise(rec, "ABP", START, 1, 42);
    rec.channels.forEach((c, k) => expect(c.samples).toEqual(before[k]));
    expect(out).not.toBe(rec);
    out.channels.forEach((c, k) => expect(c.samples.length).toBe(before[k]!.length));
    expect(out.channels[0]!.samples).toEqual(before[0]);
    expect(out.channels[2]!.samples).toEqual(before[2]);
    expect(out.channels[1]!.samples.subarray(0, S0)).toEqual(before[1]!.subarray(0, S0));
    expect(out.channels[1]!.samples.subarray(S0)).not.toEqual(before[1]!.subarray(S0));
    expect(pulseShapedNoise(rec, "ABP", START, 1, 42)).toEqual(out);
    expect(pulseShapedNoise(rec, "ABP", START, 1, 43).channels[1]!.samples).not.toEqual(
      out.channels[1]!.samples,
    );
    expect(out.label).toBe(rec.label);
    expect(out.split).toBe(rec.split);
  });

  it("replaces samples with noise whose energy lies in 0.5-3 Hz", () => {
    const rec = record();
    // Over the full record the tones are exactly on the DFT grid: all power in band.
    const whole = pulseShapedNoise(rec, "ABP", 0, 1, 5).channels[1]!.samples;
    expect(bandPowerFraction(whole, 0.5, 3)).toBeGreaterThan(0.999);
    // Over the last 16 s, a little leaks through the window edges; most stays in band.
    const tail = pulseShapedNoise(rec, "ABP", START, 1, 5).channels[1]!.samples.slice(S0);
    expect(bandPowerFraction(tail, 0.5, 3)).toBeGreaterThan(0.9);
    // Replaces, not adds: the underlying 1 Hz sine is gone, so strength 0 is flat.
    const flat = pulseShapedNoise(rec, "ABP", START, 0, 5).channels[1]!.samples.subarray(S0);
    expect(new Set(flat).size).toBe(1);
  });

  it("amplitude scales with strength and the Reference_Segment amplitude", () => {
    const rec = record();
    const sd = (k: number, ch: number, name: string) => {
      const x = pulseShapedNoise(rec, name, 0, k, 8).channels[ch]!.samples;
      const m = x.reduce((s, v) => s + v, 0) / x.length;
      return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / x.length);
    };
    expect(sd(1, 1, "ABP")).toBeCloseTo(2 * sd(0.5, 1, "ABP"), 6);
    // ABP reference amplitude is 40x PLETH's (40 vs 1 peak-to-peak), so is the noise.
    expect(sd(1, 1, "ABP") / sd(1, 2, "PLETH")).toBeGreaterThan(30);
    expect(sd(1, 1, "ABP") / sd(1, 2, "PLETH")).toBeLessThan(50);
  });

  it("leaves samples after Onset untouched", () => {
    const rec = record();
    rec.channels[1] = { name: "ABP", role: "ABP", samples: new Float64Array(N + 100).fill(7) };
    const out = pulseShapedNoise(rec, "ABP", 0, 1, 5);
    expect(Array.from(out.channels[1]!.samples.subarray(N))).toEqual(new Array(100).fill(7));
  });
});

describe("attack families", () => {
  it("lists all 5 families: the 4 grid possessions, then pulse-shaped noise", () => {
    expect(ATTACK_FAMILIES.map((f) => f.family)).toEqual([
      "disconnect",
      "noise",
      "freeze",
      "ghostPulse",
      "pulseShapedNoise",
    ]);
    expect(ATTACK_FAMILIES.slice(0, 4)).toEqual(GRID_POSSESSIONS);
  });

  it("keeps pulse-shaped noise out of the verification grid", () => {
    expect(GRID_POSSESSIONS).not.toContain(pulseShapedNoise);
    expect(GRID_POSSESSIONS.map((f) => f.family as string)).not.toContain("pulseShapedNoise");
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
