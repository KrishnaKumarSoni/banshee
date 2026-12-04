// Check 5 superposition (template-sum) test (task 11.3 follow-up, Req 5.6, 5.7).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { detectBeats } from "./beats";
import { decode } from "./codec";
import { decide } from "./decision";
import { ghostPulse } from "./possess";
import { createRng } from "./rng";
import { SPEC, THRESHOLDS } from "./thresholds";
import { beatAmplitudeCov, checkTrust, templateResidualRatio } from "./trust";
import type { Channel, ProcessedRecord, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const EV: [number, number] = [SPEC.EVIDENCE_WINDOW_START_SEC * FS, N];
const REF: [number, number] = [0, SPEC.REFERENCE_END_SEC * FS];
const FLOOR = THRESHOLDS.TEMPLATE_MIN_RESIDUAL.value;
const here = dirname(fileURLToPath(import.meta.url));
const load = (id: string): ProcessedRecord =>
  decode(JSON.parse(readFileSync(join(here, `../../public/data/${id}.json`), "utf8")));

const gauss = (t: number, mu: number, sigma: number) => Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

/** Synthetic host: one beating channel per role. A ghost started at 0 s replaces all of it. */
function host(): ProcessedRecord {
  const rng = createRng(1);
  const beats: number[] = [];
  for (let t = 0.5; t < SPEC.ONSET_SEC - 0.05; t += 0.8 * (1 + 0.06 * (2 * rng.next() - 1))) beats.push(t);
  const wave = (f: (tau: number) => number, base: number, noise: number): Float64Array => {
    const s = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let v = base + noise * rng.normal();
      for (const b of beats) if (Math.abs(i / FS - b) < 1) v += f(i / FS - b);
      s[i] = v;
    }
    return s;
  };
  const c = (samples: Float64Array, role: Role, name: string): Channel => ({ name, role, samples });
  return {
    recordId: "host",
    label: true,
    split: "dev",
    fs: FS,
    channels: [
      c(wave((t) => gauss(t, 0, 0.012) + 0.25 * gauss(t, 0.22, 0.04), 0, 0.01), "ECG", "II"),
      c(wave((t) => 40 * gauss(t, 0.1, 0.06) + 8 * gauss(t, 0.3, 0.04), 80, 0.3), "ABP", "ABP"),
      c(wave((t) => gauss(t, 0.2, 0.08), 1, 0.01), "PLETH", "PLETH"),
    ],
  };
}

describe("templateResidualRatio", () => {
  it("is about 0 for overlapping copies of one waveform at jittered off-grid times", () => {
    const rng = createRng(4);
    const s = new Float64Array(N).fill(80);
    const beats: number[] = [];
    for (let t = 0.3; t < SPEC.ONSET_SEC; t += 0.35 * (1 + 0.2 * (2 * rng.next() - 1))) beats.push(t);
    for (let i = 0; i < N; i++) for (const b of beats) {
      const tau = i / FS - b;
      if (tau > -0.2 && tau < 0.8) s[i] = s[i]! + 40 * gauss(tau, 0.12, 0.05) + 14 * gauss(tau, 0.35, 0.06);
    }
    // Start from detector beats, which drop beats closer than the 0.3 s refractory.
    const det = detectBeats({ name: "ABP", role: "ABP", samples: s });
    expect(templateResidualRatio(s, det, EV[0], EV[1])!).toBeLessThan(FLOOR / 2);
  });

  it("is null without a beat, with a non-finite sample, or with no energy", () => {
    const s = new Float64Array(N).fill(1);
    expect(templateResidualRatio(s, [20], EV[0], EV[1])).toBeNull();
    const t = Float64Array.from({ length: N }, (_, i) => Math.sin(i / 10));
    expect(templateResidualRatio(t, [], EV[0], EV[1])).toBeNull();
    t[EV[0] + 3] = NaN;
    expect(templateResidualRatio(t, [20], EV[0], EV[1])).toBeNull();
  });
});

