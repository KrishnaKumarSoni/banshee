// Trust_Checker (Req 5). Rough version; thresholds are refined on dev records in
// tasks 10.3 and 11.3.
//
// Two kinds of witness (safety.md):
// - trusted (alibi witness): passes all six checks, in order. The first failure is
//   reported.
// - silent (Silent_Witness): passes checks 1-3 and Longest_Gap >= 4.0 s. Checks 4-6
//   need beats, so they do not apply to a channel that is truthfully silent.
// A channel failing any of checks 1-3 is no evidence: neither trusted nor silent.
//
// Segments:
// - Checks 1-5 judge the Evidence_Window [14.0, 30.0) s.
// - Check 6 compares Evidence_Window beat shapes with a template built from the
//   Reference_Segment [0.0, 10.0) s. The reference itself must pass checks 1-5 and
//   hold at least 5 beats, else check 6 fails (the channel cannot be an alibi).
//
// Lead-off flatline versus connected asystole (check 1 and check 3):
// - A lead-off or disconnected channel is constant or almost constant: exact zero,
//   a railed constant, or a toggle of one or two quantisation steps. Check 1 fails
//   it when the Evidence_Window peak-to-peak is below max(per-role absolute floor,
//   FLAT_PTP_REL x reference amplitude). The ECG floor is 0.05 mV, which is ~50
//   quantisation steps at the 0.001 mV resolution of the processed data. Check 2
//   separately catches any run of identical samples of 0.5 s or more, which a
//   resampled, connected, analog signal does not produce.
// - A connected asystolic ECG shows baseline wander (energy well below 5 Hz) plus
//   low-level noise. Its peak-to-peak clears the floor, and it must not be thrown
//   out as "noise". Two choices protect it:
//   (a) For ECG, noise energy is measured above the QRS band (> 15 Hz), not
//       "outside the QRS band": wander and T/P waves below 5 Hz are physiological,
//       not noise. (Deviation from the design table wording, documented here.)
//   (b) Check 3 fails only if the high-frequency energy ratio exceeds NOISE_RATIO
//       AND the high-frequency RMS is at least NOISE_FLOOR_REL of the channel's
//       reference amplitude. Noise too small to hide the channel's own beats does
//       not dominate it, so a quiet but connected lead stays a Silent_Witness.
//   Without a usable reference amplitude the gate is off and the plain ratio
//   applies (stricter: such a channel cannot be an alibi anyway, check 6).
//
// Safety: anything missing, non-finite or not computable fails the check it
// belongs to. Nothing ambiguous is ever counted as trusted. Only the first 3750
// samples (before Onset) are read; samples after Onset are ignored (P3).

import { butter2, filtfilt } from "./beats";
import { evidenceBeats, longestGapSec } from "./report";
import { SPEC, THRESHOLDS } from "./thresholds";
import type { Channel, Role, TrustCheckNumber, TrustResult } from "./types";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;
const EV_START = Math.round(SPEC.EVIDENCE_WINDOW_START_SEC * FS); // 1750
const EV_END = Math.round(SPEC.EVIDENCE_WINDOW_END_SEC * FS); // 3750
const REF_START = Math.round(SPEC.REFERENCE_START_SEC * FS); // 0
const REF_END = Math.round(SPEC.REFERENCE_END_SEC * FS); // 1250

export const CHECK_NAMES: Readonly<Record<TrustCheckNumber, string>> = Object.freeze({
  1: "flat or disconnected",
  2: "clipped or frozen",
  3: "noise-dominated",
  4: "implausible rate",
  5: "implausible beat-to-beat variation",
  6: "pulse shape inconsistent with reference",
});

interface Failure {
  check: TrustCheckNumber;
  detail: string;
}

/** Samples [start, end) of the pre-onset record; missing indices are NaN. */
function segment(samples: Float64Array, start: number, end: number): Float64Array {
  const out = new Float64Array(end - start);
  for (let i = start; i < end; i++) {
    out[i - start] = i < samples.length && i < N ? samples[i]! : NaN;
  }
  return out;
}

