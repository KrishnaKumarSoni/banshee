import { describe, expect, it } from "vitest";
import { loadDevRecords, loadManifest, loadRecords } from "./loadRecords";

describe("Node record loader", () => {
  it("loads all 122 records through the codec, 22 true and 100 false", () => {
    const all = loadRecords("all");
    expect(all).toHaveLength(122);
    expect(all.filter((r) => r.label)).toHaveLength(22);
    for (const r of all) {
      expect(r.channels.length).toBeGreaterThan(0);
      for (const ch of r.channels) expect(ch.samples).toHaveLength(3750);
    }
  });

  it("split filter gives 85 dev and 37 test, matching the manifest", () => {
    const dev = loadRecords("dev");
    const test = loadRecords("test");
    expect(dev).toHaveLength(85);
    expect(test).toHaveLength(37);
    expect(dev.every((r) => r.split === "dev")).toBe(true);
    expect(test.every((r) => r.split === "test")).toBe(true);
    expect(dev.filter((r) => r.label)).toHaveLength(15);
    expect(test.filter((r) => r.label)).toHaveLength(7);
    expect(loadDevRecords().map((r) => r.recordId)).toEqual(dev.map((r) => r.recordId));
  });

  it("manifest lists the same ids in the same order as loadRecords('all')", () => {
    const m = loadManifest();
    expect(m.counts).toEqual({ trueDev: 15, falseDev: 70, trueTest: 7, falseTest: 30 });
    expect(m.records.map((e) => e.recordId)).toEqual(loadRecords("all").map((r) => r.recordId));
  });
});
