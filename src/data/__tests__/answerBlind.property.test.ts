// Feature: haunted-ward, Property 2: For any record, toEngineInput(record) has exactly the keys recordId and channels, and changing the record's Label or Split leaves the rendered Verdict_Banner text, Decision_Rule id and text, and every Witness_Card view model identical.
//
// **Validates: Requirements 5.4, 5.6**

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { decode, type Channel, type ProcessedRecord, type Split } from "../../engine/index";
import { analyse, bannerText, clearAnalysisCache, toEngineInput } from "../analysis";
import { witnessCardModel } from "../../ui/witness";

const N = 3750;
const FS = 125;
const DATA_DIR = join(process.cwd(), "public", "data");

/** Real Processed_Records from public/data/, decoded by the engine. Empty if the folder is absent. */
function loadRealRecords(): ProcessedRecord[] {
  let files: string[];
  try {
    files = readdirSync(DATA_DIR).filter((f) => f.endsWith(".json") && f !== "manifest.json");
  } catch {
    return [];
  }
  return files.sort().map((f) => decode(JSON.parse(readFileSync(join(DATA_DIR, f), "utf8"))));
}

const REAL = loadRealRecords();

/** Seeded synthetic record: deterministic from the generated parameters. */
interface SynthParams {
  seed: number;
  ecgMode: "flat" | "beating" | "noise";
  abpMode: "flat" | "beating" | "absent";
  plethMode: "beating" | "absent" | "stopsEarly";
  bpm: number;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pulseTrain(bpm: number, rand: () => number, stopAt = Infinity): Float64Array {
  const out = new Float64Array(N);
  let next = 0.3;
  const beats: number[] = [];
  while (next < 30 && next < stopAt) {
    beats.push(next);
    next += (60 / bpm) * (1 + 0.1 * (rand() - 0.5));
  }
  for (let i = 0; i < N; i++) {
    const tSec = i / FS;
    let v = 0;
    for (const b of beats) {
      const d = tSec - b;
      if (d >= 0 && d < 0.4) v += Math.sin((Math.PI * d) / 0.4) ** 2;
    }
    out[i] = v + 0.01 * (rand() - 0.5);
  }
  return out;
}

function synthRecord(p: SynthParams, label: boolean, split: Split): ProcessedRecord {
  const rand = lcg(p.seed);
  const channels: Channel[] = [];
  const ecg =
    p.ecgMode === "flat"
      ? new Float64Array(N)
      : p.ecgMode === "noise"
        ? Float64Array.from({ length: N }, () => 2 * (rand() - 0.5))
        : pulseTrain(p.bpm, rand);
  channels.push({ name: "II", role: "ECG", samples: ecg });
  if (p.abpMode !== "absent") {
    const abp = p.abpMode === "flat" ? new Float64Array(N).fill(60) : pulseTrain(p.bpm, rand).map((v) => 70 + 40 * v);
    channels.push({ name: "ABP", role: "ABP", samples: abp });
  }
  if (p.plethMode !== "absent") {
    const stop = p.plethMode === "stopsEarly" ? 20 : Infinity;
    channels.push({ name: "PLETH", role: "PLETH", samples: pulseTrain(p.bpm, rand, stop) });
  }
  return { recordId: `synth-${p.seed}`, label, split, fs: FS, channels };
}

const synthArb: fc.Arbitrary<SynthParams> = fc.record({
  seed: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
  ecgMode: fc.constantFrom("flat" as const, "beating" as const, "noise" as const),
  abpMode: fc.constantFrom("flat" as const, "beating" as const, "absent" as const),
  plethMode: fc.constantFrom("beating" as const, "absent" as const, "stopsEarly" as const),
  bpm: fc.integer({ min: 30, max: 200 }),
});

const labelArb = fc.boolean();
const splitArb = fc.constantFrom<Split>("dev", "test");

/** Everything the Ward renders from an analysis: banner text, rule, Witness_Card models. */
function rendered(rec: ProcessedRecord) {
  const a = analyse(rec);
  return {
    result: a,
    view: a.ok
      ? {
          ok: true as const,
          banner: bannerText(a.verdict),
          ruleId: a.explanation.rule.id,
          ruleText: a.explanation.rule.text,
          cards: a.explanation.channelReports.map(witnessCardModel),
        }
      : { ok: false as const, message: a.message },
  };
}

/**
 * Analyse `rec` with its original Label and Split, then with the given ones.
 * The memo cache is cleared between calls, and the second result is checked to be
 * a fresh object, so the engine really runs twice.
 */
function checkInvariance(rec: ProcessedRecord, label: boolean, split: Split): void {
  const input = toEngineInput(rec);
  expect(Object.keys(input).sort()).toEqual(["channels", "recordId"]);
  expect("label" in input).toBe(false);
  expect("split" in input).toBe(false);

  clearAnalysisCache();
  const first = rendered(rec);
  clearAnalysisCache();
  const changed: ProcessedRecord = { ...rec, label, split };
  const second = rendered(changed);
  expect(second.result).not.toBe(first.result);

  expect(second.view).toEqual(first.view);
}

afterEach(() => clearAnalysisCache());

// Each run calls the full engine on real 30 s records; give the suite a
// wall-clock budget well above the 5 s default. Run counts are unchanged.
describe("Property 2: the UI never shows the engine the answer", { timeout: 60_000 }, () => {
  it("toEngineInput keys are exactly recordId and channels for arbitrary extra record fields", () => {
    fc.assert(
      fc.property(
        fc.string(),
        labelArb,
        splitArb,
        fc.dictionary(
          fc.string().filter((k) => !["recordId", "channels", "__proto__"].includes(k)),
          fc.jsonValue(),
        ),
        (recordId, label, split, extra) => {
          const rec = { ...extra, recordId, label, split, fs: FS, channels: [] } as unknown as ProcessedRecord;
          const input = toEngineInput(rec);
          expect(Object.keys(input).sort()).toEqual(["channels", "recordId"]);
          expect(input.recordId).toBe(recordId);
          expect(input.channels).toBe(rec.channels);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("seeded synthetic records: changing Label or Split leaves banner, rule and Witness_Cards identical", () => {
    fc.assert(
      fc.property(synthArb, labelArb, splitArb, labelArb, splitArb, (p, l0, s0, l1, s1) => {
        checkInvariance(synthRecord(p, l0, s0), l1, s1);
      }),
      { numRuns: 100 },
    );
  });

  it.skipIf(REAL.length === 0)(
    "real records from public/data/: changing Label or Split leaves banner, rule and Witness_Cards identical",
    () => {
      fc.assert(
        fc.property(fc.integer({ min: 0, max: Math.max(0, REAL.length - 1) }), labelArb, splitArb, (i, l, s) => {
          const rec = REAL[i];
          if (rec === undefined) throw new Error(`no real record at index ${i}`);
          checkInvariance(rec, l, s);
        }),
        { numRuns: 100 },
      );
    },
  );

  it("every real record passes once with Label and Split both flipped", () => {
    for (const rec of REAL) {
      checkInvariance(rec, !rec.label, rec.split === "dev" ? "test" : "dev");
    }
  });
});
