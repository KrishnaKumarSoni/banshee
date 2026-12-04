import { describe, expect, it } from "vitest";
import { EVIDENCE_WINDOW, GAP_LIMIT_SEC } from "../../engine/index";
import {
  decimateMinMax,
  displayHr,
  longGaps,
  visibleGaps,
  visibleTicks,
} from "../monitorGeometry";

describe("decimateMinMax", () => {
  it("keeps min and max per column", () => {
    const segs = decimateMinMax([1, 5, -2, 3, 0, 4, 9, 7], 4);
    expect(segs).toEqual([
      [
        { col: 0, min: 1, max: 5 },
        { col: 1, min: -2, max: 3 },
        { col: 2, min: 0, max: 4 },
        { col: 3, min: 7, max: 9 },
      ],
    ]);
  });

  it("breaks the path at NaN runs", () => {
    const segs = decimateMinMax([1, 2, NaN, NaN, 3, 4], 6);
    expect(segs).toHaveLength(2);
    expect(segs[0]!.map((c) => c.col)).toEqual([0, 1]);
    expect(segs[1]!.map((c) => c.col)).toEqual([4, 5]);
  });

  it("does not hide a single NaN inside one column", () => {
    const segs = decimateMinMax([1, NaN, 3, 4], 1);
    expect(segs).toEqual([[{ col: 0, min: 1, max: 1 }], [{ col: 0, min: 3, max: 4 }]]);
  });

  it("handles all-NaN, empty and zero-column input", () => {
    expect(decimateMinMax([NaN, NaN], 2)).toEqual([]);
    expect(decimateMinMax([], 10)).toEqual([]);
    expect(decimateMinMax([1, 2], 0)).toEqual([]);
  });

  it("maps more columns than samples without exceeding bounds", () => {
    const segs = decimateMinMax(new Float64Array([1, 2, 3]), 10);
    const cols = segs.flat().map((c) => c.col);
    expect(cols).toHaveLength(3);
    expect(Math.max(...cols)).toBeLessThan(10);
  });
});

describe("visibleTicks", () => {
  it("returns beats at or before the cursor", () => {
    expect(visibleTicks([1, 2, 3, 4], 3)).toEqual([1, 2, 3]);
    expect(visibleTicks([1, 2], 0.5)).toEqual([]);
  });
});

describe("longGaps", () => {
  it("uses the engine window and gap limit", () => {
    expect(EVIDENCE_WINDOW).toEqual({ startSec: 14, endSec: 30 });
    expect(GAP_LIMIT_SEC).toBe(4);
  });

  it("covers the whole window when there are no beats", () => {
    expect(longGaps([])).toEqual([{ startSec: 14, endSec: 30 }]);
  });

  it("ignores beats outside the window", () => {
    expect(longGaps([2, 5, 10, 13.9])).toEqual([{ startSec: 14, endSec: 30 }]);
  });

  it("includes window-start and onset edges", () => {
    expect(longGaps([18.5, 19.5, 25])).toEqual([
      { startSec: 14, endSec: 18.5 },
      { startSec: 19.5, endSec: 25 },
      { startSec: 25, endSec: 30 },
    ]);
  });

  it("treats exactly 4.0 s as a Long_Gap and 3.9 s as not", () => {
    expect(longGaps([18, 22, 26, 29.9])).toEqual([
      { startSec: 14, endSec: 18 },
      { startSec: 18, endSec: 22 },
      { startSec: 22, endSec: 26 },
    ]);
  });

  it("finds none for a steady rhythm", () => {
    const beats = Array.from({ length: 30 }, (_, i) => i + 0.5);
    expect(longGaps(beats)).toEqual([]);
  });
});

describe("visibleGaps", () => {
  it("clips to the cursor and drops gaps not yet reached", () => {
    const gaps = [
      { startSec: 14, endSec: 18 },
      { startSec: 22, endSec: 30 },
    ];
    expect(visibleGaps(gaps, 16)).toEqual([{ startSec: 14, endSec: 16 }]);
    expect(visibleGaps(gaps, 30)).toEqual(gaps);
  });
});

describe("displayHr", () => {
  it("counts beats in the last 10 s", () => {
    const beats = Array.from({ length: 30 }, (_, i) => i + 0.5); // 60 bpm
    expect(displayHr(beats, 30)).toBe(60);
  });

  it("ignores beats after the cursor", () => {
    const beats = [21, 22, 23, 24, 25, 26, 27, 28, 29];
    expect(displayHr(beats, 25)).toBe(30); // 5 beats in (15, 25]
  });

  it("is 0 during asystole and null before 2 s of sweep", () => {
    expect(displayHr([1, 2, 3], 25)).toBe(0);
    expect(displayHr([0.5, 1], 1.5)).toBeNull();
  });

  it("uses the elapsed time as the window early in the sweep", () => {
    expect(displayHr([0.5, 1.5, 2.5, 3.5], 4)).toBe(60);
  });
});