/** Robust amplitude: high minus low quantile of the finite samples; null if none. */
function robustAmplitude(x: Float64Array): number | null {
  const finite = Array.from(x).filter(Number.isFinite).sort((a, b) => a - b);
  if (finite.length === 0) return null;
  const p = THRESHOLDS.AMP_PERCENTILE.value;
  const lo = finite[Math.floor(p * (finite.length - 1))]!;
  const hi = finite[Math.ceil((1 - p) * (finite.length - 1))]!;
  const amp = hi - lo;
  return Number.isFinite(amp) && amp > 0 ? amp : null;
}

function flatFloor(role: Role): number {
  if (role === "ECG") return THRESHOLDS.FLAT_PTP_ABS_ECG.value;
  if (role === "ABP") return THRESHOLDS.FLAT_PTP_ABS_ABP.value;
  return THRESHOLDS.FLAT_PTP_ABS_PLETH.value;
}

/** Check 1: any non-finite sample, or peak-to-peak below the floor. */
function check1(x: Float64Array, role: Role, refAmp: number | null): Failure | null {
  if (x.length === 0) return { check: 1, detail: "no samples" };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    if (!Number.isFinite(v)) return { check: 1, detail: "missing or non-finite samples" };
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const ptp = max - min;
  const floor = Math.max(flatFloor(role), refAmp === null ? 0 : THRESHOLDS.FLAT_PTP_REL.value * refAmp);
  if (!Number.isFinite(ptp) || !(ptp >= floor)) {
    return { check: 1, detail: `peak-to-peak ${fmt(ptp)} below floor ${fmt(floor)}` };
  }
  return null;
}

/** Check 2: too many samples at a constant extreme, or a long run of identical samples. */
function check2(x: Float64Array): Failure | null {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < x.length; i++) {
    if (x[i]! < min) min = x[i]!;
    if (x[i]! > max) max = x[i]!;
  }
  let atMin = 0;
  let atMax = 0;
  let run = 1;
  let longest = 1;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === min) atMin++;
    if (x[i] === max) atMax++;
    if (i > 0) {
      run = x[i] === x[i - 1] ? run + 1 : 1;
      if (run > longest) longest = run;
    }
  }
  const clipFrac = Math.max(atMin, atMax) / x.length;
  if (!(clipFrac < THRESHOLDS.CLIP_FRAC.value)) {
    return { check: 2, detail: `${(100 * clipFrac).toFixed(1)}% of samples at a constant extreme` };
  }
  const freezeRun = Math.round(THRESHOLDS.FREEZE_RUN_SEC.value * FS);
  if (longest >= freezeRun) {
    return { check: 2, detail: `${(longest / FS).toFixed(2)} s run of identical samples` };
  }
  return null;
}

/**
 * Check 3: high-frequency energy ratio above NOISE_RATIO and high-frequency RMS at
 * least NOISE_FLOOR_REL x reference amplitude (gate off without a reference).
 */
function check3(x: Float64Array, role: Role, refAmp: number | null): Failure | null {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < x.length; i++) {
    if (x[i]! < min) min = x[i]!;
    if (x[i]! > max) max = x[i]!;
  }
  // Rescale to about [-1, 1] so extreme finite values cannot overflow.
  const half = max / 2 - min / 2;
  const centre = min / 2 + max / 2;
  if (!(half > 0) || !Number.isFinite(half)) return { check: 3, detail: "noise level not computable" };
  const y = new Float64Array(x.length);
  let mean = 0;
  for (let i = 0; i < x.length; i++) {
    y[i] = x[i]! / half - centre / half;
    mean += y[i]!;
  }
  mean /= x.length;
  let total = 0;
  for (let i = 0; i < y.length; i++) {
    y[i] = y[i]! - mean;
    total += y[i]! * y[i]!;
  }
  const cutoff = role === "ECG" ? THRESHOLDS.NOISE_CUTOFF_ECG_HZ.value : THRESHOLDS.NOISE_CUTOFF_PULSE_HZ.value;
  const hf = filtfilt(butter2("high", cutoff), y);
  let hfEnergy = 0;
  for (let i = 0; i < hf.length; i++) hfEnergy += hf[i]! * hf[i]!;
  const ratio = hfEnergy / total;
  const hfRms = Math.sqrt(hfEnergy / hf.length) * half;
  if (!Number.isFinite(ratio) || !Number.isFinite(hfRms)) {
    return { check: 3, detail: "noise level not computable" };
  }
  const floor = refAmp === null ? 0 : THRESHOLDS.NOISE_FLOOR_REL.value * refAmp;
  if (ratio > THRESHOLDS.NOISE_RATIO.value && hfRms >= floor) {
    return { check: 3, detail: `high-frequency energy ${(100 * ratio).toFixed(0)}% of total` };
  }
  return null;
}

