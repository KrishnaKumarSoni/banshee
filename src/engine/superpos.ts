// Superposition (template-sum) test for trust check 5 (task 11.3 follow-up).
//
// Question: is the segment explained almost exactly by ONE beat template, copied at a
// set of beat times and summed where copies overlap, plus a constant?
//
//   y[i] = c + sum over beats b of T(i - s_b)
//
// T is a free template of TEMPLATE_PRE_SEC + TEMPLATE_POST_SEC around each beat, held
// at 125 Hz and read between samples by cubic (Keys) interpolation. s_b is the beat's
// onset in samples, continuous, so beats are not tied to the sample grid. There is no
// per-beat amplitude or shape freedom.
//
// A Ghost_Pulse is exactly such a sum (one waveform copied at each beat time), so the
// residual is close to 0 however much its beats overlap and however much their timing
// is jittered. Real pulses vary in amplitude and shape from beat to beat and ride on
// baseline wander, which a single template cannot follow.
//
// The detected beats are only the starting point: the beat detector's refractory
// period drops ghost beats closer than 0.3 s, and overlap moves detected peaks. So the
// fit alternates between
//   1. least-squares fit of T and c with the onsets fixed (normal equations, Cholesky,
//      tiny ridge for the near-collinear periodic case), and
//   2. moving each beat by up to TEMPLATE_SHIFT_SEC to its best sub-sample onset (or
//      deleting it), and adding beats where one copy removes at least
//      TEMPLATE_ADD_GAIN of its own energy.
// First with a short template around the main peak (finds the beats the detector
// missed), then with the full template, then a prune of copies cut by a segment edge.
// Onsets are kept at least TEMPLATE_MIN_SEP_SEC apart. Extra freedom only lowers the
// residual, so it can only fail more channels: the conservative direction.
//
// Pure, deterministic, no DOM.

import { SPEC, THRESHOLDS } from "./thresholds";

const FS = SPEC.FS_HZ;
const N = SPEC.SAMPLES_PER_CHANNEL;

/** Cholesky solve of M z = r for a symmetric positive definite M (row-major p x p). */
function choleskySolve(m: Float64Array, r: Float64Array, p: number): Float64Array | null {
  const l = new Float64Array(p * p);
  for (let i = 0; i < p; i++) {
    const ri = i * p;
    for (let j = 0; j <= i; j++) {
      const rj = j * p;
      let s = m[ri + j]!;
      for (let k = 0; k < j; k++) s -= l[ri + k]! * l[rj + k]!;
      if (i === j) {
        if (!(s > 0)) return null;
        l[ri + i] = Math.sqrt(s);
      } else l[ri + j] = s / l[rj + j]!;
    }
  }
  const z = new Float64Array(p);
  for (let i = 0; i < p; i++) {
    let s = r[i]!;
    for (let k = 0; k < i; k++) s -= l[i * p + k]! * z[k]!;
    z[i] = s / l[i * p + i]!;
  }
  for (let i = p - 1; i >= 0; i--) {
    let s = z[i]!;
    for (let k = i + 1; k < p; k++) s -= l[k * p + i]! * z[k]!;
    z[i] = s / l[i * p + i]!;
  }
  return z;
}

/** Number of samples a copy can touch beyond [o, o + len): cubic support. */
const PAD = 2;

/**
 * A copy with continuous onset s, at integer sample o + k for k in [-PAD, len + PAD),
 * reads T at k + f where o = ceil(s) and f = o - s in [0, 1). Keys cubic weights for
 * taps T[k - 1], T[k], T[k + 1], T[k + 2]; T is 0 outside [0, len).
 */
interface Placement {
  o: number;
  w0: number;
  w1: number;
  w2: number;
  w3: number;
}

function placement(s: number): Placement {
  const o = Math.ceil(s);
  const f = o - s;
  const f2 = f * f;
  const f3 = f2 * f;
  return {
    o,
    w0: -0.5 * f3 + f2 - 0.5 * f,
    w1: 1.5 * f3 - 2.5 * f2 + 1,
    w2: -1.5 * f3 + 2 * f2 + 0.5 * f,
    w3: 0.5 * f3 - 0.5 * f2,
  };
}

