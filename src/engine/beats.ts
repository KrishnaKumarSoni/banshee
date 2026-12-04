// Beat_Detector (Req 4). Rough version; refinement on dev records is task 10.
//
// ECG:       Pan-Tompkins style. Bandpass 5-15 Hz, 5-point derivative, square,
//            moving-span integration, adaptive signal/noise threshold, then the
//            R peak is located as the largest |bandpassed| sample near each peak.
//            R peaks whose bandpassed amplitude is below DETECT_ECG_MIN_QRS_MV
//            (physical mV) are dropped as noise, so a connected asystolic lead
//            shows no beats.
// ABP/PLETH: lowpass ~10 Hz, slope-sum function (sum of positive slopes over a
//            short span), the same adaptive threshold, then the pulse peak is the
//            maximum of the lowpassed signal near each slope-sum peak.
//
// Safety and determinism:
// - Only the first SAMPLES_PER_CHANNEL (3750) samples are ever read: those are the
//   samples before Onset. Anything appended after them is ignored (Req 4.3, P3).
// - Non-finite samples (NaN, +/-Infinity) split the signal into finite runs. Each
//   run is analysed on its own, so a missing sample never propagates into beat
//   times. Runs shorter than DETECT_MIN_RUN_SEC are skipped.
// - Each run is rescaled to [-1, 1] before filtering, so extreme finite values
//   cannot overflow. A constant run yields no beats (Req 4.5).
// - Filtering is zero-phase (forward-backward) within the pre-onset samples.
// - No randomness; identical input gives identical output (Req 4.7).
// - A final pass enforces the 0.3 s refractory period on the returned beat times
//   (Req 4.4).

import { SPEC, THRESHOLDS } from "./thresholds";
import type { Channel } from "./types";

const FS = SPEC.FS_HZ;
/** Minimum sample distance between returned beats: ceil(0.3 s * 125 Hz) = 38. */
const REFRACTORY_SAMPLES = Math.ceil(SPEC.REFRACTORY_SEC * FS - 1e-9);

const secToSamples = (sec: number): number => Math.max(1, Math.round(sec * FS));

// ---------------------------------------------------------------------------
// Filters

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ cookbook 2nd-order Butterworth (Q = 1/sqrt(2)), normalised by a0. */
export function butter2(kind: "low" | "high", cutoffHz: number): Biquad {
  const w0 = (2 * Math.PI * cutoffHz) / FS;
  const cosw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = kind === "low" ? (1 - cosw) / 2 : (1 + cosw) / 2;
  const b1 = kind === "low" ? 1 - cosw : -(1 + cosw);
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b0 / a0,
    a1: (-2 * cosw) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** Direct form II transposed, state initialised to the steady state for x[0]. */
function lfilter(f: Biquad, x: Float64Array): Float64Array {
  const y = new Float64Array(x.length);
  if (x.length === 0) return y;
  const dcGain = (f.b0 + f.b1 + f.b2) / (1 + f.a1 + f.a2);
  const c = x[0]!;
  let z1 = (dcGain - f.b0) * c;
  let z2 = (f.b2 - f.a2 * dcGain) * c;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = f.b0 * xi + z1;
    z1 = f.b1 * xi - f.a1 * yi + z2;
    z2 = f.b2 * xi - f.a2 * yi;
    y[i] = yi;
  }
  return y;
}

/** Zero-phase filtering with odd-reflection padding (like scipy's filtfilt). */
export function filtfilt(f: Biquad, x: Float64Array): Float64Array {
  const n = x.length;
  if (n < 2) return Float64Array.from(x);
  const pad = Math.min(n - 1, secToSamples(0.5));
  const ext = new Float64Array(n + 2 * pad);
  const first = x[0]!;
  const last = x[n - 1]!;
  for (let i = 0; i < pad; i++) ext[i] = 2 * first - x[pad - i]!;
  ext.set(x, pad);
  for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * last - x[n - 2 - i]!;
  const fwd = lfilter(f, ext);
  fwd.reverse();
  const back = lfilter(f, fwd);
  back.reverse();
  return back.slice(pad, pad + n);
}

/** Centred moving sum over `width` samples (edges use the available samples). */
function movingSum(x: Float64Array, start: number, end: number): Float64Array {
  // start/end are offsets relative to i: sum over x[i+start .. i+end].
  const n = x.length;
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i]! + x[i]!;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i + start);
    const hi = Math.min(n - 1, i + end);
    out[i] = hi >= lo ? cum[hi + 1]! - cum[lo]! : 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Adaptive threshold (Pan-Tompkins signal/noise level tracking)

