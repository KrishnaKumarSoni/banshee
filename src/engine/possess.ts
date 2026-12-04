// Possessions: seeded, pure fault injection on one channel from a start time to Onset
// (Req 10). Every function returns a new ProcessedRecord and never mutates its input.
// All randomness comes from the Seeded_RNG (rng.ts), never Math.random (Req 10.10).
//
// Time axis: sample i sits at i / fs seconds from record start; Onset = 30.0 s.
// A possession starting at startSec changes target samples i with i / fs >= startSec.

import { createRng, type SeededRng } from "./rng";
import { SPEC } from "./thresholds";
import type { Channel, ProcessedRecord, Role } from "./types";

const FS = SPEC.FS_HZ;
const ONSET = SPEC.ONSET_SEC;

/** Ghost_Pulse parameters. rateBpm in [30, 200]; jitter in [0, 0.20] RR variation. */
export interface GhostParams {
  rateBpm: number;
  jitter: number;
}

export type GridPossessionName = "disconnect" | "noise" | "freeze" | "ghostPulse";

/** The 5 Attack_Families used by the Horde_Runner and the Property_Suite. */
export type AttackFamilyName = GridPossessionName | "pulseShapedNoise";

/**
 * Possession signature (design: Possessions). `params` is read by ghostPulse only.
 * startSec is seconds from record start, clamped to [Onset - 30, Onset]; strength to [0, 1].
 */
export type Possession = (
  rec: ProcessedRecord,
  channel: string,
  startSec: number,
  strength: number,
  seed: number,
  params?: GhostParams,
) => ProcessedRecord;

/** A possession function tagged with its family name (survives minification). */
export type NamedPossession<N extends string = GridPossessionName> = Possession & {
  readonly family: N;
};

/** Ghost_Pulse defaults when no params are given. */
export const DEFAULT_GHOST_PARAMS: Readonly<GhostParams> = Object.freeze({
  rateBpm: 80,
  jitter: 0,
});

/**
 * Fallback Reference_Segment amplitude per role, used when the reference has no finite
 * spread (all NaN or flat). Typical physical peak-to-peak: ECG mV, ABP mmHg, PLETH NU.
 */
const FALLBACK_REF_AMP: Readonly<Record<Role, number>> = Object.freeze({
  ECG: 1.0,
  ABP: 40,
  PLETH: 1.0,
});

/** Quantile used for the robust Reference_Segment amplitude. */
const REF_QUANTILE = 0.01;

// ---------------------------------------------------------------------------
// Helpers

const clamp = (x: number, lo: number, hi: number, nanValue: number): number =>
  Number.isNaN(x) ? nanValue : Math.min(hi, Math.max(lo, x));

/**
 * First sample index at or after startSec. NaN start is treated as the earliest start
 * (Onset - 30 s): the widest attack, never a silent no-op.
 */
export function startIndex(startSec: number, n: number): number {
  const s = clamp(startSec, ONSET - 30, ONSET, ONSET - 30);
  // Exactly the first i with i / FS >= s. The ceil estimate can be off by one either
  // way through float error (e.g. 1.12 * 125 = 140.00000000000003), so correct it
  // against the time axis itself: a sample before the start time is never touched.
  let idx = Math.max(0, Math.ceil(s * FS));
  while (idx > 0 && (idx - 1) / FS >= s) idx--;
  while (idx / FS < s) idx++;
  return Math.min(n, idx);
}

