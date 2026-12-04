import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { detectBeats } from "./beats";
import { decode } from "./codec";
import { ghostPulse } from "./possess";
import { createRng } from "./rng";
import { SPEC, THRESHOLDS } from "./thresholds";
import { beatAmplitudeCov, beatShapeSpread, CHECK_NAMES, checkTrust } from "./trust";
import type { Channel, ProcessedRecord, Role, TrustResult } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const EV_START = SPEC.EVIDENCE_WINDOW_START_SEC * FS;

const gauss = (t: number, mu: number, sigma: number) =>
  Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

/** Beat times from 0.5 s to just before Onset, with seeded RR jitter (fraction of RR). */
function beatTimes(bpm: number, jitter: number, seed: number, until: number = SPEC.ONSET_SEC): number[] {
  const rng = createRng(seed);
  const rr = 60 / bpm;
  const out: number[] = [];
  for (let t = 0.5; t < until - 0.05; t += rr * (1 + jitter * (2 * rng.next() - 1))) out.push(t);
  return out;
}

/** ABP-like pulse: systolic peak plus dicrotic bump, small beat-amplitude variation, noise. */
function abp(beats: number[], seed = 7, shape: (t: number, b: number) => number = abpShape): Float64Array {
  const rng = createRng(seed);
  const amps = beats.map(() => 1 + 0.05 * rng.normal());
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    // Respiratory baseline wander (2 mmHg, 0.25 Hz), as in real arterial lines. Without
    // it the fixture is one waveform copied at each beat, which check 5's superposition
    // test rightly calls synthetic (task 11.3 follow-up).
    let v = 80 + 2 * Math.sin(2 * Math.PI * 0.25 * t) + 0.3 * rng.normal();
    beats.forEach((b, k) => {
      if (Math.abs(t - b) < 1) v += amps[k]! * shape(t, b);
    });
    s[i] = v;
  }
  return s;
}
const abpShape = (t: number, b: number) => 40 * gauss(t, b, 0.06) + 8 * gauss(t, b + 0.2, 0.04);

const ch = (samples: Float64Array, role: Role = "ABP", name: string = role): Channel => ({ name, role, samples });

/** Every test also checks: trusted iff no check failed. */
function check(c: Channel, beats: number[]): TrustResult {
  const r = checkTrust(c, beats);
  expect(r.trusted).toBe(r.failedCheck === null);
  if (r.failedCheck !== null) expect(r.name).toBe(CHECK_NAMES[r.failedCheck]);
  return r;
}

/** ECG that beats normally until `stopSec`, then shows only baseline wander and noise. */
function asystolicEcg(stopSec: number, wander: number, noise: number, seed = 3): { c: Channel; beats: number[] } {
  const rng = createRng(seed);
  const beats = beatTimes(70, 0.05, seed, stopSec);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = wander * (Math.sin(2 * Math.PI * 0.3 * t) + 0.6 * Math.sin(2 * Math.PI * 0.07 * t + 1)) + noise * rng.normal();
    for (const b of beats) {
      if (Math.abs(t - b) < 0.6) v += gauss(t, b, 0.012) - 0.15 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.22, 0.04);
    }
    s[i] = Math.round(v * 1000) / 1000; // 0.001 mV quantisation, as in public/data
  }
  return { c: ch(s, "ECG", "II"), beats };
}