/**
 * Returns indices of feature peaks classified as beats. Local maxima are
 * visited in time order; a peak above threshold becomes a beat unless it falls
 * inside the refractory period of the previous beat, in which case the larger
 * of the two is kept.
 *
 * With `ecgMode` (ECG only), Pan-Tompkins search-back recovers missed beats:
 * when the time since the last beat exceeds DETECT_ECG_SEARCHBACK_RR_FACTOR x
 * the mean of the recent RR intervals, the largest peak previously rejected in
 * that gap is accepted if it clears DETECT_ECG_SEARCHBACK_THRESHOLD_FRAC x the
 * current threshold, and is at least one refractory period from both the last
 * beat and the current position. This repeats until the gap is short enough or
 * no candidate remains. It is also applied at the end of the run. Only peaks
 * already visited (samples inside this pre-onset run) are searched, so there is
 * no lookahead, and it is deterministic.
 *
 * Also ECG only (same flag): the initial signal level is the median of the
 * 1 s block maxima of the learning window instead of its maximum, so a single
 * artifact (or a filter edge transient after a NaN gap) cannot set it; and a
 * peak's contribution to the signal level is clamped (DETECT_ECG_LEVEL_CLAMP).
 */
function adaptivePeaks(feature: Float64Array, ecgMode = false): number[] {
  const n = feature.length;
  if (n < 3) return [];
  let maxF = 0;
  for (let i = 0; i < n; i++) if (feature[i]! > maxF) maxF = feature[i]!;
  if (!(maxF > 0) || !Number.isFinite(maxF)) return [];

  const learnN = Math.min(n, secToSamples(THRESHOLDS.DETECT_LEARN_SEC.value));
  let learnMax = 0;
  let learnSum = 0;
  for (let i = 0; i < learnN; i++) {
    learnSum += feature[i]!;
    if (feature[i]! > learnMax) learnMax = feature[i]!;
  }
  if (ecgMode) {
    const block = secToSamples(1);
    const maxima: number[] = [];
    for (let a = 0; a < learnN; a += block) {
      let m = 0;
      for (let i = a; i < Math.min(learnN, a + block); i++) if (feature[i]! > m) m = feature[i]!;
      maxima.push(m);
    }
    maxima.sort((p, q) => p - q);
    if (maxima.length > 0) learnMax = maxima[Math.floor((maxima.length - 1) / 2)]!;
  }
  let signalLevel = 0.5 * learnMax;
  let noiseLevel = learnSum / learnN;
  const frac = THRESHOLDS.DETECT_THRESHOLD_FRAC.value;
  const alpha = THRESHOLDS.DETECT_LEVEL_ALPHA.value;

  const beats: number[] = [];
  // Search-back state: recent RR intervals (samples) and rejected peaks since the last beat.
  const rrFactor = THRESHOLDS.DETECT_ECG_SEARCHBACK_RR_FACTOR.value;
  const sbFrac = THRESHOLDS.DETECT_ECG_SEARCHBACK_THRESHOLD_FRAC.value;
  const rrHistory = Math.max(1, Math.round(THRESHOLDS.DETECT_ECG_SEARCHBACK_RR_HISTORY.value));
  const minRr = Math.max(1, Math.round(THRESHOLDS.DETECT_ECG_SEARCHBACK_MIN_RR.value));
  const sbAlpha = THRESHOLDS.DETECT_ECG_SEARCHBACK_LEVEL_ALPHA.value;
  const levelClamp = THRESHOLDS.DETECT_ECG_LEVEL_CLAMP.value;
  const rr: number[] = [];
  let rejected: number[] = [];

  const pushRr = (interval: number) => {
    rr.push(interval);
    if (rr.length > rrHistory) rr.shift();
  };

  /** Recover missed beats in the gap between the last beat and `now`. */
  const runSearchBack = (now: number) => {
    while (beats.length > 0 && rr.length >= minRr) {
      const last = beats[beats.length - 1]!;
      const rrMean = rr.reduce((a, b) => a + b, 0) / rr.length;
      if (!(now - last > rrFactor * rrMean)) return;
      const threshold2 = sbFrac * (noiseLevel + frac * (signalLevel - noiseLevel));
      let best = -1;
      for (const p of rejected) {
        if (p - last < REFRACTORY_SAMPLES || now - p < REFRACTORY_SAMPLES) continue;
        if (!(feature[p]! > threshold2)) continue;
        if (best < 0 || feature[p]! > feature[best]!) best = p;
      }
      if (best < 0) return;
      beats.push(best);
      pushRr(best - last);
      signalLevel = sbAlpha * feature[best]! + (1 - sbAlpha) * signalLevel;
      rejected = rejected.filter((p) => p > best);
    }
  };

  for (let i = 1; i < n - 1; i++) {
    const v = feature[i]!;
    if (!(v > 0 && v > feature[i - 1]! && v >= feature[i + 1]!)) continue;
    if (ecgMode) runSearchBack(i);
    const threshold = noiseLevel + frac * (signalLevel - noiseLevel);
    if (v > threshold) {
      const prev = beats.length > 0 ? beats[beats.length - 1]! : -Infinity;
      if (i - prev < REFRACTORY_SAMPLES) {
        if (v > feature[prev]!) {
          beats[beats.length - 1] = i;
          if (rr.length > 0 && beats.length > 1) rr[rr.length - 1] = i - beats[beats.length - 2]!;
        }
      } else {
        if (Number.isFinite(prev)) pushRr(i - prev);
        beats.push(i);
        rejected = [];
      }
      // ECG: one huge artifact must not lift the signal level so far that every
      // later QRS falls below threshold. Its contribution is clamped.
      const contrib = ecgMode && signalLevel > 0 ? Math.min(v, levelClamp * signalLevel) : v;
      signalLevel = alpha * contrib + (1 - alpha) * signalLevel;
    } else {
      noiseLevel = alpha * v + (1 - alpha) * noiseLevel;
      if (ecgMode) rejected.push(i);
    }
  }
  if (ecgMode) runSearchBack(n);
  return beats;
}