/** The copy's values at samples o - PAD .. o + len + PAD - 1 (length len + 2 PAD). */
function copyValues(t: Float64Array, p: Placement): Float64Array {
  const len = t.length;
  const out = new Float64Array(len + 2 * PAD);
  const at = (j: number) => (j >= 0 && j < len ? t[j]! : 0);
  for (let k = -PAD; k < len + PAD; k++) {
    out[k + PAD] = p.w0 * at(k - 1) + p.w1 * at(k) + p.w2 * at(k + 1) + p.w3 * at(k + 2);
  }
  return out;
}

/** r += sign * copy, clipped to the segment. */
function addCopy(r: Float64Array, p: Placement, cv: Float64Array, sign: number): void {
  const n = r.length;
  const base = p.o - PAD;
  for (let q = Math.max(0, -base); q < cv.length && base + q < n; q++) r[base + q] = r[base + q]! + sign * cv[q]!;
}

/** Energy reduction from subtracting the copy at onset s from residual r (positive helps). */
function gainAt(r: Float64Array, t: Float64Array, s: number): number {
  const p = placement(s);
  const cv = copyValues(t, p);
  const n = r.length;
  const base = p.o - PAD;
  let a = 0;
  let cc = 0;
  for (let q = Math.max(0, -base); q < cv.length && base + q < n; q++) {
    a += r[base + q]! * cv[q]!;
    cc += cv[q]! * cv[q]!;
  }
  return 2 * a - cc;
}

/**
 * Best onset within [s0 - shift, s0 + shift] for a copy against residual r: integer
 * steps, then eighth-sample steps around the best, then a parabolic refinement.
 * `ok` rejects onsets too close to other beats.
 */
function bestOnset(
  r: Float64Array,
  t: Float64Array,
  s0: number,
  shift: number,
  ok: (s: number) => boolean,
  valid: (s: number) => boolean,
): { s: number; gain: number } | null {
  let best: { s: number; gain: number } | null = null;
  for (let m = -shift; m <= shift; m++) {
    const s = s0 + m;
    if (!valid(s) || !ok(s)) continue;
    const g = gainAt(r, t, s);
    if (best === null || g > best.gain) best = { s, gain: g };
  }
  if (best === null) return null;
  const centre = best.s;
  const step = 0.125;
  const gs: number[] = [];
  for (let q = -4; q <= 4; q++) {
    const s = centre + q * step;
    const g = valid(s) && ok(s) ? gainAt(r, t, s) : -Infinity;
    gs.push(g);
    if (g > best.gain) best = { s, gain: g };
  }
  const qi = Math.round((best.s - centre) / step) + 4;
  if (qi > 0 && qi < 8) {
    const [a, b, c] = [gs[qi - 1]!, gs[qi]!, gs[qi + 1]!];
    const den = a - 2 * b + c;
    if (Number.isFinite(den) && den < 0) {
      const off = (0.5 * (a - c)) / den;
      if (Math.abs(off) < 1) {
        const s = best.s + off * step;
        if (valid(s) && ok(s)) {
          const g = gainAt(r, t, s);
          if (g > best.gain) best = { s, gain: g };
        }
      }
    }
  }
  return best;
}

