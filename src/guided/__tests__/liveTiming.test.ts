// Live proof of analysis (guided-experience Req A5.1-A5.3).
// N comes from a stubbed performance.now() around the first engine run; S is the
// real summed channel sample count of two real records of different length.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyGridPossession, decode, GRID_CONDITION, GRID_POSSESSIONS, gridTargetChannel, type ProcessedRecord } from "../../engine/index";
import { CLEAN_KEY } from "../../data/analysis";
import { possessionKey } from "../../data/possessionTypes";
import { t } from "../../strings";
import {
  clearLiveTimings,
  formatCount,
  formatMs,
  liveTiming,
  timedAnalyse,
  timingKey,
} from "../liveTiming";
import { TimingLine } from "../steps/TimingLine";

const dataDir = resolve(__dirname, "../../../public/data");
const realRecord = (id: string): ProcessedRecord =>
  decode(JSON.parse(readFileSync(resolve(dataDir, `${id}.json`), "utf8")));
/** Summed channel sample count, computed independently of liveTiming.ts. */
const totalSamples = (rec: ProcessedRecord): number => {
  let n = 0;
  for (const ch of rec.channels) n += ch.samples.length;
  return n;
};

/** Stub performance.now() with a fixed sequence of readings; counts reads. */
function stubClock(readings: number[]) {
  const queue = readings.slice();
  return vi.spyOn(performance, "now").mockImplementation(() => {
    if (queue.length === 0) throw new Error("unexpected performance.now() call");
    return queue.shift()!;
  });
}

/** Rendered text of the TimingLine, tags stripped and HTML entities decoded. */
const timingText = (ms: number, samples: number): string =>
  renderToStaticMarkup(createElement(TimingLine, { timing: { ms, samples } }))
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

afterEach(() => {
  vi.restoreAllMocks();
  clearLiveTimings();
});

describe("liveTiming", () => {
  it("measures the first run per key and returns that measurement on repeats without re-running", () => {
    const clock = [10, 13.5, 100, 250];
    vi.spyOn(performance, "now").mockImplementation(() => clock.shift()!);
    const run = vi.fn();
    const key = timingKey("rec", "clean");
    expect(timedAnalyse(key, run)).toBe(3.5);
    expect(timedAnalyse(key, run)).toBe(3.5);
    expect(run).toHaveBeenCalledTimes(1);
    // A different key (another fault config) is measured on its own.
    expect(timedAnalyse(timingKey("rec", "noise|II"), run)).toBe(150);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("formats N as a whole number or <1, and S with thousands separators", () => {
    expect(formatMs(0.4)).toBe("<1");
    expect(formatMs(1)).toBe("1");
    expect(formatMs(12.6)).toBe("13");
    expect(formatCount(15000)).toBe("15,000");
  });

  // A5.3: N and S come only from runtime measurement and the record data.
  it("measures N with performance.now() and counts S from two real records of different length", () => {
    const short = realRecord("a279l");
    const long = realRecord("a142s");
    const shortSamples = totalSamples(short);
    const longSamples = totalSamples(long);
    expect(shortSamples).toBe(11250);
    expect(longSamples).toBe(15000);

    // Two readings per first measurement: start, end.
    const clock = stubClock([1000, 1007.25, 2000, 2042]);

    const a = liveTiming(short);
    expect(a).toEqual({ ms: 7.25, samples: shortSamples });
    const b = liveTiming(long);
    expect(b).toEqual({ ms: 42, samples: longSamples });
    expect(clock).toHaveBeenCalledTimes(4);

    // Repeats return the cached first measurement and read the clock no more.
    expect(liveTiming(short)).toEqual({ ms: 7.25, samples: shortSamples });
    expect(liveTiming(long, CLEAN_KEY)).toEqual({ ms: 42, samples: longSamples });
    expect(clock).toHaveBeenCalledTimes(4);

    // The rendered line shows exactly those values.
    expect(timingText(a!.ms, a!.samples)).toBe(
      t("guided.timing.line", { ms: formatMs(7.25), samples: formatCount(11250) }),
    );
    expect(timingText(a!.ms, a!.samples)).toBe("Analysed in your browser in 7 ms \u00b7 11,250 samples");
    expect(timingText(b!.ms, b!.samples)).toBe("Analysed in your browser in 42 ms \u00b7 15,000 samples");
  });

  it("measures a faulted record under its own fault key, separately from the clean run", () => {
    const clean = realRecord("a279l");
    const noise = GRID_POSSESSIONS[1]!;
    const faulted = applyGridPossession(clean, noise);
    const faultKey = possessionKey({
      channel: gridTargetChannel(clean)!,
      family: "noise",
      startSec: GRID_CONDITION.startSec,
      strength: GRID_CONDITION.strength,
      ghost: { ...GRID_CONDITION.ghost },
      seed: GRID_CONDITION.seed,
    });
    const clock = stubClock([0, 5, 10, 13]);

    expect(liveTiming(clean)).toEqual({ ms: 5, samples: totalSamples(clean) });
    expect(liveTiming(faulted, faultKey)).toEqual({ ms: 3, samples: totalSamples(faulted) });
    expect(clock).toHaveBeenCalledTimes(4);
    // Each key keeps its own first measurement.
    expect(liveTiming(clean)?.ms).toBe(5);
    expect(liveTiming(faulted, faultKey)?.ms).toBe(3);
    expect(clock).toHaveBeenCalledTimes(4);
    expect(timingText(3, totalSamples(faulted))).toBe(
      `Analysed in your browser in 3 ms \u00b7 ${formatCount(totalSamples(faulted))} samples`,
    );
  });

  it("shows <1 for a sub-millisecond first measurement", () => {
    stubClock([50, 50.4]);
    const rec = realRecord("a142s");
    const m = liveTiming(rec)!;
    expect(m.ms).toBeCloseTo(0.4, 10);
    expect(timingText(m.ms, m.samples)).toBe("Analysed in your browser in <1 ms \u00b7 15,000 samples");
  });
});
