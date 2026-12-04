import { describe, expect, it, vi } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import type { ChannelReport, Explanation, ProcessedRecord, Role, Verdict } from "../../engine/index";
import { analyse, type AnalysisResult } from "../../data/analysis";
import type { Manifest } from "../../data/manifest";
import {
  PREFERRED_DEFAULT_ID,
  arrestCheck,
  defaultCheck,
  verifyArrest,
  verifyDefault,
  type AnalyseRecord,
  type LoadRecord,
} from "../caseVerifier";

// ── Stub world: one engine result per record id ──────────────────────────
interface Stub {
  label: boolean;
  verdict: Verdict | "throw";
  rule?: string;
  ecgLeadOff?: boolean;
  alibiRole?: Role | null;
  loadFails?: boolean;
}

const cr = (name: string, role: Role, over: Partial<ChannelReport>): ChannelReport => ({
  name,
  role,
  trusted: false,
  silentWitness: false,
  failedCheck: 3,
  failedCheckName: "noise",
  beatsFound: 0,
  heartRateBpm: null,
  longestGapSec: 16,
  ...over,
});

function world(stubs: Record<string, Stub>) {
  const manifest: Manifest = {
    generatedWith: "test",
    counts: { trueDev: 0, falseDev: 0, trueTest: 0, falseTest: 0 },
    records: Object.entries(stubs).map(([recordId, s]) => ({ recordId, label: s.label, split: "dev", channels: [] })),
  };
  const loaded: string[] = [];
  const load: LoadRecord = async (id) => {
    loaded.push(id);
    const s = stubs[id];
    if (!s || s.loadFails) throw new Error("boom");
    return { recordId: id, label: s.label, split: "dev", fs: 125, channels: [] } as ProcessedRecord;
  };
  const analyseStub: AnalyseRecord = (rec): AnalysisResult => {
    const s = stubs[rec.recordId];
    if (!s) throw new Error(`no stub for ${rec.recordId}`);
    if (s.verdict === "throw") return { ok: false, recordId: rec.recordId, message: "Engine error", detail: "bad" };
    const reports: ChannelReport[] = [cr("II", "ECG", s.ecgLeadOff ? { failedCheck: 1, failedCheckName: "flat" } : {})];
    if (s.alibiRole) {
      reports.push(cr("P", s.alibiRole, { trusted: true, failedCheck: null, failedCheckName: null, beatsFound: 20, heartRateBpm: 90, longestGapSec: 1 }));
    }
    const explanation: Explanation = { channelReports: reports, rule: { id: s.rule ?? "r", text: "t" } };
    return { ok: true, recordId: rec.recordId, verdict: s.verdict, explanation, naive: {} as never, beats: {} };
  };
  return { manifest, load, analyse: analyseStub, loaded };
}

describe("defaultCheck / arrestCheck", () => {
  it("match the Default_Check and Arrest_Check definitions", () => {
    expect(defaultCheck(false, "SUPPRESS")).toBe(true);
    expect(defaultCheck(false, "RETAIN")).toBe(false);
    expect(defaultCheck(true, "SUPPRESS")).toBe(false);
    expect(arrestCheck(true, "RETAIN")).toBe(true);
    expect(arrestCheck(true, "SUPPRESS")).toBe(false);
    expect(arrestCheck(false, "RETAIN")).toBe(false);
  });

  it("names a279l as the preferred default", () => {
    expect(PREFERRED_DEFAULT_ID).toBe("a279l");
  });
});

