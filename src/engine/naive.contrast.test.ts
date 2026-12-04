// Naive_Filter contrast (task 10.7, Req 9.2, 7.3).
//
// A possession on the pulse channel (ABP or PLETH) during a real asystole makes the
// naive filter, which trusts any detected beats, silence the alarm. Banshee must keep
// screaming, and the possessed channel must never be the alibi.
//
// Fixtures are chosen for margin against detector tuning: real true alarms whose
// clean pulse channel shows no full-coverage beats to the naive filter in the
// benchmark, attacked at grid strength 1.0 from Onset - 16 s, plus one seeded
// synthetic asystole where every channel is silent.

import { describe, expect, it } from "vitest";
import { loadRecord } from "../../scripts/lib/loadRecords";
import { decide } from "./decision";
import { naiveFilter } from "./naive";
import { GRID_CONDITION, ghostPulse, gridTargetChannel, noise, type NamedPossession } from "./possess";
import { createRng } from "./rng";
import { SPEC } from "./thresholds";
import type { ProcessedRecord } from "./types";

const TIMEOUT_MS = 60_000;
const START = SPEC.ONSET_SEC - 16.0;
const STRENGTH = 1.0;
const SEED = GRID_CONDITION.seed;
const GHOST = { rateBpm: 80, jitter: 0 };

/** Real true alarms with their pulse channel role: two ABP, two PLETH. */
const REAL_TRUE_ALARMS = ["a639l", "a670s", "a185l", "a796s"] as const;

const ATTACKS: ReadonlyArray<NamedPossession> = [noise, ghostPulse];

/** Seeded synthetic true asystole: no QRS on ECG, no pulse on ABP, both connected. */
function syntheticAsystole(): ProcessedRecord {
  const N = SPEC.SAMPLES_PER_CHANNEL;
  const FS = SPEC.FS_HZ;
  const rng = createRng(99);
  const ecg = new Float64Array(N);
  const abp = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    ecg[i] = 0.05 * Math.sin(2 * Math.PI * 0.2 * t) + 0.02 * rng.normal();
    // Arrest: pressure decays monotonically toward a plateau, no pulsatile component.
    abp[i] = 20 + 30 * Math.exp(-t / 8) + 0.05 * rng.normal();
  }
  return {
    recordId: "synthetic-asystole",
    label: true,
    split: "dev",
    fs: 125,
    channels: [
      { name: "II", role: "ECG", samples: ecg },
      { name: "ABP", role: "ABP", samples: abp },
    ],
  };
}

function expectContrast(rec: ProcessedRecord, attack: NamedPossession): void {
  const target = gridTargetChannel(rec);
  expect(target).not.toBeNull();
  const targetCh = rec.channels.find((c) => c.name === target)!;
  expect(["ABP", "PLETH"]).toContain(targetCh.role);

  const possessed = attack(rec, target!, START, STRENGTH, SEED, GHOST);

  const naive = naiveFilter(possessed);
  expect(naive.verdict, `${rec.recordId} ${attack.family}: naive filter should be fooled`).toBe("SUPPRESS");
  const naiveTarget = naive.channelReports.find((r) => r.name === target);
  expect(naiveTarget?.fullCoverage).toBe(true);

  const banshee = decide({ recordId: possessed.recordId, channels: possessed.channels });
  const reports = banshee.explanation.channelReports;
  const alibis = reports.filter((r) => r.trusted && r.longestGapSec < SPEC.GAP_LIMIT_SEC);
  expect(
    banshee.verdict,
    `${rec.recordId} ${attack.family} on ${target}: Banshee suppressed via ${banshee.explanation.rule.id}; ` +
      `covering trusted witnesses: ${alibis.map((r) => `${r.name} (${r.role})`).join(", ") || "none"}`,
  ).toBe("RETAIN");
  expect(banshee.explanation.rule.id).not.toBe("alibi-confirmed");
  // The possessed channel itself is never believed.
  expect(reports.find((r) => r.name === target)?.trusted).toBe(false);
}

describe("Naive_Filter contrast: possessed pulse channel during real asystole", () => {
  for (const id of REAL_TRUE_ALARMS) {
    for (const attack of ATTACKS) {
      it(
        `${id}: ${attack.family} on pulse channel -> naive SUPPRESS, Banshee RETAIN`,
        () => {
          const rec = loadRecord(id);
          expect(rec.label).toBe(true);
          expectContrast(rec, attack);
        },
        TIMEOUT_MS,
      );
    }
  }
});

describe("Naive_Filter contrast: seeded synthetic asystole", () => {
  for (const attack of ATTACKS) {
    it(
      `${attack.family} on ABP -> naive SUPPRESS, Banshee RETAIN`,
      () => {
        const rec = syntheticAsystole();
        // Precondition: clean, every channel silent, so Banshee screams. The naive
        // verdict on the clean record is not asserted: its untrusted detector already
        // fires on the small noise of a flat arrest-pressure trace (intended, Req 9).
        expect(decide({ recordId: rec.recordId, channels: rec.channels }).verdict).toBe("RETAIN");
        expectContrast(rec, attack);
      },
      TIMEOUT_MS,
    );
  }
});
