import { afterEach, describe, expect, it } from "vitest";
import { decide, DISPLAY_LABELS, naiveFilter, type ProcessedRecord } from "../engine/index";
import { analyse, bannerText, clearAnalysisCache, toEngineInput } from "./analysis";

const N = 3750;
function makeRecord(id: string, label = true): ProcessedRecord {
  const ecg = new Float64Array(N);
  const abp = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const tSec = i / 125;
    abp[i] = 90 + 20 * Math.max(0, Math.sin(2 * Math.PI * 1.2 * tSec)) ** 3;
  }
  return {
    recordId: id,
    label,
    split: "dev",
    fs: 125,
    channels: [
      { name: "II", role: "ECG", samples: ecg },
      { name: "ABP", role: "ABP", samples: abp },
    ],
  };
}

afterEach(() => clearAnalysisCache());

describe("analysis adapter", () => {
  it("toEngineInput carries only recordId and channels", () => {
    const rec = makeRecord("x1");
    const input = toEngineInput(rec);
    expect(Object.keys(input).sort()).toEqual(["channels", "recordId"]);
    expect(input.channels).toBe(rec.channels);
  });

  it("bannerText is the engine display label", () => {
    expect(bannerText("RETAIN")).toBe(DISPLAY_LABELS.RETAIN);
    expect(bannerText("SUPPRESS")).toBe(DISPLAY_LABELS.SUPPRESS);
  });

  it("analyse returns the engine's decision, naive result and beats per channel", () => {
    const rec = makeRecord("x2");
    const a = analyse(rec);
    if (!a.ok) throw new Error(a.message);
    const d = decide(toEngineInput(rec));
    expect(a.verdict).toBe(d.verdict);
    expect(a.explanation).toEqual(d.explanation);
    expect(a.naive).toEqual(naiveFilter(toEngineInput(rec)));
    expect(Object.keys(a.beats).sort()).toEqual(["ABP", "II"]);
  });

  it("memoizes by recordId and possession key", () => {
    const rec = makeRecord("x3");
    expect(analyse(rec)).toBe(analyse(rec));
    expect(analyse(rec, "other")).not.toBe(analyse(rec));
  });

  it("label does not change the result", () => {
    const a = analyse(makeRecord("x4", true));
    clearAnalysisCache();
    const b = analyse(makeRecord("x4", false));
    expect(b).toEqual(a);
  });

  it("returns an error result with no verdict when the engine throws", () => {
    const bad = { ...makeRecord("x5"), channels: null } as unknown as ProcessedRecord;
    const r = analyse(bad);
    expect(r.ok).toBe(false);
    expect("verdict" in r).toBe(false);
    if (!r.ok) expect(r.message).toContain("Engine error");
  });
});