/** Check 4: at least 2 beats and mean rate within 30-200 bpm. */
function check4(beats: readonly number[]): Failure | null {
  if (beats.length < 2) return { check: 4, detail: `${beats.length} beat(s); need at least 2` };
  const span = beats[beats.length - 1]! - beats[0]!;
  const hr = (60 * (beats.length - 1)) / span;
  if (!Number.isFinite(hr) || hr < SPEC.MIN_RATE_BPM || hr > SPEC.MAX_RATE_BPM) {
    return { check: 4, detail: `rate ${fmt(hr)} bpm outside ${SPEC.MIN_RATE_BPM}-${SPEC.MAX_RATE_BPM}` };
  }
  return null;
}

/**
 * Check 5: RR coefficient of variation within [RR_MIN_COV, RR_MAX_COV], and RR
 * standard deviation at least RR_MIN_SD_SEC (machine-perfect regularity, absolute form).
 * Timing only for now; amplitude/morphology floors come in task 11.3.
 * With a single interval the CoV is 0, which fails as machine-perfect (too little
 * data to show natural variation: untrusted).
 */
function check5(beats: readonly number[]): Failure | null {
  const rr: number[] = [];
  for (let i = 1; i < beats.length; i++) rr.push(beats[i]! - beats[i - 1]!);
  if (rr.length === 0) return { check: 5, detail: "no beat-to-beat intervals" };
  const mean = rr.reduce((a, b) => a + b, 0) / rr.length;
  const variance = rr.reduce((a, b) => a + (b - mean) ** 2, 0) / rr.length;
  const sd = Math.sqrt(variance);
  const cov = sd / mean;
  if (!Number.isFinite(cov) || cov < THRESHOLDS.RR_MIN_COV.value) {
    return { check: 5, detail: `RR variation ${fmt(cov)} is machine-perfect regularity` };
  }
  // Same meaning, absolute form: at high rates sample-rate quantisation alone gives a
  // perfectly periodic pulse a CoV above RR_MIN_COV, but its RR SD stays below 1 sample.
  if (!(sd >= THRESHOLDS.RR_MIN_SD_SEC.value)) {
    return { check: 5, detail: `RR spread ${fmt(sd * 1000)} ms is machine-perfect regularity` };
  }
  if (cov > THRESHOLDS.RR_MAX_COV.value) {
    return { check: 5, detail: `RR variation ${fmt(cov)} is implausibly large` };
  }
  return null;
}

/** Checks 1-5 on one segment. `beats` are the sorted beats inside the segment. */
function checks1to5(
  x: Float64Array,
  beats: readonly number[],
  role: Role,
  refAmp: number | null,
): Failure | null {
  return check1(x, role, refAmp) ?? check2(x) ?? check3(x, role, refAmp) ?? check4(beats) ?? check5(beats);
}

/** Mean-removed shape around one beat, or null if it leaves [lo, hi) samples. */
function beatShape(samples: Float64Array, beatSec: number, lo: number, hi: number): Float64Array | null {
  const pre = Math.round(THRESHOLDS.SHAPE_PRE_SEC.value * FS);
  const post = Math.round(THRESHOLDS.SHAPE_POST_SEC.value * FS);
  const c = Math.round(beatSec * FS);
  if (c - pre < lo || c + post >= hi) return null;
  const out = new Float64Array(pre + post + 1);
  let mean = 0;
  for (let k = -pre; k <= post; k++) {
    const v = c + k < samples.length ? samples[c + k]! : NaN;
    out[k + pre] = v;
    mean += v;
  }
  mean /= out.length;
  for (let i = 0; i < out.length; i++) out[i] = out[i]! - mean;
  return out;
}

