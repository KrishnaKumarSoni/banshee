// Task 4.11: decision rules on hand-built records (Req 7.2, 7.3, 7.4, 7.5, 7.9, 8.1, 8.2).
// Signals are synthetic but realistic: seeded RNG only, ~5-10% RR variability,
// beat-to-beat amplitude variation, baseline wander, sensor noise and 0.001 mV ECG
// quantisation (as in public/data), so a clean pulse passes all six trust checks.
import { describe, expect, it } from "vitest";
import { DISPLAY_LABELS, decide, type Decision } from "./decision";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, ChannelReport } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;

const gauss = (t: number, mu: number, sigma: number) => Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

/** Beat times from 0.4 s up to `until`, RR jittered uniformly by +/- `jitter` of the mean RR. */
function beatTimes(bpm: number, jitter: number, seed: number, until: number = SPEC.ONSET_SEC): number[] {
  const rng = createRng(seed);
  const rr = 60 / bpm;
  const out: number[] = [];
  for (let t = 0.4; t < until - 0.05; t += rr * (1 + jitter * (2 * rng.next() - 1))) out.push(t);
  return out;
}

/** ECG: P wave, QRS, T wave per beat, plus wander and noise. Beats stop at `stopSec`. */
function ecg(opts: { stopSec?: number; noiseMv?: number; spikes?: boolean; seed?: number; name?: string } = {}): Channel {
  const { stopSec = SPEC.ONSET_SEC, noiseMv = 0.01, spikes = false, seed = 11, name = "II" } = opts;
  const rng = createRng(seed);
  const beats = stopSec > 0.5 ? beatTimes(72, 0.07, seed + 1, stopSec) : [];
  const amps = beats.map(() => 1 + 0.04 * rng.normal());
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = 0.05 * (Math.sin(2 * Math.PI * 0.3 * t) + 0.6 * Math.sin(2 * Math.PI * 0.07 * t + 1)) + noiseMv * rng.normal();
    beats.forEach((b, k) => {
      if (Math.abs(t - b) < 0.6) {
        v +=
          amps[k]! *
          (0.12 * gauss(t, b - 0.16, 0.02) - 0.1 * gauss(t, b - 0.025, 0.008) + gauss(t, b, 0.012) -
            0.2 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.24, 0.04));
      }
    });
    if (spikes && rng.next() < 0.004) v += (rng.next() < 0.5 ? -1 : 1) * rng.uniform(1, 3); // motion spikes
    s[i] = Math.round(v * 1000) / 1000;
  }
  return { name, role: "ECG", samples: s };
}

/** Pulse channel (ABP in mmHg, PLETH in NU): systolic upstroke, dicrotic notch, decay. */
function pulse(role: "ABP" | "PLETH", opts: { stopSec?: number; seed?: number } = {}): Channel {
  const { stopSec = SPEC.ONSET_SEC, seed = 21 } = opts;
  const rng = createRng(seed);
  const beats = beatTimes(76, 0.07, seed + 1, stopSec);
  const amps = beats.map(() => 1 + 0.05 * rng.normal());
  const [base, amp, wander, noise] = role === "ABP" ? [80, 40, 2, 0.3] : [1.5, 0.8, 0.05, 0.005];
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = base + wander * Math.sin(2 * Math.PI * 0.25 * t) + noise * rng.normal();
    beats.forEach((b, k) => {
      if (Math.abs(t - b) < 1) v += amps[k]! * amp * (gauss(t, b, 0.06) + 0.2 * gauss(t, b + 0.22, 0.05));
    });
    s[i] = role === "ABP" ? Math.round(v * 100) / 100 : Math.round(v * 10000) / 10000;
  }
  return { name: role, role, samples: s };
}

const leadOff = (name = "II"): Channel => ({ name, role: "ECG", samples: new Float64Array(N) });
const decideOn = (...channels: Channel[]): Decision => decide({ recordId: "hand-built", channels });

/** Req 8.1, 8.2 and safety.md "Explanations": one complete report per input channel, in order. */
function expectCompleteExplanation(d: Decision, channels: Channel[]): void {
  const reports = d.explanation.channelReports;
  expect(reports).toHaveLength(channels.length);
  reports.forEach((r: ChannelReport, i: number) => {
    expect(r.name).toBe(channels[i]!.name);
    expect(r.role).toBe(channels[i]!.role);
    expect(typeof r.trusted).toBe("boolean");
    expect(typeof r.silentWitness).toBe("boolean");
    if (r.trusted) {
      expect(r.failedCheck).toBeNull();
      expect(r.failedCheckName).toBeNull();
    } else {
      expect(r.failedCheck).toBeGreaterThanOrEqual(1);
      expect(r.failedCheck).toBeLessThanOrEqual(6);
      expect(r.failedCheckName).toEqual(expect.any(String));
      expect(r.failedCheckName!.length).toBeGreaterThan(0);
    }
    expect(Number.isInteger(r.beatsFound) && r.beatsFound >= 0).toBe(true);
    if (r.beatsFound < 2) expect(r.heartRateBpm).toBeNull();
    else expect(Number.isFinite(r.heartRateBpm)).toBe(true);
    expect(r.longestGapSec).toBeGreaterThanOrEqual(0);
    expect(r.longestGapSec).toBeLessThanOrEqual(SPEC.EVIDENCE_WINDOW_SEC);
  });
  expect(d.explanation.rule.id.length).toBeGreaterThan(0);
  expect(d.explanation.rule.text.length).toBeGreaterThan(0);
}

