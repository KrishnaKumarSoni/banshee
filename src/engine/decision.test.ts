// Quick checks of rule order and label wording. Full decision tests: task 4.11.
import { describe, expect, it } from "vitest";
import { DISPLAY_LABELS, decide, decideJson } from "./decision";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, EngineInput, ProcessedRecord, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;

const gauss = (t: number, mu: number, sigma: number) =>
  Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

function beatTimes(bpm: number, jitter: number, seed: number, until: number = SPEC.ONSET_SEC): number[] {
  const rng = createRng(seed);
  const rr = 60 / bpm;
  const out: number[] = [];
  for (let t = 0.5; t < until - 0.05; t += rr * (1 + jitter * (2 * rng.next() - 1))) out.push(t);
  return out;
}

/** Realistic ABP: jittered RR, small amplitude variation, noise. Trusted by checkTrust. */
function abp(seed = 1, name = "ABP", role: Role = "ABP"): Channel {
  const rng = createRng(seed + 100);
  const beats = beatTimes(75, 0.06, seed);
  const amps = beats.map(() => 1 + 0.05 * rng.normal());
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    // Respiratory baseline wander (2 mmHg, 0.25 Hz), as in real arterial lines. Without
    // it the fixture is one waveform copied at each beat, which check 5's superposition
    // test rightly calls synthetic (task 11.3 follow-up).
    let v = 80 + 2 * Math.sin(2 * Math.PI * 0.25 * t) + 0.3 * rng.normal();
    beats.forEach((b, k) => {
      if (Math.abs(t - b) < 1) v += amps[k]! * (40 * gauss(t, b, 0.06) + 8 * gauss(t, b + 0.2, 0.04));
    });
    s[i] = v;
  }
  return { name, role, samples: s };
}

/** Connected ECG that beats until stopSec, then shows only wander and noise: a silent witness. */
function silentEcg(stopSec = 12, seed = 3): Channel {
  const rng = createRng(seed);
  const beats = beatTimes(70, 0.05, seed, stopSec);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = 0.05 * (Math.sin(2 * Math.PI * 0.3 * t) + 0.6 * Math.sin(2 * Math.PI * 0.07 * t + 1)) + 0.01 * rng.normal();
    for (const b of beats) {
      if (Math.abs(t - b) < 0.6) v += gauss(t, b, 0.012) - 0.15 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.22, 0.04);
    }
    s[i] = Math.round(v * 1000) / 1000;
  }
  return { name: "II", role: "ECG", samples: s };
}

const leadOff = (): Channel => ({ name: "II", role: "ECG", samples: new Float64Array(N) });
const input = (...channels: Channel[]): EngineInput => ({ recordId: "x", channels });

describe("decide: rule order", () => {
  it("no channels -> RETAIN no-evidence", () => {
    const d = decide(input());
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("no-evidence");
    expect(d.explanation.channelReports).toEqual([]);
  });

  it("undecodable JSON -> RETAIN no-evidence", () => {
    const d = decideJson({ recordId: "bad" });
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("no-evidence");
  });

  it("ECG lead-off + trusted ABP -> SUPPRESS alibi-confirmed naming ABP", () => {
    const d = decide(input(leadOff(), abp()));
    expect(d.verdict).toBe("SUPPRESS");
    expect(d.explanation.rule.id).toBe("alibi-confirmed");
    expect(d.explanation.rule.text).toContain("ABP");
    expect(d.explanation.channelReports.map((r) => r.name)).toEqual(["II", "ABP"]);
    expect(d.explanation.channelReports[0]!.trusted).toBe(false);
    expect(d.explanation.channelReports[0]!.failedCheck).toBe(1);
  });

  it("silent ECG outranks a trusted ABP alibi -> RETAIN silent-witness-veto", () => {
    const d = decide(input(silentEcg(), abp()));
    expect(d.explanation.channelReports[0]!.silentWitness).toBe(true);
    expect(d.explanation.channelReports[1]!.trusted).toBe(true);
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("silent-witness-veto");
    expect(d.explanation.rule.text).toContain("II (ECG)");
  });

  it("only untrusted evidence -> RETAIN no-trustworthy-alibi", () => {
    const d = decide(input(leadOff()));
    expect(d.verdict).toBe("RETAIN");
    expect(d.explanation.rule.id).toBe("no-trustworthy-alibi");
  });

  it("a channel whose analysis throws is untrusted, not silent, and recorded", () => {
    const broken = { name: "ABP", role: "ABP", samples: null } as unknown as Channel;
    const d = decide(input(broken));
    expect(d.verdict).toBe("RETAIN");
    const r = d.explanation.channelReports[0]!;
    expect(r).toMatchObject({ name: "ABP", trusted: false, silentWitness: false });
    expect(r.failureDetail).toMatch(/analysis failed/);
  });

  it("never reads label or split", () => {
    const rec: ProcessedRecord = { recordId: "x", label: true, split: "dev", fs: 125, channels: [leadOff(), abp()] };
    const flipped: ProcessedRecord = { ...rec, label: false, split: "test" };
    expect(decide(flipped)).toEqual(decide(rec));
  });
});

