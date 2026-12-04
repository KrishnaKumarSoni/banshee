import { describe, expect, it } from "vitest";
import { naiveFilter } from "./naive";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, EngineInput, Role } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;

const gauss = (t: number, mu: number, sigma: number) =>
  Math.exp(-((t - mu) ** 2) / (2 * sigma * sigma));

function beatTimes(bpm: number): number[] {
  const out: number[] = [];
  for (let t = 0.5; t < SPEC.ONSET_SEC - 0.2; t += 60 / bpm) out.push(t);
  return out;
}

function pulse(role: Role, bpm = 75, seed = 2): Channel {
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
  return { name: role, role, samples: s };
}

function ecg(bpm = 75, seed = 1): Channel {
  const rng = createRng(seed);
  const beats = beatTimes(bpm);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    let v = 0.02 * rng.normal();
    for (const b of beats) {
      if (Math.abs(t - b) > 0.6) continue;
      v += gauss(t, b, 0.012) - 0.15 * gauss(t, b + 0.03, 0.01) + 0.25 * gauss(t, b + 0.22, 0.04);
    }
    s[i] = v;
  }
  return { name: "II", role: "ECG", samples: s };
}

function flat(role: Role, value: number): Channel {
  return { name: role, role, samples: new Float64Array(N).fill(value) };
}

/** Strong white noise plus motion spikes, no heartbeat at all. */
function noisyAbp(seed = 7): Channel {
  const rng = createRng(seed);
  const s = new Float64Array(N);
  for (let i = 0; i < N; i++) s[i] = 80 + 30 * rng.normal();
  for (let k = 0; k < 40; k++) {
    const at = Math.floor(rng.next() * (N - 10));
    for (let j = 0; j < 10; j++) s[at + j] = s[at + j]! + 150;
  }
  return { name: "ABP", role: "ABP", samples: s };
}

const input = (...channels: Channel[]): EngineInput => ({ recordId: "synthetic", channels });

describe("naiveFilter", () => {
  it("SUPPRESSes when ABP shows beats across the evidence window", () => {
    const r = naiveFilter(input(flat("ECG", 0), pulse("ABP")));
    expect(r.verdict).toBe("SUPPRESS");
    expect(r.rule.id).toBe("naive-pulse-beats");
    expect(r.rule.text).toContain("ABP");
    expect(r.channelReports).toHaveLength(1);
    const abp = r.channelReports[0]!;
    expect(abp.role).toBe("ABP");
    expect(abp.fullCoverage).toBe(true);
    expect(abp.longestGapSec).toBeLessThan(4);
    expect(abp.heartRateBpm).toBeGreaterThan(70);
    expect(abp.heartRateBpm).toBeLessThan(80);
  });

  it("SUPPRESSes on PLETH beats too", () => {
    expect(naiveFilter(input(pulse("PLETH"))).verdict).toBe("SUPPRESS");
  });

  it("RETAINs when only ECG has beats: it never looks at ECG", () => {
    const r = naiveFilter(input(ecg()));
    expect(r.verdict).toBe("RETAIN");
    expect(r.channelReports).toHaveLength(0);
    expect(r.rule.id).toBe("naive-no-pulse-channel");
  });

  it("RETAINs when ECG beats but the pulse channel is flat", () => {
    const r = naiveFilter(input(ecg(), flat("ABP", 80)));
    expect(r.verdict).toBe("RETAIN");
    expect(r.rule.id).toBe("naive-no-pulse-beats");
    expect(r.channelReports[0]!.beatsFound).toBe(0);
    expect(r.channelReports[0]!.longestGapSec).toBe(16);
  });

  it("SUPPRESSes on strong noise in ABP: intended, the naive filter has no trust checks", () => {
    const r = naiveFilter(input(flat("ECG", 0), noisyAbp()));
    expect(r.verdict).toBe("SUPPRESS");
  });

  it("RETAINs with no channels", () => {
    const r = naiveFilter(input());
    expect(r.verdict).toBe("RETAIN");
    expect(r.rule.text.length).toBeGreaterThan(0);
  });

  it("reports pulse channels in input order and never says 'false alarm'", () => {
    const r = naiveFilter(input(pulse("PLETH"), ecg(), pulse("ABP")));
    expect(r.channelReports.map((c) => c.role)).toEqual(["PLETH", "ABP"]);
    expect(r.rule.text.toLowerCase()).not.toContain("false alarm");
  });
});