/** Least-squares fit of T (length len) and c given the onsets. Returns [T, c] or null. */
function fitTemplate(y: Float64Array, onsets: readonly number[], len: number): [Float64Array, number] | null {
  const n = y.length;
  const p = len + 1;
  const m = new Float64Array(p * p);
  const r = new Float64Array(p);
  const pl = onsets.map(placement).sort((a, b) => a.o - b.o);
  const maxNz = 4 * pl.length + 1;
  const ix = new Int32Array(maxNz);
  const cf = new Float64Array(maxNz);
  let first = 0;
  let last = 0; // pl[first..last) may cover sample i
  for (let i = 0; i < n; i++) {
    while (last < pl.length && pl[last]!.o - PAD <= i) last++;
    while (first < last && pl[first]!.o + len + PAD <= i) first++;
    let nz = 0;
    for (let q = first; q < last; q++) {
      const b = pl[q]!;
      const k = i - b.o;
      if (k < -PAD || k >= len + PAD) continue;
      const w = [b.w0, b.w1, b.w2, b.w3];
      for (let tap = 0; tap < 4; tap++) {
        const j = k - 1 + tap;
        if (j < 0 || j >= len || w[tap] === 0) continue;
        ix[nz] = j;
        cf[nz++] = w[tap]!;
      }
    }
    ix[nz] = len;
    cf[nz++] = 1;
    const yi = y[i]!;
    for (let a = 0; a < nz; a++) {
      const ia = ix[a]!;
      const ca = cf[a]!;
      r[ia] = r[ia]! + ca * yi;
      const row = ia * p;
      for (let q = 0; q < nz; q++) m[row + ix[q]!] = m[row + ix[q]!]! + ca * cf[q]!;
    }
  }
  let trace = 0;
  for (let a = 0; a < p; a++) trace += m[a * p + a]!;
  const ridge = 1e-9 * (trace / p) + 1e-12;
  for (let a = 0; a < len; a++) m[a * p + a] = m[a * p + a]! + ridge;
  // Unused template entries (no sample) have a zero row: the ridge keeps them at 0.
  const z = choleskySolve(m, r, p);
  if (z === null) return null;
  for (let a = 0; a < p; a++) if (!Number.isFinite(z[a]!)) return null;
  return [z.subarray(0, len), z[len]!];
}

/** Residual y - c - sum of copies. */
function residual(y: Float64Array, onsets: readonly number[], t: Float64Array, c: number): Float64Array {
  const r = new Float64Array(y.length);
  for (let i = 0; i < y.length; i++) r[i] = y[i]! - c;
  for (const s of onsets) {
    const p = placement(s);
    addCopy(r, p, copyValues(t, p), -1);
  }
  return r;
}

/** Residual energy after a full template fit with the onsets fixed; null if the fit fails. */
function fitSsr(y: Float64Array, onsets: readonly number[], len: number): number | null {
  const fit = fitTemplate(y, onsets, len);
  if (fit === null) return null;
  const r = residual(y, onsets, fit[0], fit[1]);
  let ssr = 0;
  for (let i = 0; i < r.length; i++) ssr += r[i]! * r[i]!;
  return ssr;
}

/** Does any onset in `onsets` (other than index skip) lie within sep of s? */
function tooClose(onsets: readonly number[], s: number, sep: number, skip = -1): boolean {
  for (let k = 0; k < onsets.length; k++) if (k !== skip && Math.abs(onsets[k]! - s) < sep) return true;
  return false;
}

interface FitParams {
  shift: number;
  sep: number;
  addGain: number;
}

/**
 * One round: fit T and c with the onsets fixed, move (or delete) each beat to where it
 * fits best, then add beats where one copy removes at least addGain of its own energy.
 * Returns the new onsets (sorted), or null if the fit fails.
 */
