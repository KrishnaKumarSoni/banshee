import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { detectBeats } from "./beats";
import { decode } from "./codec";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const dataDir = fileURLToPath(new URL("../../public/data/", import.meta.url));
const readJson = (file: string): unknown => JSON.parse(readFileSync(dataDir + file, "utf8"));

const gauss = (t: number, mu: number, sigma: number) =>
  Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

/** Beat times at a fixed rate, first beat at 0.5 s. */
function beatTimes(bpm: number): number[] {
  const rr = 60 / bpm;
  const out: number[] = [];
  for (let t = 0.5; t < SPEC.ONSET_SEC - 0.2; t += rr) out.push(t);
  return out;
}

function syntheticEcg(bpm: number, seed = 1): { ch: Channel; truth: number[] } {
  const rng = createRng(seed);
  const truth = beatTimes(bpm);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = 0.1 * Math.sin(2 * Math.PI * 0.3 * t) + 0.02 * rng.normal();
    for (const b of truth) {
      if (Math.abs(t - b) > 0.6) continue;
      v += gauss(t, b, 0.012) - 0.15 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.22, 0.04);
    }
    s[i] = v;
  }
  return { ch: { name: "II", role: "ECG", samples: s }, truth };
}

/** Pressure-like pulse: systolic peak 0.1 s after each beat, plus a dicrotic bump. */
function syntheticPulse(bpm: number, role: Role, seed = 2): { ch: Channel; truth: number[] } {
  const rng = createRng(seed);
  const beats = beatTimes(bpm);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = 80 + 0.5 * rng.normal();
    for (const b of beats) {
      if (Math.abs(t - b) > 1) continue;
      v += 40 * gauss(t, b + 0.1, 0.06) + 8 * gauss(t, b + 0.3, 0.04);
    }
    s[i] = v;
  }
  return { ch: { name: role, role, samples: s }, truth: beats.map((b) => b + 0.1) };
}

function expectRefractory(beats: number[]) {
  for (let i = 1; i < beats.length; i++) {
    expect(beats[i]! - beats[i - 1]!).toBeGreaterThanOrEqual(SPEC.REFRACTORY_SEC);
  }
}

/** Fraction of true beats with a detection within 0.1 s. */
function matchedFraction(found: number[], truth: number[]): number {
  return truth.filter((t) => found.some((f) => Math.abs(f - t) <= 0.1)).length / truth.length;
}

