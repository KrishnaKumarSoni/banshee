// Pure Monitor geometry helpers (Req 3.4, 3.6, 3.7, 3.8; design "Monitor rendering").
//
// Display geometry only. Inputs are decoded samples (NaN = missing) and beat
// times in seconds returned by the engine's `detectBeats`. Nothing here detects
// beats, judges trust or decides a verdict. No DOM access, so it runs in Node.

import { EVIDENCE_WINDOW, GAP_LIMIT_SEC } from "../engine/index";

// ---------------------------------------------------------------------------
// Min/max decimation

/** One device-pixel column of a trace: the min and max finite sample in it. */
export interface TraceColumn {
  /** Column index, 0 .. columns-1. */
  col: number;
  min: number;
  max: number;
}

/** A run of columns drawn as one connected path. Each NaN run starts a new segment. */
export type TraceSegment = TraceColumn[];

/**
 * Decimate `samples` to one min/max pair per pixel column.
 *
 * Sample i maps to column floor(i * columns / n). Any NaN (or other
 * non-finite) sample ends the current segment, so missing data is a break in
 * the path (Req 3.8). A column split by a NaN appears in two segments, so even a
 * single missing sample is never hidden by decimation.
 */
export function decimateMinMax(samples: ArrayLike<number>, columns: number): TraceSegment[] {
  const n = samples.length;
  const cols = Math.floor(columns);
  const segments: TraceSegment[] = [];
  if (n === 0 || !(cols > 0)) return segments;

  let current: TraceSegment = [];
  let bucket: TraceColumn | null = null;

  const flushBucket = (): void => {
    if (bucket) current.push(bucket);
    bucket = null;
  };
  const endSegment = (): void => {
    flushBucket();
    if (current.length > 0) segments.push(current);
    current = [];
  };

  for (let i = 0; i < n; i++) {
    const v = samples[i]!;
    if (!Number.isFinite(v)) {
      endSegment();
      continue;
    }
    const col = Math.min(cols - 1, Math.floor((i * cols) / n));
    if (bucket && bucket.col !== col) flushBucket();
    if (!bucket) bucket = { col, min: v, max: v };
    else {
      if (v < bucket.min) bucket.min = v;
      if (v > bucket.max) bucket.max = v;
    }
  }
  endSegment();
  return segments;
}

// ---------------------------------------------------------------------------
// Beat ticks

/** Engine beat times the Sweep has passed (t ≤ cursor), Req 3.6. */
export function visibleTicks(beats: readonly number[], cursor: number): number[] {
  return beats.filter((t) => t <= cursor);
}

// ---------------------------------------------------------------------------
// Long_Gap highlights

export interface GapInterval {
  startSec: number;
  endSec: number;
}

/**
 * Every Long_Gap inside the Evidence_Window [14.0, 30.0), Req 3.7: intervals of
 * GAP_LIMIT_SEC (4.0 s) or more between window start and the first beat,
 * between consecutive beats, and between the last beat and Onset. Beats outside
 * the window are ignored. No beats in the window gives one gap covering it.
 */
export function longGaps(beats: readonly number[]): GapInterval[] {
  const { startSec, endSec } = EVIDENCE_WINDOW;
  const points: number[] = [startSec];
  for (const t of beats) if (t >= startSec && t < endSec) points.push(t);
  points.push(endSec);
  points.sort((a, b) => a - b);

  const gaps: GapInterval[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (b - a >= GAP_LIMIT_SEC) gaps.push({ startSec: a, endSec: b });
  }
  return gaps;
}

/**
 * The part of each gap the Sweep has reached (drawn only for times ≤ cursor).
 * Gaps starting after the cursor are dropped; the rest end at min(end, cursor).
 */
export function visibleGaps(gaps: readonly GapInterval[], cursor: number): GapInterval[] {
  const out: GapInterval[] = [];
  for (const g of gaps) {
    if (g.startSec >= cursor) continue;
    out.push({ startSec: g.startSec, endSec: Math.min(g.endSec, cursor) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Live "HR (display)" numeric

/** Look-back window for the live display heart rate. */
export const DISPLAY_HR_WINDOW_SEC = 10;
/** Below this much elapsed sweep time the numeric shows "—" instead of a jumpy rate. */
export const DISPLAY_HR_MIN_WINDOW_SEC = 2;

/**
 * Live display heart rate in bpm: the count of engine beats in
 * (cursor − 10 s, cursor], scaled to a minute. Early in the sweep the window is
 * the elapsed time. Returns null before DISPLAY_HR_MIN_WINDOW_SEC of sweep.
 * Labelled "HR (display)"; the Witness_Card heart rate comes from the engine.
 */
export function displayHr(beats: readonly number[], cursor: number): number | null {
  const window = Math.min(DISPLAY_HR_WINDOW_SEC, cursor);
  if (!(window >= DISPLAY_HR_MIN_WINDOW_SEC)) return null;
  const from = cursor - window;
  let count = 0;
  for (const t of beats) if (t > from && t <= cursor) count++;
  return Math.round((count * 60) / window);
}