function refine(y: Float64Array, start: readonly number[], len: number, fp: FitParams): number[] | null {
  const n = y.length;
  const fit = fitTemplate(y, start, len);
  if (fit === null) return null;
  const [t, c] = fit;
  const r = residual(y, start, t, c);
  const inside = (s: number) => Math.ceil(s) - PAD + len + 2 * PAD > 0 && Math.ceil(s) - PAD < n;
  const cut = (s: number) => s < 0 || s + len > n;

  const onsets = start.slice();
  for (let k = 0; k < onsets.length; k++) {
    const s0 = onsets[k]!;
    const p0 = placement(s0);
    const cv0 = copyValues(t, p0);
    addCopy(r, p0, cv0, 1); // residual without this beat
    const best = bestOnset(r, t, s0, fp.shift, (s) => !tooClose(onsets, s, fp.sep, k), inside);
    let s1: number | null = null;
    if (best !== null && best.gain > 0) s1 = best.s;
    // A copy cut by an edge (or outside it, for the short template) is only partly
    // seen: never deleted here. The final prune decides, with a full refit.
    else if (cut(s0)) s1 = s0;
    if (s1 === null) {
      onsets.splice(k, 1);
      k--;
      continue;
    }
    onsets[k] = s1;
    const p1 = placement(s1);
    addCopy(r, p1, copyValues(t, p1), -1);
  }

  // Add beats. Integer-onset gains: the copy is T itself, so <r, T> and T's energy.
  const pre = new Float64Array(len + 1);
  for (let j = 0; j < len; j++) pre[j + 1] = pre[j]! + t[j]! * t[j]!;
  const lo = 1 - len;
  const gains = new Float64Array(n - lo);
  const refresh = (from: number, to: number) => {
    for (let o = Math.max(lo, from); o <= Math.min(n - 1, to); o++) {
      if (tooClose(onsets, o, fp.sep)) {
        gains[o - lo] = -Infinity;
        continue;
      }
      const j0 = Math.max(0, -o);
      const j1 = Math.min(len, n - o);
      let a = 0;
      for (let j = j0; j < j1; j++) a += r[o + j]! * t[j]!;
      const tt = pre[j1]! - pre[j0]!;
      const g = 2 * a - tt;
      gains[o - lo] = tt > 0 ? g / tt : -Infinity;
    }
  };
  refresh(lo, n - 1);
  for (;;) {
    let bestO = 0;
    let bestG = -Infinity;
    for (let o = lo; o <= n - 1; o++) {
      if (gains[o - lo]! > bestG) {
        bestG = gains[o - lo]!;
        bestO = o;
      }
    }
    if (!(bestG >= fp.addGain)) break;
    const b = bestOnset(r, t, bestO, 0, (s) => !tooClose(onsets, s, fp.sep), inside);
    const s = b !== null && b.gain > 0 ? b.s : bestO;
    onsets.push(s);
    const p = placement(s);
    addCopy(r, p, copyValues(t, p), -1);
    refresh(bestO - len - fp.sep - PAD, bestO + len + fp.sep + PAD);
  }
  onsets.sort((a, b) => a - b);
  return onsets.length > 0 ? onsets : null;
}

/**
 * Superposition residual of segment [lo, hi): residual energy / segment energy (about
 * its mean) after the best fit of the model above. `beatTimes` are beat times in
 * seconds (every beat of the channel; those whose template touches the segment are
 * used). Null if the segment is empty, has a non-finite sample or no energy, has no
 * beat, or the fit fails. A null result must fail the check (untrusted).
 */
export function templateResidualRatio(
  samples: Float64Array,
  beatTimes: readonly number[],
  lo: number,
  hi: number,
): number | null {
  return templateFit(samples, beatTimes, lo, hi)?.ratio ?? null;
}