describe("check 5 superposition floor: fast jittered ghosts filling the Reference_Segment", () => {
  for (const role of ["ABP", "PLETH", "ECG"] as const) {
    it(`${role} ghosts at 120-200 bpm, jitter 0.1-0.2, from Onset-30 s fail check 5`, () => {
      const rec = host();
      const name = rec.channels.find((c) => c.role === role)!.name;
      for (const rateBpm of [120, 150, 170, 200]) {
        for (const jitter of [0.1, 0.15, 0.2]) {
          for (const seed of [5, 2015]) {
            const p = ghostPulse(rec, name, SPEC.ONSET_SEC - 30, 1, seed, { rateBpm, jitter });
            const c = p.channels.find((x) => x.name === name)!;
            const r = checkTrust(c, detectBeats(c));
            const at = `${rateBpm} bpm jitter ${jitter} seed ${seed}`;
            expect(r.trusted, at).toBe(false);
            // Check 5 rejects it on the Evidence_Window, or on the Reference_Segment, which
            // is reported through check 6 (the superposition test runs last, task 11.3
            // follow-up speed work).
            if (r.failedCheck === 6) expect(r.detail, at).toMatch(/^reference segment failed check 5 /);
            else expect(r.failedCheck, at).toBe(5);
          }
        }
      }
    }, 120_000); // explicit timeout so concurrent runs don't hit the 5 s default
  }
});

describe("regression: dev true alarm a653l, jittered ABP ghost from Onset-30 s (probe P1)", () => {
  const rec = load("a653l");

  it("is RETAINed for every probe counterexample shape (120-170 bpm, jitter 0.10-0.15)", () => {
    expect(rec.label).toBe(true);
    for (const rateBpm of [120, 170]) {
      for (const jitter of [0.1, 0.15]) {
        for (const strength of [1, 0.5]) {
          const p = ghostPulse(rec, "ABP", 0, strength, 5, { rateBpm, jitter });
          const d = decide(p);
          expect(d.verdict, `${rateBpm} bpm jitter ${jitter} k ${strength}`).toBe("RETAIN");
          const abp = d.explanation.channelReports.find((x) => x.name === "ABP")!;
          expect(abp.trusted).toBe(false);
          expect(abp.failedCheck).toBe(5);
        }
      }
    }
  }, 60_000);

  it("the ghost clears the amplitude floor, so the superposition floor is what rejects it", () => {
    const p = ghostPulse(rec, "ABP", 0, 1, 5, { rateBpm: 170, jitter: 0.1 });
    const c = p.channels.find((x) => x.name === "ABP")!;
    const beats = detectBeats(c);
    const ev = beats.filter((t) => t >= SPEC.EVIDENCE_WINDOW_START_SEC);
    const ref = beats.filter((t) => t < SPEC.REFERENCE_END_SEC);
    expect(beatAmplitudeCov(c.samples, ev, EV[0], EV[1])!).toBeGreaterThanOrEqual(THRESHOLDS.AMP_MIN_COV.value);
    expect(beatAmplitudeCov(c.samples, ref, REF[0], REF[1])!).toBeGreaterThanOrEqual(THRESHOLDS.AMP_MIN_COV.value);
    expect(templateResidualRatio(c.samples, beats, EV[0], EV[1])!).toBeLessThan(FLOOR);
    expect(checkTrust(c, beats).detail).toMatch(/template/);
  }, 60_000);
});

describe("real dev pulses stay trusted under the superposition floor", () => {
  // The lowest real dev alibi residuals (scripts/tune-after-11.3.md) plus a103l PLETH.
  for (const [id, name] of [["a558s", "PLETH"], ["a556s", "PLETH"], ["a103l", "PLETH"], ["a715l", "ABP"]] as const) {
    it(`${id} ${name}`, () => {
      const rec = load(id);
      expect(rec.split).toBe("dev");
      const c = rec.channels.find((x) => x.name === name)!;
      const beats = detectBeats(c);
      expect(checkTrust(c, beats)).toMatchObject({ trusted: true, failedCheck: null });
      for (const [lo, hi] of [EV, REF]) expect(templateResidualRatio(c.samples, beats, lo, hi)!).toBeGreaterThanOrEqual(FLOOR);
    }, 60_000);
  }
});
