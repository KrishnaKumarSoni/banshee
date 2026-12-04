import { describe, expect, it } from "vitest";
import { FS_HZ, SAMPLES_PER_CHANNEL } from "../../engine/index";
import { STORY_TIMELINE, phaseStart } from "../storyTimeline";

describe("Story_Timeline (Req 3.2, 3.3, 3.5)", () => {
  it("replays the 30 s record in 5.0 s at 6x", () => {
    expect(STORY_TIMELINE.replaySec).toBe(5.0);
    expect(SAMPLES_PER_CHANNEL / FS_HZ / STORY_TIMELINE.replaySpeed).toBeCloseTo(STORY_TIMELINE.replaySec, 9);
  });

  it("lays phases end to end for 4 channels, verdict at 11.2 s", () => {
    const p = phaseStart(STORY_TIMELINE, 4);
    expect(p.replay).toBe(0);
    expect(p.alarm).toBe(5.0);
    expect(p.investigation).toBe(6.0);
    expect(p.sensors.map((s) => +s.toFixed(3))).toEqual([7.3, 8.6, 9.9, 11.2]);
    expect(p.verdict).toBeCloseTo(11.2, 9);
  });

  it("keeps sensor results 0.3-2.0 s apart and the verdict capped above 4 channels", () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const p = phaseStart(STORY_TIMELINE, n);
      const times = [p.investigation, ...p.sensors];
      for (let i = 1; i < times.length; i++) {
        const gap = times[i]! - times[i - 1]!;
        expect(gap).toBeGreaterThanOrEqual(0.3);
        expect(gap).toBeLessThanOrEqual(2.0);
      }
      expect(p.verdict).toBeLessThanOrEqual(phaseStart(STORY_TIMELINE, 4).verdict + 1e-9);
    }
  });

  it("treats zero or invalid channel counts as an empty investigation", () => {
    for (const n of [0, -3, Number.NaN]) {
      const p = phaseStart(STORY_TIMELINE, n);
      expect(p.sensors).toEqual([]);
      expect(p.verdict).toBe(p.investigation);
    }
  });
});