describe("decision rules on hand-built records", () => {
  it("lead-off ECG (flat zero) + clean ABP -> SUPPRESS alibi-confirmed (Req 7.3)", () => {
    const chans = [leadOff(), pulse("ABP")];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    const [ecgR, abpR] = d.explanation.channelReports;
    expect(ecgR).toMatchObject({ trusted: false, silentWitness: false, failedCheck: 1, beatsFound: 0, longestGapSec: 16 });
    expect(abpR).toMatchObject({ trusted: true, silentWitness: false, failedCheck: null });
    expect(abpR!.heartRateBpm).toBeGreaterThan(60);
    expect(abpR!.heartRateBpm).toBeLessThan(95);
    expect(abpR!.longestGapSec).toBeLessThan(SPEC.GAP_LIMIT_SEC);
    expect(d.verdict).toBe("SUPPRESS");
    expect(d.explanation.rule.id).toBe("alibi-confirmed");
    expect(d.explanation.rule.text).toContain("ABP (ABP)");
  });

  it("noisy ECG + clean ABP -> SUPPRESS (noisy lead is no evidence) (Req 7.3)", () => {
    const chans = [ecg({ noiseMv: 0.6, spikes: true }), pulse("ABP")];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    const [ecgR, abpR] = d.explanation.channelReports;
    expect(ecgR).toMatchObject({ trusted: false, silentWitness: false, failedCheck: 3 });
    expect(abpR!.trusted).toBe(true);
    expect(d.verdict).toBe("SUPPRESS");
    expect(d.explanation.rule.id).toBe("alibi-confirmed");
  });

  it("clean, connected ECG with no QRS + clean ABP -> RETAIN silent-witness-veto (Req 7.2)", () => {
    const chans = [ecg({ stopSec: 0 }), pulse("ABP")];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    const [ecgR, abpR] = d.explanation.channelReports;
    expect(ecgR).toMatchObject({ silentWitness: true, trusted: false, beatsFound: 0, longestGapSec: 16, heartRateBpm: null });
    expect(abpR!.trusted).toBe(true); // a full alibi exists and is still overruled
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("silent-witness-veto");
    expect(d.explanation.rule.text).toContain("II (ECG)");
  });

  it("ECG that stops beating 16 s before onset + clean ABP -> RETAIN silent-witness-veto (Req 7.2)", () => {
    const chans = [ecg({ stopSec: 12 }), pulse("ABP")];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    expect(d.explanation.channelReports[0]!.silentWitness).toBe(true);
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("silent-witness-veto");
  });

  it("all witnesses silent (true asystole) -> RETAIN, veto names every silent witness (Req 7.2, 7.4)", () => {
    const chans = [ecg({ stopSec: 12 }), ecg({ stopSec: 12, seed: 31, name: "V" }), pulse("ABP", { stopSec: 13 }), pulse("PLETH", { stopSec: 13, seed: 41 })];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    for (const r of d.explanation.channelReports) {
      expect(r).toMatchObject({ trusted: false, silentWitness: true });
      expect(r.longestGapSec).toBeGreaterThanOrEqual(SPEC.GAP_LIMIT_SEC);
    }
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("silent-witness-veto");
    for (const w of ["II (ECG)", "V (ECG)", "ABP (ABP)", "PLETH (PLETH)"]) expect(d.explanation.rule.text).toContain(w);
  });

  it("every channel lead-off (no witness at all) -> RETAIN no-trustworthy-alibi (Req 7.4)", () => {
    const chans = [leadOff(), { name: "ABP", role: "ABP" as const, samples: new Float64Array(N).fill(NaN) }];
    const d = decideOn(...chans);
    expectCompleteExplanation(d, chans);
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("no-trustworthy-alibi");
  });

  it("no channels -> RETAIN no-evidence (Req 7.5)", () => {
    const d = decideOn();
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("no-evidence");
    expect(d.explanation.rule.text.length).toBeGreaterThan(0);
    expect(d.explanation.channelReports).toEqual([]);
  });

  it('labels and rule texts never say "false alarm" (Req 7.9)', () => {
    expect(DISPLAY_LABELS.RETAIN).toBe("BANSHEE SCREAMS: no trustworthy alibi");
    expect(DISPLAY_LABELS.SUPPRESS).toBe("ALIBI CONFIRMED: trusted evidence of pulse");
    const decisions = [
      decideOn(),
      decideOn(leadOff(), pulse("ABP")),
      decideOn(ecg({ stopSec: 0 }), pulse("ABP")),
      decideOn(leadOff()),
    ];
    expect(new Set(decisions.map((d) => d.explanation.rule.id))).toEqual(
      new Set(["no-evidence", "alibi-confirmed", "silent-witness-veto", "no-trustworthy-alibi"]),
    );
    for (const text of [...Object.values(DISPLAY_LABELS), ...decisions.map((d) => d.explanation.rule.text)]) {
      expect(text.toLowerCase()).not.toContain("false alarm");
    }
  });
});