describe("checkTrust", () => {
  it("trusts a clean, realistic ABP channel (detector beats)", () => {
    const c = ch(abp(beatTimes(75, 0.06, 1)));
    const r = check(c, detectBeats(c));
    expect(r).toMatchObject({ trusted: true, silent: false, failedCheck: null });
  });

  it("check 1: an all-zero channel is flat, and is no evidence (not silent)", () => {
    const r = check(ch(new Float64Array(N)), []);
    expect(r).toMatchObject({ trusted: false, silent: false, failedCheck: 1 });
  });

  it("check 1: lead-off after 12 s (exact zero, or 1-LSB toggle) is no evidence", () => {
    const beats = beatTimes(70, 0.05, 2);
    for (const off of [(_i: number) => 0, (i: number) => (i % 2) * 0.001]) {
      const { c } = asystolicEcg(30, 0.1, 0.01);
      for (let i = 12 * FS; i < N; i++) c.samples[i] = off(i);
      const r = check(c, beats.filter((t) => t < 12));
      expect(r).toMatchObject({ trusted: false, silent: false, failedCheck: 1 });
    }
  });

  it("check 1: a NaN sample in the Evidence_Window fails, never trusted", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats);
    s[EV_START + 500] = NaN;
    expect(check(ch(s), beats)).toMatchObject({ trusted: false, silent: false, failedCheck: 1 });
  });

  it("check 2: clipped ABP fails", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats).map((v) => Math.min(v, 100));
    expect(check(ch(s), beats)).toMatchObject({ trusted: false, failedCheck: 2 });
  });

  it("check 2: frozen from 20 s fails (and outranks check 4: first failure reported)", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats);
    for (let i = 20 * FS; i < N; i++) s[i] = s[20 * FS - 1]!;
    const r = check(ch(s), beats.filter((t) => t < 20));
    expect(r).toMatchObject({ trusted: false, silent: false, failedCheck: 2 });
  });

  it("check 3: strong white noise in the Evidence_Window fails", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats);
    const rng = createRng(99);
    for (let i = EV_START; i < N; i++) s[i] = s[i]! + 40 * rng.normal();
    const r = check(ch(s), beats);
    expect(r).toMatchObject({ trusted: false, silent: false, failedCheck: 3 });
  });

  it("check 4: 250 bpm fails", () => {
    const beats = beatTimes(250, 0.05, 4);
    expect(check(ch(abp(beats)), beats)).toMatchObject({ trusted: false, failedCheck: 4 });
  });

  it("check 5: a perfectly periodic synthetic pulse fails as machine-perfect", () => {
    const beats = beatTimes(80, 0, 5);
    expect(check(ch(abp(beats)), beats)).toMatchObject({ trusted: false, failedCheck: 5 });
  });

  it("check 5: a periodic pulse quantised to samples at 176 bpm fails, though its RR CoV clears RR_MIN_COV", () => {
    // Period 42.5 samples: RR alternates 42/43, CoV about 0.0118 (> RR_MIN_COV 0.01), SD 0.5 samples (< 1).
    const beats: number[] = [];
    for (let k = 0; 5.25 + k * 42.5 < N - 10; k++) beats.push(Math.round(5.25 + k * 42.5) / FS);
    const rr = beats.slice(1).map((b, i) => b - beats[i]!);
    const m = rr.reduce((a, b) => a + b, 0) / rr.length;
    const sd = Math.sqrt(rr.reduce((a, b) => a + (b - m) ** 2, 0) / rr.length);
    expect(sd / m).toBeGreaterThan(THRESHOLDS.RR_MIN_COV.value);
    const r = check(ch(abp(beats)), beats);
    expect(r).toMatchObject({ trusted: false, failedCheck: 5 });
    expect(r.detail).toMatch(/RR spread/);
  });

  it("check 6: shape change versus the reference fails", () => {
    const beats = beatTimes(75, 0.06, 1);
    const flipped = (t: number, b: number) =>
      t < SPEC.EVIDENCE_WINDOW_START_SEC - 1 ? abpShape(t, b) : -abpShape(t, b);
    expect(check(ch(abp(beats, 7, flipped)), beats)).toMatchObject({ trusted: false, failedCheck: 6 });
  });

  it("check 6: a disconnected reference means the channel cannot be an alibi", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats);
    for (let i = 0; i < 10 * FS; i++) s[i] = 0;
    const r = check(ch(s), beats.filter((t) => t >= 10));
    expect(r).toMatchObject({ trusted: false, failedCheck: 6 });
    expect(r.detail).toMatch(/reference/);
  });

  it("a connected asystolic ECG (wander + noise) is a silent witness, not trusted", () => {
    const { c, beats } = asystolicEcg(12, 0.1, 0.01);
    const r = check(c, beats);
    expect(r).toMatchObject({ trusted: false, silent: true, failedCheck: 4 });
  });

  it("a quiet connected ECG with only low-level noise stays silent (not thrown out by check 3)", () => {
    const { c, beats } = asystolicEcg(12, 0, 0.015);
    const r = check(c, beats);
    expect(r).toMatchObject({ trusted: false, silent: true, failedCheck: 4 });
  });

  it("the connected asystolic ECG is also silent with detector beats", () => {
    const { c } = asystolicEcg(12, 0.1, 0.01);
    const r = check(c, detectBeats(c));
    expect(r.trusted).toBe(false);
    expect(r.silent).toBe(true);
  });

  it("ignores samples after Onset", () => {
    const beats = beatTimes(75, 0.06, 1);
    const s = abp(beats);
    const longer = new Float64Array(N + 500).fill(NaN);
    longer.set(s);
    expect(checkTrust(ch(longer), beats)).toEqual(checkTrust(ch(s), beats));
  });
});

