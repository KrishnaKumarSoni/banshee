// Feature: alibi-engine, Property 12: Silent-witness veto forces RETAIN.
//
// For all records in which any channel of any role is a Silent_Witness (passes
// trust checks 1-3 and has Longest_Gap >= 4.0 s), the verdict is RETAIN with rule
// silent-witness-veto, and the rule names every silent witness, regardless of the
// other channels (including trusted, fully covering pulse channels).
//
// **Validates: Requirements 7.2, 5.11**
//
// Records are seeded synthetic signals: fast-check draws the parameters and seeds,
// and src/engine/rng.ts draws the samples. Two generator paths:
//   A. targeted: at least one connected, clean channel whose beats stop, never
//      start, or pause for >= 4 s, plus pulsing channels that would otherwise be
//      an alibi and arbitrary other channels;
//   B. fully arbitrary channels of every kind.
// Both paths count how often a silent witness actually appears, so the property
// cannot pass vacuously.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decide } from "./decision";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, EngineInput, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const ONSET = SPEC.ONSET_SEC;
const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

/** Per-role physical scale: baseline, wander, noise, beat amplitude, quantum. */
const SCALE: Record<Role, { base: number; wander: number; noise: number; amp: number; q: number }> = {
  ECG: { base: 0, wander: 0.05, noise: 0.01, amp: 1, q: 0.001 },
  ABP: { base: 80, wander: 3, noise: 0.3, amp: 40, q: 0.01 },
  PLETH: { base: 0.5, wander: 0.05, noise: 0.003, amp: 0.4, q: 0.0001 },
};

const gauss = (t: number, mu: number, sigma: number) => Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

/** Beat times at bpm with relative RR jitter, in [from, until), skipping a pause [p0, p1). */
function beatTimes(bpm: number, jitter: number, seed: number, until: number, pause: [number, number] | null): number[] {
  const rng = createRng(seed);
  const rr = 60 / bpm;
  const out: number[] = [];
  for (let t = 0.3 + rng.next() * rr; t < until - 0.05; t += rr * (1 + jitter * (2 * rng.next() - 1))) {
    if (pause && t >= pause[0] && t < pause[1]) continue;
    out.push(t);
  }
  return out;
}

interface WaveParams {
  role: Role;
  bpm: number;
  jitter: number;
  /** Beats occur only before this time (0 = beatless). */
  stopSec: number;
  pause: [number, number] | null;
  wanderGain: number;
  noiseGain: number;
  seed: number;
}

/** Physiological-looking waveform for a role: wander, noise, beats with varying amplitude. */
function wave(p: WaveParams): Float64Array {
  const sc = SCALE[p.role];
  const rng = createRng(p.seed);
  const beats = p.stopSec > 0 ? beatTimes(p.bpm, p.jitter, p.seed + 7, p.stopSec, p.pause) : [];
  const amps = beats.map(() => 1 + 0.06 * rng.normal());
  const ph1 = rng.uniform(0, 2 * Math.PI);
  const ph2 = rng.uniform(0, 2 * Math.PI);
  const f1 = rng.uniform(0.15, 0.4);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    s[i] =
      sc.base +
      p.wanderGain * sc.wander * (Math.sin(2 * Math.PI * f1 * t + ph1) + 0.6 * Math.sin(2 * Math.PI * 0.07 * t + ph2)) +
      p.noiseGain * sc.noise * rng.normal();
  }
  for (let k = 0; k < beats.length; k++) {
    const b = beats[k]!;
    const a = amps[k]! * sc.amp;
    const lo = Math.max(0, Math.floor((b - 0.6) * FS));
    const hi = Math.min(N, Math.ceil((b + 0.8) * FS));
    for (let i = lo; i < hi; i++) {
      const t = i / FS;
      s[i] =
        s[i]! +
        (p.role === "ECG"
          ? a * (gauss(t, b, 0.012) - 0.15 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.22, 0.04))
          : a * (gauss(t, b + 0.1, 0.06) + 0.2 * gauss(t, b + 0.3, 0.04)));
    }
  }
  for (let i = 0; i < N; i++) s[i] = Math.round(s[i]! / sc.q) * sc.q;
  return s;
}