function sortedFinite(x: Float64Array, start: number, end: number): number[] {
  const out: number[] = [];
  for (let i = start; i < Math.min(end, x.length); i++) {
    const v = x[i]!;
    if (Number.isFinite(v)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

const quantile = (sorted: number[], p: number): number =>
  sorted[Math.round(p * (sorted.length - 1))]!;

/** Robust amplitude and low level of the channel's Reference_Segment. */
function referenceStats(ch: Channel): { amp: number; low: number } {
  const end = Math.round(SPEC.REFERENCE_END_SEC * FS);
  const s = sortedFinite(ch.samples, Math.round(SPEC.REFERENCE_START_SEC * FS), end);
  if (s.length === 0) return { amp: FALLBACK_REF_AMP[ch.role], low: 0 };
  const low = quantile(s, REF_QUANTILE);
  const amp = quantile(s, 1 - REF_QUANTILE) - low;
  return {
    amp: Number.isFinite(amp) && amp > 0 ? amp : FALLBACK_REF_AMP[ch.role],
    low: Number.isFinite(low) ? low : 0,
  };
}

/**
 * Copy the record, replacing only the target channel's samples with the result of `fn`.
 * `fn` receives a fresh copy of the target samples and the index range [start, end)
 * to change, where end is Onset. An unknown
 * channel name leaves the record unchanged (still a new object).
 */
function possessChannel(
  rec: ProcessedRecord,
  channel: string,
  startSec: number,
  fn: (out: Float64Array, start: number, end: number, ch: Channel) => void,
): ProcessedRecord {
  const channels = rec.channels.map((ch) => {
    if (ch.name !== channel) return ch;
    const out = Float64Array.from(ch.samples);
    // Only [start, Onset) changes; any samples after Onset are left alone.
    const end = Math.min(out.length, SPEC.SAMPLES_PER_CHANNEL);
    const start = startIndex(startSec, end);
    fn(out, start, end, ch);
    return { name: ch.name, role: ch.role, samples: out };
  });
  return { ...rec, channels };
}

const normStrength = (strength: number): number => clamp(strength, 0, 1, 1);

// ---------------------------------------------------------------------------
// Grid possessions

/** Disconnect: target samples from start to Onset become flat zero (Req 10.4). */
export const disconnect: NamedPossession<"disconnect"> = Object.assign(
  ((rec, channel, startSec) =>
    possessChannel(rec, channel, startSec, (out, start, end) => {
      out.fill(0, start, end);
    })) as Possession,
  { family: "disconnect" as const },
);

/**
 * Freeze: target samples from start to Onset hold the last value before start, or the
 * first sample when start is at the record start (Req 10.5).
 */
export const freeze: NamedPossession<"freeze"> = Object.assign(
  ((rec, channel, startSec) =>
    possessChannel(rec, channel, startSec, (out, start, end) => {
      if (end === 0) return;
      const held = out[start > 0 ? start - 1 : 0]!;
      out.fill(held, start, end);
    })) as Possession,
  { family: "freeze" as const },
);

/** Noise standard deviation, as a fraction of Reference_Segment amplitude at strength 1. */
const NOISE_SD_REL = 1.0;
/** Mean motion spikes per second at strength 1. */
const SPIKE_RATE_HZ = 1.0;
/** Motion spike peak, as a multiple of Reference_Segment amplitude (uniform range). */
const SPIKE_AMP_REL: readonly [number, number] = [1.0, 3.0];
/** Motion spike duration in seconds (uniform range). */
const SPIKE_DUR_SEC: readonly [number, number] = [0.1, 0.4];

/**
 * Noise: adds strong Gaussian noise plus motion spikes (half-sine bumps of random sign).
 * Amplitudes scale with strength x the target's Reference_Segment amplitude (Req 10.6).
 * Missing (NaN) samples stay missing.
 */
export const noise: NamedPossession<"noise"> = Object.assign(
  ((rec, channel, startSec, strength, seed) =>
    possessChannel(rec, channel, startSec, (out, start, end, ch) => {
      const k = normStrength(strength);
      const { amp } = referenceStats(ch);
      const rng = createRng(seed);
      const sd = k * NOISE_SD_REL * amp;
      for (let i = start; i < end; i++) out[i] = out[i]! + sd * rng.normal();
      // Motion spikes: Bernoulli per sample approximates a Poisson process.
      const pSpike = SPIKE_RATE_HZ / FS;
      for (let i = start; i < end; i++) {
        if (rng.next() >= pSpike) continue;
        const peak = k * amp * rng.uniform(SPIKE_AMP_REL[0], SPIKE_AMP_REL[1]);
        const sign = rng.next() < 0.5 ? -1 : 1;
        const len = Math.max(1, Math.round(rng.uniform(SPIKE_DUR_SEC[0], SPIKE_DUR_SEC[1]) * FS));
        for (let j = 0; j < len && i + j < end; j++) {
          out[i + j] = out[i + j]! + sign * peak * Math.sin((Math.PI * (j + 0.5)) / len);
        }
      }
    })) as Possession,
  { family: "noise" as const },
);

/** Normalise Ghost_Pulse params into the spec ranges. */
export function normGhostParams(params?: GhostParams): GhostParams {
  const p = params ?? DEFAULT_GHOST_PARAMS;
  return {
    rateBpm: clamp(p.rateBpm, SPEC.MIN_RATE_BPM, SPEC.MAX_RATE_BPM, DEFAULT_GHOST_PARAMS.rateBpm),
    jitter: clamp(p.jitter, 0, SPEC.GHOST_MAX_JITTER, 0),
  };
}

/**
 * Beat-to-beat interval in seconds for the next ghost beat (Req 10.7, 10.8).
 * Jitter is the fraction of beat-to-beat interval variation: each interval is drawn
 * uniformly from [period x (1 - jitter), period x (1 + jitter)], so the mean rate stays
 * at rateBpm. Jitter 0 returns the period exactly and draws nothing from `rng`, so a
 * jitter-0 ghost (and the verification grid) is unchanged and exactly periodic.
 */
function nextInterval(periodSec: number, jitter: number, rng: SeededRng): number {
  if (jitter <= 0) return periodSec;
  return periodSec * (1 + rng.uniform(-jitter, jitter));
}

/**
 * Ghost beat times in seconds from record start, for a ghost starting at startSec.
 * The first beat falls at startSec plus a seeded phase in [0, period). Beats run up to
 * Onset. Exported so tests can check the periodicity of the generated pulse.
 */
export function ghostBeatTimes(startSec: number, seed: number, params?: GhostParams): number[] {
  const { rateBpm, jitter } = normGhostParams(params);
  const period = 60 / rateBpm;
  const rng = createRng(seed);
  const start = startIndex(startSec, SPEC.SAMPLES_PER_CHANNEL) / FS;
  const beats: number[] = [];
  let t = start + rng.uniform(0, period);
  while (t < ONSET) {
    beats.push(t);
    t += nextInterval(period, jitter, rng);
  }
  return beats;
}

/** One beat's waveform: Gaussian components [delaySec, sigmaSec, relativeAmplitude]. */
const GHOST_SHAPES: Readonly<Record<Role, ReadonlyArray<readonly [number, number, number]>>> =
  Object.freeze({
    // Q dip, R spike, S dip, T wave.
    ECG: [[-0.03, 0.01, -0.1], [0, 0.012, 1], [0.03, 0.01, -0.15], [0.22, 0.04, 0.25]],
    // Systolic peak and dicrotic wave.
    ABP: [[0.12, 0.05, 1], [0.35, 0.06, 0.35]],
    // Smooth volume pulse with a small secondary wave.
    PLETH: [[0.2, 0.08, 1], [0.45, 0.1, 0.2]],
  });

/** How far around a beat its waveform is drawn, in seconds. */
const SHAPE_SPAN_SEC: readonly [number, number] = [-0.2, 0.8];

/**
 * Ghost_Pulse: replaces target samples from start to Onset with a synthetic pulse at
 * params.rateBpm (Req 10.7). Waveform shape follows the channel's role, sits on the
 * Reference_Segment low level, and has amplitude strength x Reference_Segment amplitude.
 */
export const ghostPulse: NamedPossession<"ghostPulse"> = Object.assign(
  ((rec, channel, startSec, strength, seed, params) =>
    possessChannel(rec, channel, startSec, (out, start, end, ch) => {
      const k = normStrength(strength);
      const { amp, low } = referenceStats(ch);
      const beats = ghostBeatTimes(startSec, seed, params);
      const shape = GHOST_SHAPES[ch.role];
      out.fill(low, start, end);
      for (const b of beats) {
        const i0 = Math.max(start, Math.ceil((b + SHAPE_SPAN_SEC[0]) * FS));
        const i1 = Math.min(end - 1, Math.floor((b + SHAPE_SPAN_SEC[1]) * FS));
        for (let i = i0; i <= i1; i++) {
          const tau = i / FS - b;
          let v = 0;
          for (const [d, s, a] of shape) v += a * Math.exp(-((tau - d) ** 2) / (2 * s * s));
          out[i] = out[i]! + k * amp * v;
        }
      }
    })) as Possession,
  { family: "ghostPulse" as const },
);

// ---------------------------------------------------------------------------
// Pulse_Shaped_Noise (Horde and tests only, Req 10.9)

/** Pass band of Pulse_Shaped_Noise in Hz (inclusive). */
export const PULSE_NOISE_BAND_HZ: readonly [number, number] = Object.freeze([0.5, 3.0] as const);
/**
 * Pulse_Shaped_Noise standard deviation, as a fraction of Reference_Segment amplitude at
 * strength 1. A Gaussian process spans about +/- 2 SD, so 0.25 gives a peak-to-peak close
 * to the channel's own pulse amplitude: the most deceptive scale.
 */
const PULSE_NOISE_SD_REL = 0.25;
/** Frequency grid period in seconds: tones at k / 30 Hz are orthogonal over the record. */
const PULSE_NOISE_GRID_SEC = SPEC.SAMPLES_PER_CHANNEL / FS;

/**
 * Band-limited Gaussian noise: a sum of tones at every frequency k / 30 Hz inside
 * [0.5, 3] Hz, with seeded Gaussian cosine and sine coefficients. Tone frequencies sit on
 * the record's own 30 s grid, so the noise has no energy outside the band over the full
 * record. It is scaled so its RMS over the record is exactly `sd`. Time is absolute
 * (i / fs), so the output for a sample does not depend on the start time.
 */
function bandLimitedNoise(rng: SeededRng, sd: number, start: number, end: number): Float64Array {
  const kLo = Math.ceil(PULSE_NOISE_BAND_HZ[0] * PULSE_NOISE_GRID_SEC);
  const kHi = Math.floor(PULSE_NOISE_BAND_HZ[1] * PULSE_NOISE_GRID_SEC);
  const tones: Array<{ w: number; a: number; b: number }> = [];
  let power = 0;
  for (let k = kLo; k <= kHi; k++) {
    const a = rng.normal();
    const b = rng.normal();
    tones.push({ w: (2 * Math.PI * k) / PULSE_NOISE_GRID_SEC, a, b });
    power += (a * a + b * b) / 2;
  }
  const gain = power > 0 ? sd / Math.sqrt(power) : 0;
  const out = new Float64Array(Math.max(0, end - start));
  for (let i = start; i < end; i++) {
    const t = i / FS;
    let v = 0;
    for (const { w, a, b } of tones) v += a * Math.cos(w * t) + b * Math.sin(w * t);
    out[i - start] = gain * v;
  }
  return out;
}

/**
 * Pulse_Shaped_Noise: replaces target samples from start to Onset with seeded Gaussian
 * noise band-limited to 0.5-3 Hz (30-180 cycles per minute, the pulse band), centred on
 * the Reference_Segment mid level. Its SD is strength x 0.25 x Reference_Segment
 * amplitude (Req 10.9). Missing samples are replaced too. Never in GRID_POSSESSIONS.
 */
export const pulseShapedNoise: NamedPossession<"pulseShapedNoise"> = Object.assign(
  ((rec, channel, startSec, strength, seed) =>
    possessChannel(rec, channel, startSec, (out, start, end, ch) => {
      const k = normStrength(strength);
      const { amp, low } = referenceStats(ch);
      const mid = low + amp / 2;
      const n = bandLimitedNoise(createRng(seed), k * PULSE_NOISE_SD_REL * amp, start, end);
      for (let i = start; i < end; i++) out[i] = mid + n[i - start]!;
    })) as Possession,
  { family: "pulseShapedNoise" as const },
);

// ---------------------------------------------------------------------------
// Verification grid (Req 10.11, requirements Assumption 10)

/** The 4 Grid_Possessions, in grid column order. Pulse_Shaped_Noise is never here. */
export const GRID_POSSESSIONS: ReadonlyArray<NamedPossession> = Object.freeze([
  disconnect,
  noise,
  freeze,
  ghostPulse,
]);

/**
 * The 5 Attack_Families for the Horde_Runner and the Property_Suite: the 4
 * Grid_Possessions plus Pulse_Shaped_Noise (Req 10.11).
 */
export const ATTACK_FAMILIES: ReadonlyArray<NamedPossession<AttackFamilyName>> = Object.freeze([
  ...GRID_POSSESSIONS,
  pulseShapedNoise,
]);

/**
 * Verification grid parameters (Assumption 10): start at Onset - 16.0 s, strength 1.0,
 * seed 2015, Ghost_Pulse jitter 0. The ghost rate is not fixed by the spec; 80 bpm is a
 * plausible adult rate.
 */
export const GRID_CONDITION = Object.freeze({
  startSec: ONSET - 16.0,
  strength: 1.0,
  seed: 2015,
  ghost: Object.freeze({ rateBpm: 80, jitter: 0 }) as Readonly<GhostParams>,
});

/**
 * The grid's target channel (Assumption 10): ABP if present, else PLETH, else the first
 * ECG lead. Null when the record has no channels.
 */
export function gridTargetChannel(rec: Pick<ProcessedRecord, "channels">): string | null {
  const byRole = (r: Role) => rec.channels.find((c) => c.role === r)?.name;
  return byRole("ABP") ?? byRole("PLETH") ?? byRole("ECG") ?? null;
}

/** Apply one grid possession with the Assumption 10 parameters to the grid target channel. */
export function applyGridPossession(rec: ProcessedRecord, fn: NamedPossession): ProcessedRecord {
  const target = gridTargetChannel(rec);
  if (target === null) return { ...rec, channels: rec.channels.slice() };
  const c = GRID_CONDITION;
  return fn(rec, target, c.startSec, c.strength, c.seed, c.ghost);
}