describe("decide: wording", () => {
  it("exports the fixed display labels", () => {
    expect(DISPLAY_LABELS).toEqual({
      RETAIN: "BANSHEE SCREAMS: no trustworthy alibi",
      SUPPRESS: "ALIBI CONFIRMED: trusted evidence of pulse",
    });
  });

  it('never says "false alarm" in labels or rule text', () => {
    const texts = [
      ...Object.values(DISPLAY_LABELS),
      ...[input(), input(leadOff(), abp()), input(silentEcg(), abp()), input(leadOff())].map(
        (i) => decide(i).explanation.rule.text,
      ),
    ];
    for (const t of texts) {
      expect(t.length).toBeGreaterThan(0);
      expect(t.toLowerCase()).not.toContain("false alarm");
    }
  });
});

// Veto-off option (task 10.4, Req 7.2, 13.4): cost reporting only.
describe("decide: disableSilentWitnessVeto option", () => {
  const cases: [string, EngineInput][] = [
    ["no channels", input()],
    ["lead-off + ABP", input(leadOff(), abp())],
    ["silent ECG + ABP", input(silentEcg(), abp())],
    ["lead-off only", input(leadOff())],
    ["silent ECG only", input(silentEcg())],
  ];

  it.each(cases)("default equals explicit { disableSilentWitnessVeto: false } (%s)", (_n, i) => {
    expect(decide(i, { disableSilentWitnessVeto: false })).toEqual(decide(i));
    expect(decide(i, {})).toEqual(decide(i));
  });

  it("silent ECG + trusted covering ABP: default RETAIN veto, veto-off SUPPRESS alibi-confirmed", () => {
    const i = input(silentEcg(), abp());
    const on = decide(i);
    expect(on.verdict).toBe("RETAIN");
    expect(on.explanation.rule.id).toBe("silent-witness-veto");

    const off = decide(i, { disableSilentWitnessVeto: true });
    expect(off.verdict).toBe("SUPPRESS");
    expect(off.explanation.rule.id).toBe("alibi-confirmed");
    expect(off.explanation.rule.text).toContain("ABP");
    // Channel reports are unaffected by the option; only the rule changes.
    expect(off.explanation.channelReports).toEqual(on.explanation.channelReports);
  });

  it("veto-off with no alibi still RETAINs", () => {
    const silentOnly = decide(input(silentEcg()), { disableSilentWitnessVeto: true });
    expect(silentOnly.verdict).toBe("RETAIN");
    expect(silentOnly.explanation.rule.id).toBe("no-trustworthy-alibi");

    const leadOffOnly = decide(input(leadOff()), { disableSilentWitnessVeto: true });
    expect(leadOffOnly.verdict).toBe("RETAIN");
    expect(leadOffOnly.explanation.rule.id).toBe("no-trustworthy-alibi");

    const none = decide(input(), { disableSilentWitnessVeto: true });
    expect(none.verdict).toBe("RETAIN");
    expect(none.explanation.rule.id).toBe("no-evidence");
  });
});
