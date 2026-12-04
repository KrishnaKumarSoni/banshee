import { describe, expect, it } from "vitest";
import { GAP_LIMIT_SEC, gridTargetChannel, type ChannelReport, type Explanation, type Role } from "../../engine/index";
import { faultTarget, selectAlibi } from "../alibiChannel";

const report = (name: string, role: Role, over: Partial<ChannelReport> = {}): ChannelReport => ({
  name,
  role,
  trusted: false,
  silentWitness: false,
  failedCheck: 1,
  failedCheckName: "flat",
  beatsFound: 0,
  heartRateBpm: null,
  longestGapSec: 16,
  ...over,
});

const trusted = (name: string, role: Role, gap = 1.2): ChannelReport =>
  report(name, role, { trusted: true, failedCheck: null, failedCheckName: null, beatsFound: 20, heartRateBpm: 80, longestGapSec: gap });

const expl = (reports: ChannelReport[]): Explanation => ({ channelReports: reports, rule: { id: "x", text: "x" } });

const rec = (...chs: [string, Role][]) => ({
  channels: chs.map(([name, role]) => ({ name, role, samples: new Float64Array(0) })),
});

describe("selectAlibi (Assumption 3)", () => {
  it("picks the first trusted report with a gap below GAP_LIMIT_SEC, in Explanation order", () => {
    const e = expl([report("II", "ECG"), trusted("PLETH", "PLETH"), trusted("ABP", "ABP")]);
    expect(selectAlibi(e)?.name).toBe("PLETH");
  });

  it("skips a trusted report whose longest gap reaches the limit", () => {
    const e = expl([trusted("ABP", "ABP", GAP_LIMIT_SEC), trusted("PLETH", "PLETH")]);
    expect(selectAlibi(e)?.name).toBe("PLETH");
  });

  it("returns null when nothing is trusted", () => {
    expect(selectAlibi(expl([report("II", "ECG"), report("PLETH", "PLETH")]))).toBeNull();
    expect(selectAlibi(expl([]))).toBeNull();
  });
});

describe("faultTarget (Assumption 4)", () => {
  it("is the alibi when one exists", () => {
    const r = rec(["II", "ECG"], ["ABP", "ABP"], ["PLETH", "PLETH"]);
    expect(faultTarget(expl([report("II", "ECG"), report("ABP", "ABP"), trusted("PLETH", "PLETH")]), r)).toBe("PLETH");
  });

  it("falls back to gridTargetChannel without an alibi", () => {
    const r = rec(["II", "ECG"], ["ABP", "ABP"], ["PLETH", "PLETH"]);
    const e = expl([report("II", "ECG"), report("ABP", "ABP"), report("PLETH", "PLETH")]);
    expect(faultTarget(e, r)).toBe(gridTargetChannel(r));
    expect(faultTarget(expl([]), rec())).toBeNull();
  });
});