const roleArb = fc.constantFrom<Role>(...ROLES);
const seedArb = fc.integer({ min: 0, max: 0x7fffffff });

/** Connected, clean channel that goes silent: beatless, stops >= 4 s before Onset, or pauses >= 4 s. */
const silentCandidateArb: fc.Arbitrary<Omit<Channel, "name">> = fc
  .record({
    role: roleArb,
    bpm: fc.double({ min: 40, max: 150, noNaN: true }),
    jitter: fc.double({ min: 0.03, max: 0.12, noNaN: true }),
    mode: fc.constantFrom("beatless", "stops", "pause"),
    stopSec: fc.double({ min: 2, max: ONSET - 4.5, noNaN: true }),
    pauseStart: fc.double({ min: SPEC.EVIDENCE_WINDOW_START_SEC, max: ONSET - 5, noNaN: true }),
    pauseLen: fc.double({ min: 4.5, max: 9, noNaN: true }),
    wanderGain: fc.double({ min: 0.8, max: 2, noNaN: true }),
    noiseGain: fc.double({ min: 0.5, max: 1.5, noNaN: true }),
    seed: seedArb,
  })
  .map((p) => ({
    role: p.role,
    samples: wave({
      role: p.role,
      bpm: p.bpm,
      jitter: p.jitter,
      stopSec: p.mode === "beatless" ? 0 : p.mode === "stops" ? p.stopSec : ONSET,
      pause: p.mode === "pause" ? [p.pauseStart, Math.min(ONSET, p.pauseStart + p.pauseLen)] : null,
      wanderGain: p.wanderGain,
      noiseGain: p.noiseGain,
      seed: p.seed,
    }),
  }));

/** Clean pulsing channel over the whole record: a would-be alibi witness. */
const pulsingArb = (roles: fc.Arbitrary<Role>): fc.Arbitrary<Omit<Channel, "name">> =>
  fc
    .record({
      role: roles,
      bpm: fc.double({ min: 45, max: 140, noNaN: true }),
      jitter: fc.double({ min: 0.04, max: 0.1, noNaN: true }),
      seed: seedArb,
    })
    .map((p) => ({
      role: p.role,
      samples: wave({ ...p, stopSec: ONSET, pause: null, wanderGain: 1, noiseGain: 1 }),
    }));

/** Arbitrary channel of any kind: faults, junk, noise, pulsing or silent. */
const arbitraryChannelArb: fc.Arbitrary<Omit<Channel, "name">> = fc.oneof(
  silentCandidateArb,
  pulsingArb(roleArb),
  fc.record({ role: roleArb, v: fc.constantFrom(0, 1, -50, 1e9) }).map(({ role, v }) => ({
    role,
    samples: new Float64Array(N).fill(v),
  })),
  fc.record({ role: roleArb, seed: seedArb, amp: fc.double({ min: 1e-4, max: 1e4, noNaN: true }) }).map(
    ({ role, seed, amp }) => {
      const rng = createRng(seed);
      return { role, samples: Float64Array.from({ length: N }, () => amp * rng.normal()) };
    },
  ),
  fc.record({ role: roleArb, seed: seedArb, step: fc.double({ min: 1e-4, max: 10, noNaN: true }) }).map(
    ({ role, seed, step }) => {
      const rng = createRng(seed);
      let x = 0;
      return { role, samples: Float64Array.from({ length: N }, () => (x += step * rng.normal())) };
    },
  ),
  fc
    .record({ base: silentCandidateArb, seed: seedArb, frac: fc.double({ min: 0, max: 0.2, noNaN: true }) })
    .map(({ base, seed, frac }) => {
      const rng = createRng(seed);
      const s = Float64Array.from(base.samples, (v) => (rng.next() < frac ? NaN : v));
      return { role: base.role, samples: s };
    }),
  fc
    .record({ role: roleArb, len: fc.integer({ min: 0, max: N + 200 }), seed: seedArb })
    .map(({ role, len, seed }) => {
      const rng = createRng(seed);
      return { role, samples: Float64Array.from({ length: len }, () => rng.uniform(-1, 1)) };
    }),
);