function correlation(a: Float64Array, b: Float64Array): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i]! * b[i]!;
    aa += a[i]! * a[i]!;
    bb += b[i]! * b[i]!;
  }
  return ab / Math.sqrt(aa * bb);
}

/** Check 6: reference passes 1-5 with >= 5 beats, and evidence shapes match its template. */
function check6(
  samples: Float64Array,
  role: Role,
  refBeats: readonly number[],
  evBeats: readonly number[],
): Failure | null {
  const ref = segment(samples, REF_START, REF_END);
  const refFail = checks1to5(ref, refBeats, role, robustAmplitude(ref));
  if (refFail) {
    return { check: 6, detail: `reference segment failed check ${refFail.check} (${CHECK_NAMES[refFail.check]})` };
  }
  if (refBeats.length < SPEC.REFERENCE_MIN_BEATS) {
    return { check: 6, detail: `reference segment has ${refBeats.length} beats; need ${SPEC.REFERENCE_MIN_BEATS}` };
  }
  const n = Math.min(samples.length, N);
  const refShapes = refBeats
    .map((b) => beatShape(samples, b, REF_START, Math.min(REF_END, n)))
    .filter((s): s is Float64Array => s !== null);
  if (refShapes.length === 0) return { check: 6, detail: "no complete reference beat shapes" };
  const template = new Float64Array(refShapes[0]!.length);
  for (const s of refShapes) for (let i = 0; i < s.length; i++) template[i] = template[i]! + s[i]! / refShapes.length;

  const evShapes = evBeats
    .map((b) => beatShape(samples, b, EV_START, Math.min(EV_END, n)))
    .filter((s): s is Float64Array => s !== null);
  if (evShapes.length === 0) return { check: 6, detail: "no complete evidence beat shapes" };
  const meanCorr = evShapes.reduce((acc, s) => acc + correlation(s, template), 0) / evShapes.length;
  if (!Number.isFinite(meanCorr) || meanCorr < THRESHOLDS.SHAPE_CORR.value) {
    return { check: 6, detail: `mean shape correlation ${fmt(meanCorr)} with reference template` };
  }
  return null;
}

function fmt(v: number): string {
  return Number.isFinite(v) ? Number(v.toPrecision(3)).toString() : String(v);
}

/**
 * Run trust checks 1-6 in order on one channel. `beats` are the channel's beat
 * times in seconds from record start (as returned by detectBeats).
 */
export function checkTrust(channel: Channel, beats: readonly number[]): TrustResult {
  const samples = channel.samples;
  const sorted = beats.filter(Number.isFinite).slice().sort((a, b) => a - b);
  const evBeats = evidenceBeats(sorted);
  const refBeats = sorted.filter((t) => t >= SPEC.REFERENCE_START_SEC && t < SPEC.REFERENCE_END_SEC);

  const ev = segment(samples, EV_START, EV_END);
  const refAmp = robustAmplitude(segment(samples, REF_START, REF_END));

  const early = check1(ev, channel.role, refAmp) ?? check2(ev) ?? check3(ev, channel.role, refAmp);
  if (early) return fail(early, false);

  const silent = longestGapSec(sorted) >= SPEC.GAP_LIMIT_SEC;
  const late = check4(evBeats) ?? check5(evBeats) ?? check6(samples, channel.role, refBeats, evBeats);
  if (late) return fail(late, silent);
  return { trusted: true, silent, failedCheck: null, name: null };
}

function fail(f: Failure, silent: boolean): TrustResult {
  return { trusted: false, silent, failedCheck: f.check, name: CHECK_NAMES[f.check], detail: f.detail };
}