describe("verifyDefault (stubbed engine)", () => {
  it("accepts the preferred id when it passes, without warning or loading others", async () => {
    const w = world({ a100: { label: false, verdict: "SUPPRESS" }, [PREFERRED_DEFAULT_ID]: { label: false, verdict: "SUPPRESS" } });
    const warn = vi.fn();
    const r = await verifyDefault(w.manifest, w.load, w.analyse, { warn });
    expect(r.ok && r.record.recordId).toBe(PREFERRED_DEFAULT_ID);
    expect(warn).not.toHaveBeenCalled();
    expect(w.loaded).toEqual([PREFERRED_DEFAULT_ID]);
  });

  it.each([
    ["fails the check", { label: false, verdict: "RETAIN" } as Stub],
    ["fails to load", { label: false, verdict: "SUPPRESS", loadFails: true } as Stub],
    ["makes the engine throw", { label: false, verdict: "throw" } as Stub],
  ])("falls back with one warning when the preferred id %s", async (_why, pref) => {
    const w = world({
      a1: { label: false, verdict: "SUPPRESS" },
      a2: { label: true, verdict: "SUPPRESS" },
      a3: { label: false, verdict: "SUPPRESS", ecgLeadOff: true, alibiRole: "PLETH" },
      a4: { label: false, verdict: "SUPPRESS", ecgLeadOff: true, alibiRole: "ABP" },
      [PREFERRED_DEFAULT_ID]: pref,
    });
    const warn = vi.fn();
    const r = await verifyDefault(w.manifest, w.load, w.analyse, { warn });
    expect(r.ok && r.record.recordId).toBe("a3");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(PREFERRED_DEFAULT_ID);
    // One at a time, manifest order, stops at the first preferred match, never loads label-true records.
    expect(w.loaded).toEqual([PREFERRED_DEFAULT_ID, "a1", "a3"]);
  });

  it("warns when the preferred id is absent and takes the first plain pass if none is preferred", async () => {
    const w = world({
      a1: { label: false, verdict: "RETAIN" },
      a2: { label: false, verdict: "SUPPRESS", ecgLeadOff: true, alibiRole: "ECG" },
      a3: { label: false, verdict: "SUPPRESS" },
    });
    const warn = vi.fn();
    const r = await verifyDefault(w.manifest, w.load, w.analyse, { warn });
    expect(r.ok && r.record.recordId).toBe("a2");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("returns ok:false when nothing passes", async () => {
    const w = world({ a1: { label: false, verdict: "RETAIN" }, a2: { label: true, verdict: "SUPPRESS" } });
    expect(await verifyDefault(w.manifest, w.load, w.analyse, { warn: () => {} })).toEqual({ ok: false });
  });
});

describe("verifyArrest (stubbed engine)", () => {
  it("prefers a silent-witness-veto or no-evidence arrest, else the first arrest", async () => {
    const w = world({
      b0: { label: false, verdict: "RETAIN", rule: "no-evidence" },
      b1: { label: true, verdict: "RETAIN", rule: "no-trustworthy-alibi" },
      b2: { label: true, verdict: "RETAIN", rule: "silent-witness-veto" },
    });
    const r = await verifyArrest(w.manifest, w.load, w.analyse);
    expect(r.ok && r.record.recordId).toBe("b2");
    expect(w.loaded).toEqual(["b1", "b2"]);

    const w2 = world({ b1: { label: true, verdict: "RETAIN", rule: "no-trustworthy-alibi" }, b2: { label: true, verdict: "SUPPRESS" } });
    const r2 = await verifyArrest(w2.manifest, w2.load, w2.analyse);
    expect(r2.ok && r2.record.recordId).toBe("b1");
  });

  it("returns ok:false when no record passes the Arrest_Check", async () => {
    const w = world({ b1: { label: true, verdict: "SUPPRESS" }, b2: { label: false, verdict: "RETAIN" } });
    expect(await verifyArrest(w.manifest, w.load, w.analyse)).toEqual({ ok: false });
  });
});

describe("case verification on the real manifest and engine", () => {
  const manifest = loadManifest();
  const load: LoadRecord = async (id) => loadRecord(id);
  const engine: AnalyseRecord = (rec) => analyse(rec);

  it("selects a Default_Case that passes the Default_Check, deterministically", async () => {
    const warn = vi.fn();
    const a = await verifyDefault(manifest, load, engine, { warn });
    const b = await verifyDefault(manifest, load, engine, { warn: () => {} });
    expect(a.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.record.recordId).toBe(a.record.recordId);
    const entry = manifest.records.find((r) => r.recordId === a.record.recordId)!;
    expect(defaultCheck(entry.label, a.analysis.verdict)).toBe(true);
    if (a.record.recordId === PREFERRED_DEFAULT_ID) expect(warn).not.toHaveBeenCalled();
    else expect(warn).toHaveBeenCalledTimes(1);
  });

  it("selects a Real_Arrest_Case that passes the Arrest_Check", async () => {
    const r = await verifyArrest(manifest, load, engine);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const entry = manifest.records.find((x) => x.recordId === r.record.recordId)!;
    expect(arrestCheck(entry.label, r.analysis.verdict)).toBe(true);
  });
});