describe("check 5 amplitude and morphology floors (task 11.3, Req 5.6, 5.7)", () => {
  /** Host record with one beating channel per role. Ghosts started at 0 s replace all of it. */
  const host = (): ProcessedRecord => {
    const beats = beatTimes(75, 0.06, 1);
    return {
      recordId: "host",
      label: false,
      split: "dev",
      fs: FS,
      channels: [asystolicEcg(30, 0.05, 0.01).c, ch(abp(beats), "ABP"), ch(abp(beats, 8), "PLETH")],
    };
  };

  it("beatAmplitudeCov and beatShapeSpread are about 0 for identical beats and null with < 3 complete beats", () => {
    // Beats on the sample grid: exact copies, so both features are 0 up to rounding.
    const onGrid = beatTimes(70, 0.1, 3).map((b) => Math.round(b * FS) / FS);
    const s = new Float64Array(N).fill(80);
    for (let i = 0; i < N; i++) for (const b of onGrid) s[i] = s[i]! + 40 * gauss(i / FS, b, 0.06);
    const ev = onGrid.filter((t) => t >= SPEC.EVIDENCE_WINDOW_START_SEC);
    expect(beatAmplitudeCov(s, ev, EV_START, N)!).toBeLessThan(1e-9);
    expect(beatShapeSpread(s, ev, EV_START, N)!).toBeLessThan(1e-9);
    // Off the grid, each beat has its own sub-sample phase. Parabolic interpolation keeps
    // the amplitude CoV far below AMP_MIN_COV; the shape spread is not interpolated and
    // reaches about SHAPE_MIN_VAR for a 60 ms pulse (thresholds.ts SHAPE_MIN_VAR note).
    const offGrid = beatTimes(70, 0.1, 3);
    const s2 = new Float64Array(N).fill(80);
    for (let i = 0; i < N; i++) for (const b of offGrid) s2[i] = s2[i]! + 40 * gauss(i / FS, b, 0.06);
    const ev2 = offGrid.filter((t) => t >= SPEC.EVIDENCE_WINDOW_START_SEC);
    expect(beatAmplitudeCov(s2, ev2, EV_START, N)!).toBeLessThan(THRESHOLDS.AMP_MIN_COV.value / 5);
    expect(beatShapeSpread(s2, ev2, EV_START, N)!).toBeLessThan(2 * THRESHOLDS.SHAPE_MIN_VAR.value);
    expect(beatAmplitudeCov(s, ev.slice(0, 2), EV_START, N)).toBeNull();
    expect(beatShapeSpread(s, ev.slice(0, 2), EV_START, N)).toBeNull();
  });

  // Jittered ghosts that also fill the Reference_Segment (start Onset-30 s), so check 6
  // compares the ghost with itself. Rates inside the range where the floors reject every
  // such ghost on each role (thresholds.ts AMP_MIN_COV note), and fast enough that the
  // flat baseline between ghost beats is shorter than a check 2 frozen run.
  const RATES: Record<Role, number[]> = { ECG: [100, 140], ABP: [80, 100], PLETH: [70, 80] };
  for (const role of ["ECG", "ABP", "PLETH"] as const) {
    for (const jitter of [0.05, 0.1, 0.2]) {
      it(`a ${role} ghost pulse with jitter ${jitter} filling the Reference_Segment fails check 5 on amplitude or morphology`, () => {
        const rec = host();
        const name = rec.channels.find((c) => c.role === role)!.name;
        for (const rateBpm of RATES[role]) {
          const p = ghostPulse(rec, name, SPEC.ONSET_SEC - 30, 1, 2015, { rateBpm, jitter });
          const c = p.channels.find((x) => x.name === name)!;
          const r = check(c, detectBeats(c));
          expect(r, `${rateBpm} bpm`).toMatchObject({ trusted: false, failedCheck: 5 });
          expect(r.detail, `${rateBpm} bpm`).toMatch(/amplitude|morphology/);
        }
      });
    }
  }

  it("a real pulse passes: clean synthetic ABP and a real dev PLETH alibi stay trusted", () => {
    const c = ch(abp(beatTimes(75, 0.06, 1)));
    expect(check(c, detectBeats(c))).toMatchObject({ trusted: true, failedCheck: null });
    const here = dirname(fileURLToPath(import.meta.url));
    const rec = decode(JSON.parse(readFileSync(join(here, "../../public/data/a103l.json"), "utf8")));
    const pleth = rec.channels.find((x) => x.role === "PLETH")!;
    const beats = detectBeats(pleth);
    expect(check(pleth, beats)).toMatchObject({ trusted: true, failedCheck: null });
    const ev = beats.filter((t) => t >= SPEC.EVIDENCE_WINDOW_START_SEC);
    expect(beatAmplitudeCov(pleth.samples, ev, EV_START, N)!).toBeGreaterThanOrEqual(THRESHOLDS.AMP_MIN_COV.value);
    expect(beatShapeSpread(pleth.samples, ev, EV_START, N)!).toBeGreaterThanOrEqual(THRESHOLDS.SHAPE_MIN_VAR.value);
  });
});
