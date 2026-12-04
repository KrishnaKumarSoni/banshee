import { describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import {
  DISPLAY_LABELS,
  GAP_LIMIT_SEC,
  GRID_CONDITION,
  type ChannelReport,
  type Explanation,
  type Role,
  type Verdict,
} from "../../engine/index";
import { analyse, analysePossessed } from "../../data/analysis";
import {
  FAULT_EXPLANATION_MAX_WORDS,
  REASON_MAX_WORDS,
  expertReveal,
  failedCheckPhrase,
  faultExplanation,
  problemStatistic,
  reasonLine,
  ruleSentence,
  secondaryLabel,
  sensorStatus,
  summaryAnnotation,
  verdictHeadline,
  wordCount,
} from "../plainText";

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
const alibi = (name: string, role: Role, bpm = 100.6): ChannelReport =>
  cr(name, role, { trusted: true, failedCheck: null, failedCheckName: null, beatsFound: 27, heartRateBpm: bpm, longestGapSec: 0.8 });
const silent = (name: string, role: Role): ChannelReport =>
  cr(name, role, { silentWitness: true, failedCheck: 4, failedCheckName: "rate", longestGapSec: 9.84 });
const expl = (rule: string, reports: ChannelReport[]): Explanation => ({ channelReports: reports, rule: { id: rule, text: `engine says ${rule}` } });

const FORBIDDEN = /\b(safe|proven)\b/i;
const FALSE_ALARM = /false[\s-]+alarm/i;

describe("verdict naming (Req 4.2, 4.3)", () => {
  it.each<[Verdict, string]>([
    ["RETAIN", "Alarm stays on"],
    ["SUPPRESS", "Alarm can wait"],
  ])("%s → %s with the engine display label", (v, headline) => {
    expect(verdictHeadline(v)).toBe(headline);
    expect(secondaryLabel(v)).toBe(DISPLAY_LABELS[v]);
  });
});

describe("reasonLine (Req 4.4-4.6, 5.6)", () => {
  it("names the alibi by its Plain_Term for alibi-confirmed", () => {
    const r = reasonLine(expl("alibi-confirmed", [cr("II", "ECG"), cr("V", "ECG"), alibi("PLETH", "PLETH")]));
    expect(r).toEqual({
      text: "Banshee found trustworthy proof the heart is beating: the fingertip pulse.",
      ruleId: "alibi-confirmed",
      technicalDetail: false,
    });
  });

  it("adds the lead name when the alibi's role repeats", () => {
    const r = reasonLine(expl("alibi-confirmed", [alibi("II", "ECG"), cr("V", "ECG")]));
    expect(r.text).toContain("heart's electrical signal, lead II");
  });

  it.each([
    ["no-trustworthy-alibi", "Banshee found no trustworthy proof the heart is beating."],
    ["silent-witness-veto", "A working sensor sees no heartbeat, so the alarm stands."],
    ["no-evidence", "Banshee had no sensor it could trust."],
  ])("%s has its own plain sentence", (id, text) => {
    const r = reasonLine(expl(id, [silent("II", "ECG")]));
    expect(r).toEqual({ text, ruleId: id, technicalDetail: false });
  });

  it("renders an unknown rule id as the engine's text with a technical-detail marker", () => {
    const r = reasonLine(expl("new-rule", []));
    expect(r.technicalDetail).toBe(true);
    expect(r.text).toBe("Technical detail: engine says new-rule");
  });

  it("stays within 20 words for every known rule and wraps it for the Reasoning_Step", () => {
    const reports = [alibi("II", "ECG"), cr("V", "ECG"), cr("ABP", "ABP")];
    for (const id of ["alibi-confirmed", "no-trustworthy-alibi", "silent-witness-veto", "no-evidence"]) {
      expect(wordCount(reasonLine(expl(id, reports)).text), id).toBeLessThanOrEqual(REASON_MAX_WORDS);
    }
    expect(ruleSentence(expl("no-evidence", [])).text).toBe("Deciding rule: Banshee had no sensor it could trust.");
  });
});

describe("sensor status, failed checks and summary annotations (Req 5.5, 7.2)", () => {
  it("classes reports as trusted, silent or can't be trusted", () => {
    expect(sensorStatus(alibi("P", "PLETH")).term.plain).toBe("proof of heartbeat");
    expect(sensorStatus(silent("II", "ECG")).term.plain).toBe("a working sensor that sees no heartbeat");
    expect(sensorStatus(cr("II", "ECG")).term.plain).toBe("can't be trusted");
  });

  it("maps checks 1-6 to plain phrases and anything else to null", () => {
    expect(failedCheckPhrase(1)).toBe("signal lost (flat or disconnected)");
    expect(failedCheckPhrase(5)).toBe("too regular to be a real heart");
    expect(failedCheckPhrase(null)).toBeNull();
    expect(failedCheckPhrase(7)).toBeNull();
  });

  it("fills summaries from the report's own numbers", () => {
    expect(summaryAnnotation(alibi("P", "PLETH", 100.6))).toBe("Steady pulse, 101 beats a minute, up to the alarm");
    expect(summaryAnnotation({ ...alibi("P", "PLETH"), longestGapSec: GAP_LIMIT_SEC + 0.25 })).toBe(
      `Pulse found, but no heartbeat for ${(GAP_LIMIT_SEC + 0.25).toFixed(1)} s`,
    );
    expect(summaryAnnotation(silent("II", "ECG"))).toBe("Working sensor, no heartbeat for 9.8 s");
    expect(summaryAnnotation(cr("II", "ECG", { failedCheck: 3 }))).toBe("Can't be trusted: drowned in noise");
    expect(summaryAnnotation(cr("II", "ECG", { failedCheck: null }))).toBe("Can't be trusted");
  });

  it("keeps every summary within 10 words", () => {
    for (const n of [1, 2, 3, 4, 5, 6, null]) {
      expect(wordCount(summaryAnnotation(cr("II", "ECG", { failedCheck: n })))).toBeLessThanOrEqual(10);
    }
  });
});

describe("faultExplanation (Req 11.2-11.7, 11.9)", () => {
  const ecg = cr("II", "ECG");
  const pleth = alibi("PLETH", "PLETH");
  const clean = { verdict: "SUPPRESS" as const, explanation: expl("alibi-confirmed", [ecg, pleth]) };

  it("says the alarm came back when the only proof is broken", () => {
    const faulted = {
      verdict: "RETAIN" as const,
      explanation: expl("no-trustworthy-alibi", [ecg, cr("PLETH", "PLETH", { failedCheck: 5 })]),
    };
    const f = faultExplanation({ clean, faulted, target: "PLETH" });
    expect(f.changed).toBe(true);
    expect(f.namedCheck).toBe(5);
    expect(f.proofChannel).toBeNull();
    expect(f.text).toBe(
      "The verdict changed: Alarm stays on. Banshee rejected the fingertip pulse: too regular to be a real heart. " +
        "The fault removed Banshee's only trustworthy proof, so the alarm came back on.",
    );
  });

  it("says Banshee was not relying on a sensor it did not use, and names the proof that stands", () => {
    const f = faultExplanation({ clean, faulted: clean, target: "II" });
    expect(f.changed).toBe(false);
    expect(f.proofChannel).toBe("PLETH");
    expect(f.text).toContain("The verdict stayed the same: Alarm can wait.");
    expect(f.text).toContain("Banshee rejected the heart's electrical signal: signal lost (flat or disconnected).");
    expect(f.text).toContain("Banshee was not relying on that sensor.");
    expect(f.text).toContain("The fingertip pulse still gives trustworthy proof of heartbeat.");
  });

  it("does not claim the alarm came back when it was already on", () => {
    const arrest = { verdict: "RETAIN" as const, explanation: expl("silent-witness-veto", [silent("II", "ECG"), alibi("PLETH", "PLETH")]) };
    const faulted = { verdict: "RETAIN" as const, explanation: expl("silent-witness-veto", [silent("II", "ECG"), cr("PLETH", "PLETH", { failedCheck: 3 })]) };
    const f = faultExplanation({ clean: arrest, faulted, target: "PLETH" });
    expect(f.text).not.toMatch(/came back/);
    expect(f.text).toMatch(/^The verdict stayed the same: Alarm stays on\./);
  });

  it("describes a target that became a silent witness", () => {
    const faulted = { verdict: "RETAIN" as const, explanation: expl("silent-witness-veto", [ecg, silent("PLETH", "PLETH")]) };
    const f = faultExplanation({ clean, faulted, target: "PLETH" });
    expect(f.text).toContain("The fingertip pulse now reads as a working sensor that sees no heartbeat.");
    expect(f.namedCheck).toBeNull();
  });

  it("stays within 40 words even with long channel names, keeping the verdict sentence", () => {
    const long = "x ".repeat(30).trim();
    const reports = [cr(long, "ECG"), cr(`${long} y`, "ECG"), alibi(`${long} z`, "ECG")];
    const c = { verdict: "SUPPRESS" as const, explanation: expl("alibi-confirmed", reports) };
    const f = faultExplanation({ clean: c, faulted: c, target: long });
    expect(wordCount(f.text)).toBeLessThanOrEqual(FAULT_EXPLANATION_MAX_WORDS);
    expect(f.text).toMatch(/^The verdict stayed the same: Alarm can wait\./);
  });
});

describe("expertReveal and problemStatistic (Req 1.2, 12.3, 12.4)", () => {
  it("states the experts' finding and whether Banshee agrees", () => {
    const f = expertReveal(false, "SUPPRESS");
    expect(f.finding).toMatch(FALSE_ALARM);
    expect(f.tech).toBe("not asystole");
    expect(f.agrees).toBe(true);
    expect(expertReveal(true, "RETAIN").agrees).toBe(true);
    expect(expertReveal(true, "SUPPRESS").agrees).toBe(false);
    expect(expertReveal(false, "RETAIN").agreement).toBe("Banshee's verdict differs from the experts.");
  });

  it("counts the manifest at runtime", () => {
    const m = loadManifest();
    const s = problemStatistic(m);
    expect(s.total).toBe(m.records.length);
    expect(s.falseCount).toBe(m.records.filter((r) => !r.label).length);
    expect(s.text).toContain(`${s.falseCount} of ${s.total}`);
    expect(wordCount(s.text)).toBeLessThanOrEqual(30);
  });
});

describe("on the real preferred default case", () => {
  it("derives the verdict, reason and PLETH fault explanation from the engine", () => {
    const rec = loadRecord("a279l");
    const a = analyse(rec);
    if (!a.ok) throw new Error(a.detail);
    const reason = reasonLine(a.explanation);
    expect(verdictHeadline(a.verdict)).toBe(a.verdict === "SUPPRESS" ? "Alarm can wait" : "Alarm stays on");
    expect(reason.ruleId).toBe(a.explanation.rule.id);

    const target = a.explanation.channelReports.find((r) => r.role === "PLETH")!.name;
    const p = analysePossessed(rec, {
      channel: target,
      family: "disconnect",
      startSec: GRID_CONDITION.startSec,
      strength: GRID_CONDITION.strength,
      seed: GRID_CONDITION.seed,
      ghost: { ...GRID_CONDITION.ghost },
    });
    if (!p.ok) throw new Error(p.detail);
    const f = faultExplanation({ clean: a, faulted: p, target });
    expect(f.changed).toBe(a.verdict !== p.verdict);
    expect(wordCount(f.text)).toBeLessThanOrEqual(FAULT_EXPLANATION_MAX_WORDS);
    for (const text of [reason.text, f.text, verdictHeadline(p.verdict)]) {
      expect(text).not.toMatch(FORBIDDEN);
      expect(text).not.toMatch(FALSE_ALARM);
      expect(text).not.toMatch(/a279l/);
    }
  });
});