/** Unique names, so "name (role)" identifies each channel in the rule text. */
const named = (chs: Omit<Channel, "name">[]): EngineInput => ({
  recordId: "synthetic",
  channels: chs.map((c, i) => ({ ...c, name: `${c.role}-${i}` })),
});

interface Tally {
  runs: number;
  withSilent: number;
  silentWithAlibi: number;
  /** Silent witnesses seen, by role: the veto must be exercised for every role. */
  byRole: Record<Role, number>;
}

const newTally = (): Tally => ({ runs: 0, withSilent: 0, silentWithAlibi: 0, byRole: { ECG: 0, ABP: 0, PLETH: 0 } });

/** Property 12, checked on one input. Records what the run contained, for the vacuity counts. */
function checkVeto(input: EngineInput, tally: Tally): void {
  const d = decide(input);
  const reports = d.explanation.channelReports;
  const silent = reports.filter((r) => r.silentWitness);
  tally.runs++;
  if (silent.length === 0) return;
  tally.withSilent++;
  for (const r of silent) tally.byRole[r.role]++;
  if (reports.some((r) => r.trusted && !r.silentWitness && r.longestGapSec < SPEC.GAP_LIMIT_SEC)) {
    tally.silentWithAlibi++;
  }
  expect(d.verdict).toBe("RETAIN");
  expect(d.explanation.rule.id).toBe("silent-witness-veto");
  for (const r of silent) expect(d.explanation.rule.text).toContain(`${r.name} (${r.role})`);
}

const NUM_RUNS = 300;

describe("Property 12: silent-witness veto forces RETAIN", () => {
  it("targeted records: a silent witness of any role overrules every alibi", () => {
    const tally = newTally();
    const recordArb = fc
      .record({
        silent: fc.array(silentCandidateArb, { minLength: 1, maxLength: 2 }),
        alibis: fc.array(pulsingArb(fc.constantFrom<Role>("ABP", "PLETH")), { minLength: 1, maxLength: 2 }),
        others: fc.array(arbitraryChannelArb, { maxLength: 2 }),
        order: seedArb,
      })
      .map(({ silent, alibis, others, order }) => {
        const all = [...silent, ...alibis, ...others];
        const rng = createRng(order);
        for (let i = all.length - 1; i > 0; i--) {
          const j = rng.int(0, i);
          [all[i], all[j]] = [all[j]!, all[i]!];
        }
        return named(all);
      });
    fc.assert(fc.property(recordArb, (input) => checkVeto(input, tally)), { numRuns: NUM_RUNS, seed: 2015 });
    console.log(`[Property 12 targeted] ${JSON.stringify(tally)}`);
    // Non-vacuity: most targeted records contain a silent witness, and in a
    // meaningful share a trusted, covering alibi is present and still overruled.
    expect(tally.withSilent / tally.runs).toBeGreaterThanOrEqual(0.6);
    expect(tally.silentWithAlibi / tally.runs).toBeGreaterThanOrEqual(0.2);
    for (const role of ROLES) expect(tally.byRole[role]).toBeGreaterThanOrEqual(10);
  }, 240_000); // explicit timeout: about 80 s when the full suite runs in parallel on a loaded machine

  it("arbitrary records: any silent witness implies RETAIN with the veto", () => {
    const tally = newTally();
    const recordArb = fc.array(arbitraryChannelArb, { minLength: 1, maxLength: 5 }).map(named);
    fc.assert(fc.property(recordArb, (input) => checkVeto(input, tally)), { numRuns: NUM_RUNS, seed: 1031 });
    console.log(`[Property 12 arbitrary] ${JSON.stringify(tally)}`);
    expect(tally.withSilent / tally.runs).toBeGreaterThanOrEqual(0.15);
  }, 240_000);
});
