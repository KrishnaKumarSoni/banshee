// Pure helpers of MonitorCanvas (Req 3.2, 3.7, 3.8, 3.9). No DOM needed.
import { describe, expect, it } from "vitest";
import {
  advanceCursor,
  buildTracePath,
  CURSOR_COMMIT_MS,
  displayRange,
  gapsToHighlight,
  GLITCH,
  glitchBands,
  initialGlitch,
  monitorLayout,
  shouldCommitCursor,
  stepGlitch,
  timeToX,
  type PathSink,
} from "../components/MonitorCanvas";
import { ONSET_SEC } from "../engine/index";
import { longGaps } from "../ui/monitorGeometry";

describe("monitorLayout", () => {
  it("stacks one row per channel between header and axis, numerics on the right", () => {
    const L = monitorLayout(1600, 600, 3);
    expect(L.rows).toHaveLength(3);
    expect(L.rows[0]!.top).toBe(L.headerH);
    const last = L.rows[2]!;
    expect(last.top + last.height).toBeCloseTo(600 - L.axisH);
    expect(L.traceRight).toBeLessThan(L.numLeft);
    for (const r of L.rows) {
      expect(r.traceTop).toBeGreaterThan(r.top);
      expect(r.traceBottom).toBeLessThan(r.top + r.height);
    }
  });
});

describe("timeToX", () => {
  const L = { traceLeft: 10, traceRight: 310 };
  it("maps 0 and Onset to the trace edges and clamps outside", () => {
    expect(timeToX(0, L)).toBe(10);
    expect(timeToX(ONSET_SEC, L)).toBe(310);
    expect(timeToX(ONSET_SEC / 2, L)).toBe(160);
    expect(timeToX(-5, L)).toBe(10);
    expect(timeToX(99, L)).toBe(310);
  });
});

describe("advanceCursor (Req 3.2)", () => {
  it("3× speed covers 30 s in 10 s of frames", () => {
    let c = 0;
    let frames = 0;
    while (c < ONSET_SEC && frames < 10_000) {
      c = advanceCursor(c, 1000 / 60, 3);
      frames++;
    }
    expect(c).toBe(ONSET_SEC);
    expect(frames / 60).toBeGreaterThan(9.5);
    expect(frames / 60).toBeLessThan(10.5);
  });
  it("caps a long frame so a background tab does not jump", () => {
    expect(advanceCursor(0, 5000, 1)).toBeCloseTo(0.1);
  });
});

describe("shouldCommitCursor", () => {
  it("commits at most every 100 ms", () => {
    expect(shouldCommitCursor(0, CURSOR_COMMIT_MS - 1)).toBe(false);
    expect(shouldCommitCursor(0, CURSOR_COMMIT_MS)).toBe(true);
  });
});

describe("displayRange", () => {
  it("centres a flat or empty channel", () => {
    expect(displayRange([2, 2, 2])).toEqual({ lo: 1.5, hi: 2.5 });
    expect(displayRange([NaN, NaN])).toEqual({ lo: -0.5, hi: 0.5 });
  });
  it("ignores NaN and pads the span", () => {
    const r = displayRange([0, NaN, 10]);
    expect(r.lo).toBeLessThan(0);
    expect(r.hi).toBeGreaterThan(10);
  });
});

describe("buildTracePath (Req 3.8)", () => {
  it("starts a new subpath after every NaN run", () => {
    const ops: string[] = [];
    const sink: PathSink = { moveTo: () => ops.push("M"), lineTo: () => ops.push("L") };
    const samples = [1, 2, 3, NaN, NaN, 4, 5, 6, NaN, 7, 8];
    buildTracePath(sink, samples, { traceLeft: 0, traceRight: 11 }, { traceTop: 0, traceBottom: 10 }, { lo: 0, hi: 10 }, 1);
    expect(ops.filter((o) => o === "M")).toHaveLength(3);
  });
});

describe("gapsToHighlight (Req 3.7)", () => {
  it("shows a gap only once the Sweep has lived through 4 s of it", () => {
    // Beats every second until 16 s, then silence to Onset.
    const beats = [14, 15, 16];
    const gaps = longGaps(beats);
    expect(gaps).toEqual([{ startSec: 16, endSec: 30 }]);
    expect(gapsToHighlight(gaps, 19.9)).toEqual([]);
    expect(gapsToHighlight(gaps, 20)).toEqual([{ startSec: 16, endSec: 20 }]);
    expect(gapsToHighlight(gaps, 30)).toEqual([{ startSec: 16, endSec: 30 }]);
  });
});

describe("possession glitch timeline (Req 7.4)", () => {
  it("bursts briefly and infrequently, with 3 bands offset by at most 3 px", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    let s = initialGlitch(0);
    expect(stepGlitch(s, GLITCH.firstDelayMs - 1, rand)).toBeNull();
    let onMs = 0;
    let bursts = 0;
    for (let now = 0; now <= 60_000; now += 16) {
      const next = stepGlitch(s, now, rand);
      if (next) {
        if (next.active && !s.active) bursts++;
        s = next;
      }
      if (s.active) {
        onMs += 16;
        expect(s.bands).toHaveLength(GLITCH.bands);
        for (const b of s.bands) {
          expect(Math.abs(b.dx)).toBeGreaterThan(0);
          expect(Math.abs(b.dx)).toBeLessThanOrEqual(GLITCH.maxOffsetPx);
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.y + b.h).toBeLessThanOrEqual(1);
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.x + b.w).toBeLessThanOrEqual(1);
        }
      }
    }
    // Roughly one burst every 1.5-4 s, glitching well under 20% of the time.
    expect(bursts).toBeGreaterThanOrEqual(12);
    expect(bursts).toBeLessThanOrEqual(45);
    expect(onMs / 60_000).toBeLessThan(0.2);
    expect(glitchBands(() => 0.999).every((b) => b.dx > 0)).toBe(true);
  });
});