function argmaxIn(x: Float64Array, lo: number, hi: number, abs: boolean): number {
  const a = Math.max(0, lo);
  const b = Math.min(x.length - 1, hi);
  let best = a;
  let bestV = -Infinity;
  for (let i = a; i <= b; i++) {
    const v = abs ? Math.abs(x[i]!) : x[i]!;
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Per-run detectors. Input is a finite, rescaled run; output is run-relative indices.

/** `scale` converts the rescaled run back to physical units (mV). */
function detectEcgRun(x: Float64Array, scale: number): number[] {
  const hp = butter2("high", THRESHOLDS.DETECT_ECG_BAND_LOW_HZ.value);
  const lp = butter2("low", THRESHOLDS.DETECT_ECG_BAND_HIGH_HZ.value);
  const bp = filtfilt(lp, filtfilt(hp, x));
  const n = bp.length;
  const sq = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const at = (k: number) => bp[Math.min(n - 1, Math.max(0, k))]!;
    const d = (-at(i - 2) - 2 * at(i - 1) + 2 * at(i + 1) + at(i + 2)) / 8;
    sq[i] = d * d;
  }
  const w = secToSamples(THRESHOLDS.DETECT_ECG_MWI_SEC.value);
  const half = Math.floor(w / 2);
  const mwi = movingSum(sq, -half, w - 1 - half);
  const locate = secToSamples(THRESHOLDS.DETECT_ECG_LOCATE_SEC.value);
  // Peaks below the absolute QRS floor are noise, not QRS complexes.
  const minQrs = THRESHOLDS.DETECT_ECG_MIN_QRS_MV.value;
  return adaptivePeaks(mwi, THRESHOLDS.DETECT_ECG_SEARCHBACK_ENABLED.value !== 0)
    .map((p) => argmaxIn(bp, p - locate, p + locate, true))
    .filter((k) => Math.abs(bp[k]!) * scale >= minQrs);
}

function detectPulseRun(x: Float64Array): number[] {
  const lp = filtfilt(butter2("low", THRESHOLDS.DETECT_PULSE_LOWPASS_HZ.value), x);
  const n = lp.length;
  const up = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const d = lp[i]! - lp[i - 1]!;
    up[i] = d > 0 ? d : 0;
  }
  const w = secToSamples(THRESHOLDS.DETECT_PULSE_SSF_SEC.value);
  const ssf = movingSum(up, -(w - 1), 0);
  const back = secToSamples(THRESHOLDS.DETECT_PULSE_PEAK_BACK_SEC.value);
  const fwd = secToSamples(THRESHOLDS.DETECT_PULSE_PEAK_FWD_SEC.value);
  return adaptivePeaks(ssf).map((p) => argmaxIn(lp, p - back, p + fwd, false));
}

// ---------------------------------------------------------------------------
// Public API

/**
 * Detect beats in one channel. Returns beat times in seconds from record start
 * (0 .. 30), strictly increasing, no two closer than 0.3 s. Reads only the
 * first 3750 samples (those before Onset). Flat, all-missing or empty channels
 * give [].
 */
export function detectBeats(channel: Channel): number[] {
  const n = Math.min(channel.samples.length, SPEC.SAMPLES_PER_CHANNEL);
  const samples = channel.samples.subarray(0, n);
  const minRun = secToSamples(THRESHOLDS.DETECT_MIN_RUN_SEC.value);
  const isPulse = channel.role === "ABP" || channel.role === "PLETH";

  const found: number[] = [];
  let i = 0;
  while (i < n) {
    if (!Number.isFinite(samples[i]!)) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && Number.isFinite(samples[j]!)) j++;
    if (j - i >= minRun) {
      for (const k of detectRun(samples.subarray(i, j), isPulse)) found.push(i + k);
    }
    i = j;
  }

  found.sort((a, b) => a - b);
  const beats: number[] = [];
  let last = -Infinity;
  for (const idx of found) {
    if (idx - last >= REFRACTORY_SAMPLES) {
      beats.push(idx / FS);
      last = idx;
    }
  }
  return beats;
}

function detectRun(run: Float64Array, isPulse: boolean): number[] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < run.length; i++) {
    const v = run[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  // Half-range computed without overflow even for extreme finite values.
  const halfRange = max / 2 - min / 2;
  if (!(halfRange > 0) || !Number.isFinite(halfRange)) return [];
  const centre = min / 2 + max / 2;
  const x = new Float64Array(run.length);
  for (let i = 0; i < run.length; i++) x[i] = run[i]! / halfRange - centre / halfRange;

  const idx = isPulse ? detectPulseRun(x) : detectEcgRun(x, halfRange);
  return idx.filter((k) => Number.isInteger(k) && k >= 0 && k < run.length);
}
