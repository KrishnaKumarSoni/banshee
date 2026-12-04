// Feature: haunted-ward, Property 1: For any record (real or synthetic, clean or possessed), the Verdict_Banner text equals DISPLAY_LABELS[v] where v is the verdict returned by decide(toEngineInput(record)).
//
// **Validates: Requirements 4.5, 4.6, 5.3, 5.5**
//
// Records: the real Processed_Records in public/data/ (when present) and seeded
// synthetic records (the engine exports no record generators). Each is tested
// clean and possessed with the engine's GRID_POSSESSIONS (disconnect, noise,
// freeze, ghostPulse). The UI never possesses or decides anything itself: the
// oracle is a direct engine call, the subject is the UI adapter `analyse`.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import {
  decide,
  decode,
  DISPLAY_LABELS,
  GRID_POSSESSIONS,
  SAMPLES_PER_CHANNEL,
  FS_HZ,
  ONSET_SEC,
  type Channel,
  type GhostParams,
  type NamedPossession,
  type ProcessedRecord,
  type Role,
  type Verdict,
} from "../../engine/index";
import { analyse, bannerText, clearAnalysisCache, CLEAN_KEY, toEngineInput } from "../analysis";

const N = SAMPLES_PER_CHANNEL;
const FS = FS_HZ;
const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];

// --- Real records -------------------------------------------------------------

const dataDir = fileURLToPath(new URL("../../../public/data/", import.meta.url));
const realRecords: ProcessedRecord[] = existsSync(dataDir)
  ? readdirSync(dataDir)
      .filter((f) => f.endsWith(".json") && f !== "manifest.json")
      .sort()
      .map((f) => decode(JSON.parse(readFileSync(dataDir + f, "utf8"))))
  : [];

// --- Seeded synthetic records ---------------------------------------------------

/** Small seeded PRNG for test data only (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

type Mode = "pulse" | "flat" | "noise" | "missing" | "stopsBeating";

interface ChannelSpec {
  role: Role;
  mode: Mode;
  rateBpm: number;
  amp: number;
  jitter: number;
  noiseAmp: number;
  stopSec: number;
  seed: number;
}

const BASE: Record<Role, number> = { ECG: 0, ABP: 80, PLETH: 1 };

/** Pulse-like waveform: a narrow bump per beat, with jittered RR intervals. */
function buildChannel(name: string, s: ChannelSpec): Channel {
  const rnd = prng(s.seed);
  const out = new Float64Array(N);
  const base = BASE[s.role];
  if (s.mode === "missing") {
    out.fill(Number.NaN);
    return { name, role: s.role, samples: out };
  }
  if (s.mode === "flat") {
    out.fill(base);
    return { name, role: s.role, samples: out };
  }
  const beats: number[] = [];
  if (s.mode === "pulse" || s.mode === "stopsBeating") {
    const rr = 60 / s.rateBpm;
    const stop = s.mode === "stopsBeating" ? s.stopSec : ONSET_SEC;
    for (let t = rnd() * rr; t < stop; t += rr * (1 + s.jitter * (2 * rnd() - 1))) beats.push(t);
  }
  const width = s.role === "ECG" ? 0.03 : 0.12;
  let b = 0;
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    while (b + 1 < beats.length && beats[b + 1]! <= t) b++;
    let v = 0;
    for (const k of [b, b + 1]) {
      const bt = beats[k];
      if (bt === undefined) continue;
      const d = (t - bt) / width;
      v += Math.exp(-d * d);
    }
    out[i] = base + s.amp * v + s.noiseAmp * (2 * rnd() - 1) * (s.mode === "noise" ? s.amp : 0.05 * s.amp);
  }
  return { name, role: s.role, samples: out };
}

const channelSpecArb: fc.Arbitrary<ChannelSpec> = fc.record({
  role: fc.constantFrom(...ROLES),
  mode: fc.constantFrom<Mode>("pulse", "pulse", "flat", "noise", "missing", "stopsBeating"),
  rateBpm: fc.integer({ min: 20, max: 220 }),
  amp: fc.double({ min: 0.2, max: 60, noNaN: true }),
  jitter: fc.double({ min: 0, max: 0.2, noNaN: true }),
  noiseAmp: fc.double({ min: 0, max: 1, noNaN: true }),
  stopSec: fc.double({ min: 0, max: ONSET_SEC, noNaN: true }),
  seed: fc.integer({ min: 0, max: 0x7fffffff }),
});