/** The fit behind templateResidualRatio: residual ratio and the fitted beat times (s). */
export function templateFit(
  samples: Float64Array,
  beatTimes: readonly number[],
  lo: number,
  hi: number,
): { ratio: number; beats: number[] } | null {
  const end = Math.min(hi, samples.length, N);
  const n = end - lo;
  if (!(n > 0)) return null;
  const pre = Math.round(THRESHOLDS.TEMPLATE_PRE_SEC.value * FS);
  const len = pre + Math.round(THRESHOLDS.TEMPLATE_POST_SEC.value * FS) + 1;
  const fp: FitParams = {
    shift: Math.round(THRESHOLDS.TEMPLATE_SHIFT_SEC.value * FS),
    sep: THRESHOLDS.TEMPLATE_MIN_SEP_SEC.value * FS,
    addGain: THRESHOLDS.TEMPLATE_ADD_GAIN.value,
  };
  const rounds = Math.round(THRESHOLDS.TEMPLATE_ROUNDS.value);
  const coarsePre = Math.round(THRESHOLDS.TEMPLATE_COARSE_PRE_SEC.value * FS);
  const coarseLen = coarsePre + Math.round(THRESHOLDS.TEMPLATE_COARSE_POST_SEC.value * FS) + 1;
  const coarseRounds = Math.round(THRESHOLDS.TEMPLATE_COARSE_ROUNDS.value);

  let mean = 0;
  for (let i = lo; i < end; i++) {
    const v = samples[i]!;
    if (!Number.isFinite(v)) return null;
    mean += v;
  }
  mean /= n;
  let total = 0;
  for (let i = lo; i < end; i++) total += (samples[i]! - mean) ** 2;
  if (!(total > 0) || !Number.isFinite(total)) return null;
  const scale = Math.sqrt(total / n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = (samples[lo + i]! - mean) / scale;

  // Anchors: beat sample positions relative to lo. A template of `len` samples sits at
  // onset anchor - pre (anchor - coarsePre for the short template).
  let anchors: number[] = [];
  for (const bt of beatTimes) {
    if (!Number.isFinite(bt)) continue;
    const a = Math.round(bt * FS) - lo;
    if (a - pre + len > 0 && a - pre < n && !tooClose(anchors, a, 1)) anchors.push(a);
  }
  if (anchors.length === 0) return null;
  anchors.sort((a, b) => a - b);

  for (let round = 0; round < coarseRounds + rounds; round++) {
    const [rp, rl] = round < coarseRounds ? [coarsePre, coarseLen] : [pre, len];
    const next = refine(y, anchors.map((a) => a - rp), rl, fp);
    if (next === null) return null;
    const moved = next.map((s) => s + rp);
    // Converged: same beats, onsets settled. Skip to the next phase.
    const same = moved.length === anchors.length && moved.every((a, k) => Math.abs(a - anchors[k]!) < 0.02);
    anchors = moved;
    if (same) round = round < coarseRounds ? coarseRounds - 1 : coarseRounds + rounds;
    // Early exit after the first full-template round: a residual this far above the
    // floor is a real pulse that further rounds would not bring under it.
    if (round === coarseRounds) {
      const r0 = scoreRatio(y, anchors.map((a) => a - pre), len, skipOf(n));
      if (r0 !== null && r0 > THRESHOLDS.TEMPLATE_EARLY_EXIT_RESIDUAL.value) {
        return { ratio: r0, beats: anchors.map((a) => (lo + a) / FS) };
      }
    }
  }

  let onsets = anchors.map((a) => a - pre);
  let ssr = fitSsr(y, onsets, len);
  if (ssr === null) return null;
  // Prune: a copy cut by a segment edge is pinned down by few samples, and the
  // alternating fit can stall with a spurious one there (the shared template bends to fit
  // it). Try removing each, with a full refit; keep the removal if it fits better.
  for (let k = onsets.length - 1; k >= 0; k--) {
    const s = onsets[k]!;
    if (s >= 0 && s + len <= n) continue;
    const without = onsets.filter((_, j) => j !== k);
    if (without.length === 0) continue;
    const s2 = fitSsr(y, without, len);
    if (s2 !== null && s2 < ssr) {
      onsets = without;
      ssr = s2;
    }
  }
  const ratio = scoreRatio(y, onsets, len, skipOf(n));
  if (ratio === null) return null;
  return { ratio, beats: onsets.map((s) => (lo + s + pre) / FS) };
}

/**
 * Scoring starts this many samples after the segment start: earlier samples hold tails
 * of beats whose peaks lie before the segment, which the fit sees only in part.
 */
function skipOf(n: number): number {
  return Math.min(n - 1, Math.round(THRESHOLDS.TEMPLATE_SCORE_SKIP_SEC.value * FS));
}

/** Residual ratio (scored from `skip`) after a full template fit at these onsets. */
function scoreRatio(y: Float64Array, onsets: readonly number[], len: number, skip: number): number | null {
  const n = y.length;
  const fin = fitTemplate(y, onsets, len);
  if (fin === null) return null;
  const rf = residual(y, onsets, fin[0], fin[1]);
  let num = 0;
  let den = 0;
  let mu = 0;
  for (let i = skip; i < n; i++) mu += y[i]!;
  mu /= n - skip;
  for (let i = skip; i < n; i++) {
    num += rf[i]! * rf[i]!;
    den += (y[i]! - mu) ** 2;
  }
  const ratio = num / den;
  return Number.isFinite(ratio) ? ratio : null;
}