describe("detectBeats on synthetic signals", () => {
  it.each([60, 120])("ECG at %i bpm finds about the right beats", (bpm) => {
    const { ch, truth } = syntheticEcg(bpm);
    const found = detectBeats(ch);
    expect(Math.abs(found.length - truth.length)).toBeLessThanOrEqual(1);
    expect(matchedFraction(found, truth)).toBeGreaterThanOrEqual(0.9);
    expectRefractory(found);
  });

  it.each([
    [60, "ABP"],
    [120, "ABP"],
    [60, "PLETH"],
    [120, "PLETH"],
  ] as const)("pulse at %i bpm (%s) finds about the right beats", (bpm, role) => {
    const { ch, truth } = syntheticPulse(bpm, role);
    const found = detectBeats(ch);
    expect(Math.abs(found.length - truth.length)).toBeLessThanOrEqual(1);
    expect(matchedFraction(found, truth)).toBeGreaterThanOrEqual(0.9);
    expectRefractory(found);
  });

  it("returns [] for flat, all-NaN and empty channels of every role", () => {
    for (const role of ["ECG", "ABP", "PLETH"] as const) {
      expect(detectBeats({ name: "x", role, samples: new Float64Array(N) })).toEqual([]);
      expect(detectBeats({ name: "x", role, samples: new Float64Array(N).fill(87.5) })).toEqual([]);
      expect(detectBeats({ name: "x", role, samples: new Float64Array(N).fill(NaN) })).toEqual([]);
      expect(detectBeats({ name: "x", role, samples: new Float64Array(0) })).toEqual([]);
    }
  });

  it("respects the 0.3 s refractory period on a spike train faster than 200 bpm", () => {
    const s = new Float64Array(N);
    for (let i = 0; i < N; i += 20) s[i] = 1; // 0.16 s spacing = 375 bpm
    for (const role of ["ECG", "ABP"] as const) {
      const found = detectBeats({ name: "x", role, samples: s });
      expect(found.length).toBeGreaterThan(0);
      expectRefractory(found);
    }
  });

  it("ignores samples beyond the 3750 pre-onset samples", () => {
    const { ch } = syntheticPulse(90, "ABP");
    const base = detectBeats(ch);
    const longer = new Float64Array(N + 500);
    longer.set(ch.samples);
    for (let i = N; i < longer.length; i++) longer[i] = i % 2 === 0 ? 1e9 : NaN;
    expect(detectBeats({ ...ch, samples: longer })).toEqual(base);
  });

  it("does not let NaN gaps leak into beat times", () => {
    const { ch, truth } = syntheticEcg(75);
    const s = Float64Array.from(ch.samples);
    for (let i = 1000; i < 1200; i++) s[i] = NaN;
    s[2500] = Infinity;
    const found = detectBeats({ ...ch, samples: s });
    expect(found.every((t) => Number.isFinite(t) && t >= 0 && t < SPEC.ONSET_SEC)).toBe(true);
    expect(found.some((t) => t >= 1000 / FS && t < 1200 / FS)).toBe(false);
    expect(found.length).toBeGreaterThan(truth.length * 0.7);
    expectRefractory(found);
  });

  it("is deterministic", () => {
    const { ch } = syntheticEcg(100, 7);
    expect(detectBeats(ch)).toEqual(detectBeats({ ...ch, samples: Float64Array.from(ch.samples) }));
  });

  it("ECG: one large artifact does not hide every later QRS", () => {
    const { ch, truth } = syntheticEcg(80, 3);
    const s = Float64Array.from(ch.samples);
    // 10x spike at 12 s.
    for (let i = 0; i < 6; i++) s[1500 + i] = s[1500 + i]! + 10 * Math.sin((Math.PI * i) / 5);
    const found = detectBeats({ ...ch, samples: s });
    const lateTruth = truth.filter((t) => t >= 14);
    expect(matchedFraction(found.filter((t) => t >= 14), lateTruth)).toBeGreaterThanOrEqual(0.9);
    expectRefractory(found);
  });

  it("ECG: search-back recovers smaller QRS after a sudden amplitude drop", () => {
    const { ch, truth } = syntheticEcg(70, 4);
    const s = Float64Array.from(ch.samples);
    // Beats after 18 s shrink to 35% of their earlier size (still well above the 0.05 mV floor).
    for (let i = 18 * FS; i < N; i++) s[i] = 0.35 * s[i]!;
    const found = detectBeats({ ...ch, samples: s });
    const lateTruth = truth.filter((t) => t >= 18.2);
    expect(matchedFraction(found.filter((t) => t >= 18), lateTruth)).toBeGreaterThanOrEqual(0.9);
    expectRefractory(found);
  });

  it("ECG: search-back does not invent beats in a connected asystolic tail", () => {
    const { ch } = syntheticEcg(75, 5);
    const rng = createRng(9);
    const s = Float64Array.from(ch.samples);
    // Asystole from 15 s: baseline wander plus low-level noise, no QRS.
    for (let i = 15 * FS; i < N; i++) s[i] = 0.1 * Math.sin((2 * Math.PI * 0.3 * i) / FS) + 0.005 * rng.normal();
    const found = detectBeats({ ...ch, samples: s });
    expect(found.filter((t) => t >= 15.5)).toEqual([]);
  });
});

describe("detectBeats on real records", () => {
  const manifest = readJson("manifest.json") as { records: { recordId: string }[] };
  const ids = manifest.records.slice(0, 12).map((r) => r.recordId);

  it("gives well-formed, plausible beat lists", () => {
    let channelsWithRhythm = 0;
    for (const id of ids) {
      const rec = decode(readJson(`${id}.json`));
      for (const ch of rec.channels) {
        const beats = detectBeats(ch);
        expect(beats.every((t) => Number.isFinite(t) && t >= 0 && t < SPEC.ONSET_SEC)).toBe(true);
        expectRefractory(beats);
        // At most 200 bpm over 30 s.
        expect(beats.length).toBeLessThanOrEqual(100);
        const bpm = (beats.length / SPEC.ONSET_SEC) * 60;
        if (bpm >= 30 && bpm <= 200) channelsWithRhythm++;
      }
    }
    expect(channelsWithRhythm).toBeGreaterThan(0);
  }, 30_000); // reads real records; explicit timeout so concurrent runs don't hit the 5 s default
});