let synthCounter = 0;
const syntheticRecordArb: fc.Arbitrary<ProcessedRecord> = fc
  .record({
    specs: fc.array(channelSpecArb, { minLength: 1, maxLength: 4 }),
    label: fc.boolean(),
    split: fc.constantFrom<"dev" | "test">("dev", "test"),
  })
  .map(({ specs, label, split }) => ({
    // Unique id per generated record so the analysis memo never mixes records.
    recordId: `synth-${synthCounter++}`,
    label,
    split,
    fs: 125 as const,
    channels: specs.map((s, k) => buildChannel(`${s.role}${k}`, s)),
  }));

// --- Possession configs (engine possessions only) -------------------------------

interface PossessionConfig {
  fn: NamedPossession;
  channelPick: number;
  startSec: number;
  strength: number;
  seed: number;
  ghost: GhostParams;
}

const possessionArb: fc.Arbitrary<PossessionConfig> = fc.record({
  fn: fc.constantFrom(...GRID_POSSESSIONS),
  channelPick: fc.nat(),
  // 0.5 s grid over the 30 s record (Assumption 8 Lab ranges).
  startSec: fc.integer({ min: 0, max: 60 }).map((k) => k / 2),
  strength: fc.double({ min: 0, max: 1, noNaN: true }),
  seed: fc.integer({ min: 0, max: 0x7fffffff }),
  ghost: fc.record({
    rateBpm: fc.integer({ min: 30, max: 200 }),
    jitter: fc.double({ min: 0, max: 0.2, noNaN: true }),
  }),
});

let possessionCounter = 0;
function possess(rec: ProcessedRecord, c: PossessionConfig): { rec: ProcessedRecord; key: string } {
  const ch = rec.channels[c.channelPick % rec.channels.length]!;
  const params = c.fn.family === "ghostPulse" ? c.ghost : undefined;
  const out = c.fn(rec, ch.name, c.startSec, c.strength, c.seed, params);
  return { rec: out, key: `${c.fn.family}:${ch.name}:${c.startSec}:${c.strength}:${c.seed}:${possessionCounter++}` };
}

// --- The property ---------------------------------------------------------------

function expectBannerMatchesEngine(rec: ProcessedRecord, key: string): Verdict | null {
  let oracle: Verdict | null = null;
  let threw = false;
  try {
    oracle = decide(toEngineInput(rec)).verdict;
  } catch {
    threw = true;
  }
  const result = analyse(rec, key);
  if (threw) {
    // Engine error: the UI shows no verdict banner at all.
    expect(result.ok).toBe(false);
    return null;
  }
  expect(result.ok).toBe(true);
  if (!result.ok) return null;
  expect(result.verdict).toBe(oracle);
  expect(bannerText(result.verdict)).toBe(DISPLAY_LABELS[oracle!]);
  return oracle;
}

// Each run calls the full engine on real 30 s records; give the suite a
// wall-clock budget well above the 5 s default. Run counts are unchanged.
describe("Property 1: Verdict banner equals the engine display label", { timeout: 60_000 }, () => {
  beforeEach(() => clearAnalysisCache());

  it("bannerText is DISPLAY_LABELS for both verdicts", () => {
    for (const v of ["RETAIN", "SUPPRESS"] as const) expect(bannerText(v)).toBe(DISPLAY_LABELS[v]);
  });

  it.runIf(realRecords.length > 0)("every real record, clean", () => {
    const seen = new Set<Verdict>();
    for (const rec of realRecords) {
      const v = expectBannerMatchesEngine(rec, CLEAN_KEY);
      if (v) seen.add(v);
    }
    // Both banners are exercised on the real dataset.
    expect(seen.size).toBe(2);
  });

  it.runIf(realRecords.length > 0)("real records, possessed with engine GRID_POSSESSIONS", () => {
    fc.assert(
      fc.property(fc.constantFrom(...realRecords), possessionArb, (rec, cfg) => {
        const p = possess(rec, cfg);
        expectBannerMatchesEngine(p.rec, p.key);
      }),
      { numRuns: 150, seed: 0x6a11 },
    );
  });

  it("seeded synthetic records, clean", () => {
    fc.assert(
      fc.property(syntheticRecordArb, (rec) => {
        expectBannerMatchesEngine(rec, CLEAN_KEY);
      }),
      { numRuns: 150, seed: 0xb5ee },
    );
  });

  it("seeded synthetic records, possessed with engine GRID_POSSESSIONS", () => {
    fc.assert(
      fc.property(syntheticRecordArb, possessionArb, (rec, cfg) => {
        const p = possess(rec, cfg);
        expectBannerMatchesEngine(p.rec, p.key);
      }),
      { numRuns: 150, seed: 0x9057 },
    );
  });
});
