import { describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import {
  EVIDENCE_WINDOW,
  FS_HZ,
  GAP_LIMIT_SEC,
  ONSET_SEC,
  SAMPLES_PER_CHANNEL,
  type Channel,
  type ChannelReport,
  type Explanation,
  type Role,
} from "../../engine/index";
import { analyse } from "../../data/analysis";
import {
  ANNOTATION_MAX_WORDS,
  MAX_ANNOTATIONS,
  annotationsFor,
  channelEvidence,
  locateLongestGap,
  longestMissingRun,
  type ChannelEvidence,
} from "../annotationModel";
import { selectAlibi } from "../alibiChannel";
import { wordCount } from "../plainText";

const ch = (name: string, role: Role, samples = new Float64Array(SAMPLES_PER_CHANNEL)): Channel => ({ name, role, samples });
const cr = (name: string, role: Role, over: Partial<ChannelReport> = {}): ChannelReport => ({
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

describe("longestMissingRun (Req 7.3)", () => {
  it("finds the longest NaN run of at least 0.5 s and its start", () => {
    const s = new Float64Array(SAMPLES_PER_CHANNEL);
    s.fill(NaN, 100, 140); // 0.32 s: too short
    s.fill(NaN, 1000, 1250); // 2.0 s
    expect(longestMissingRun(s)).toEqual({ startSec: 1000 / FS_HZ, durationSec: 2 });
  });

  it("ignores runs shorter than 0.5 s and reaches the last sample before Onset", () => {
    const s = new Float64Array(SAMPLES_PER_CHANNEL);
    s.fill(NaN, 0, 62);
    expect(longestMissingRun(s)).toBeNull();
    s.fill(NaN, SAMPLES_PER_CHANNEL - 125);
    expect(longestMissingRun(s)?.startSec).toBeCloseTo(ONSET_SEC - 1);
  });

  it("never looks past Onset", () => {
    const s = new Float64Array(SAMPLES_PER_CHANNEL + 500);
    s.fill(NaN, SAMPLES_PER_CHANNEL);
    expect(longestMissingRun(s)).toBeNull();
  });
});

describe("locateLongestGap (Req 7.4)", () => {
  const { startSec, endSec } = EVIDENCE_WINDOW;
  it("counts window start and Onset as gap edges", () => {
    expect(locateLongestGap([])).toEqual({ startSec, endSec });
    expect(locateLongestGap([startSec + 1, startSec + 2])).toEqual({ startSec: startSec + 2, endSec });
    expect(locateLongestGap([startSec + 6, 29])).toEqual({ startSec: startSec + 6, endSec: 29 });
  });

  it("ignores beats outside the Evidence_Window", () => {
    expect(locateLongestGap([1, 2, 31])).toEqual({ startSec, endSec });
  });
});

describe("annotationsFor (Req 7.2-7.7)", () => {
  const lost = new Float64Array(SAMPLES_PER_CHANNEL);
  lost.fill(NaN, 2500);
  const ecg: ChannelEvidence = { channel: ch("II", "ECG", lost), report: cr("II", "ECG"), beats: [] };
  const silentEcg: ChannelEvidence = {
    channel: ch("V", "ECG"),
    report: cr("V", "ECG", { silentWitness: true, failedCheck: 4, longestGapSec: 7.24 }),
    beats: [15, 22.24, 26],
  };
  const beats = Array.from({ length: 30 }, (_, i) => i * 0.6 + 0.3);
  const pleth: ChannelEvidence = {
    channel: ch("PLETH", "PLETH"),
    report: cr("PLETH", "PLETH", { trusted: true, failedCheck: null, beatsFound: 27, heartRateBpm: 100, longestGapSec: 0.6 }),
    beats,
  };
  const ex = (reports: ChannelReport[]): Explanation => ({ channelReports: reports, rule: { id: "r", text: "r" } });

  it("marks Onset during the replay", () => {
    const a = annotationsFor({ step: "replay" }, [ecg], ex([ecg.report]));
    expect(a.map((x) => [x.kind, x.text, x.startSec])).toEqual([["onset", "Alarm fired here", ONSET_SEC]]);
  });

  it("shows summary, signal-lost marker and Onset for a questioned lead-off channel", () => {
    const a = annotationsFor({ step: "investigation", channel: "II" }, [ecg, pleth], ex([ecg.report, pleth.report]));
    expect(a.map((x) => x.text)).toEqual(["Can't be trusted: signal lost (flat or disconnected)", "Signal lost here", "Alarm fired here"]);
    expect(a[1]!.startSec).toBe(2500 / FS_HZ);
  });

  it("shows the engine's gap for a silent witness", () => {
    const a = annotationsFor({ step: "investigation", channel: "V" }, [silentEcg], ex([silentEcg.report]));
    expect(a[1]).toMatchObject({ kind: "longGap", text: "No heartbeat for 7.2 s", value: 7.24, shape: "span", startSec: 15, endSec: 22.24 });
  });

  it("highlights the alibi with its heartbeat ticks at the verdict", () => {
    const a = annotationsFor({ step: "verdict" }, [ecg, pleth], ex([ecg.report, pleth.report]));
    expect(a[0]).toMatchObject({ kind: "proof", channel: "PLETH", text: "Proof of heartbeat", shape: "ticks" });
    expect(a[0]!.ticks).toEqual(beats.filter((b) => b >= EVIDENCE_WINDOW.startSec && b < EVIDENCE_WINDOW.endSec));
  });

  it("shows the silent witness's gap at the verdict when there is no alibi", () => {
    const a = annotationsFor({ step: "verdict" }, [ecg, silentEcg], ex([ecg.report, silentEcg.report]));
    expect(a.map((x) => x.kind)).toEqual(["onset", "longGap"]);
  });
});

describe("annotations on real records (Req 7.7, 7.8, 7.10)", () => {
  const ids = ["a279l", "a142s", ...loadManifest().records.slice(0, 6).map((r) => r.recordId)];
  it.each([...new Set(ids)])("%s: at most 3, each within 10 words, numbers from the engine", (id) => {
    const rec = loadRecord(id);
    const a = analyse(rec);
    if (!a.ok) throw new Error(a.detail);
    const ev = channelEvidence(rec, a.explanation, a.beats);
    expect(ev.map((e) => e.report.name)).toEqual(a.explanation.channelReports.map((r) => r.name));
    const stages = [
      { step: "replay" as const },
      { step: "verdict" as const },
      ...ev.map((e) => ({ step: "investigation" as const, channel: e.report.name })),
    ];
    for (const stage of stages) {
      const anns = annotationsFor(stage, ev, a.explanation);
      expect(anns.length).toBeLessThanOrEqual(MAX_ANNOTATIONS);
      for (const ann of anns) {
        expect(wordCount(ann.text)).toBeLessThanOrEqual(ANNOTATION_MAX_WORDS);
        expect(ann.text).not.toContain(id);
        if (ann.kind === "longGap") {
          const report = a.explanation.channelReports.find((r) => r.name === ann.channel)!;
          expect(report.longestGapSec).toBeGreaterThanOrEqual(GAP_LIMIT_SEC);
          expect(ann.text).toBe(`No heartbeat for ${report.longestGapSec.toFixed(1)} s`);
          expect(ann.endSec! - ann.startSec!).toBeCloseTo(report.longestGapSec, 6);
        }
        if (ann.kind === "proof") expect(ann.channel).toBe(selectAlibi(a.explanation)?.name);
      }
    }
  });
});
