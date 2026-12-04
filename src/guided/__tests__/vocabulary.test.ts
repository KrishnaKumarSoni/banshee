import { describe, expect, it } from "vitest";
import { GAP_LIMIT_SEC } from "../../engine/index";
import { GUIDED_CHECK_KEYS, STRINGS, t, type StringKey } from "../../strings";
import { TERM_IDS, VOCABULARY, roleTerm, sensorName, verdictTerm } from "../vocabulary";

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

describe("vocabulary (Req 5.1, 5.3)", () => {
  it("holds exactly the Req 5.1 Plain_Term / Technical_Term pairs", () => {
    const pairs = TERM_IDS.map((id) => [VOCABULARY[id].plain, VOCABULARY[id].tech]);
    expect(pairs).toEqual([
      ["heart stopped", "asystole"],
      ["heart's electrical signal", "ECG"],
      ["fingertip pulse", "PPG (PLETH)"],
      ["blood pressure line", "arterial BP (ABP)"],
      ["proof of heartbeat", "alibi witness"],
      ["a working sensor that sees no heartbeat", "silent witness"],
      ["can't be trusted", "no evidence"],
      ["Alarm stays on", "RETAIN"],
      ["Alarm can wait", "SUPPRESS"],
    ]);
  });

  it("gives every term a filled definition of at most 25 words", () => {
    for (const id of TERM_IDS) {
      const { def } = VOCABULARY[id];
      expect(def, id).not.toMatch(/\{\w+\}/);
      expect(words(def), id).toBeGreaterThan(0);
      expect(words(def), id).toBeLessThanOrEqual(25);
    }
    expect(VOCABULARY.silent.def).toContain(GAP_LIMIT_SEC.toFixed(1));
  });

  it("maps roles and verdicts to their terms", () => {
    expect(roleTerm("PLETH").plain).toBe("fingertip pulse");
    expect(verdictTerm("RETAIN").plain).toBe("Alarm stays on");
    expect(verdictTerm("SUPPRESS").plain).toBe("Alarm can wait");
  });
});

describe("sensorName (Req 5.4)", () => {
  const channels = [
    { name: "II", role: "ECG" as const },
    { name: "V", role: "ECG" as const },
    { name: "PLETH", role: "PLETH" as const },
  ];

  it("adds the lead name when an ECG role repeats", () => {
    expect(sensorName(channels[0]!, channels)).toEqual({ plain: "heart's electrical signal, lead II", tech: "ECG" });
  });

  it("uses the bare Plain_Term when the role appears once", () => {
    expect(sensorName(channels[2]!, channels)).toEqual({ plain: "fingertip pulse", tech: "PPG (PLETH)" });
    expect(sensorName(channels[0]!, [channels[0]!])).toEqual({ plain: "heart's electrical signal", tech: "ECG" });
  });

  it("adds the channel name for a repeated non-ECG role", () => {
    const two = [
      { name: "ABP", role: "ABP" as const },
      { name: "ART2", role: "ABP" as const },
    ];
    expect(sensorName(two[1]!, two).plain).toBe("blood pressure line, ART2");
  });
});

describe("guided strings (Req 5.5, 9.7, 13.2)", () => {
  const guidedKeys = (Object.keys(STRINGS) as StringKey[]).filter((k) => k.startsWith("guided.") || k.startsWith("term."));

  it("contain no record id", () => {
    for (const key of guidedKeys) expect(STRINGS[key].text, key).not.toMatch(/\b[a-z]\d{3}[ls]\b/i);
  });

  it("say 'false alarm' only in expert-reveal or problem-statistic copy", () => {
    for (const key of guidedKeys) {
      const { text, tag } = STRINGS[key];
      if (/false[\s-]+alarm/i.test(text)) expect(["expert-reveal", "problem-statistic"], key).toContain(tag);
    }
    expect(STRINGS["guided.problem.sentence"].tag).toBe("problem-statistic");
    expect(STRINGS["guided.expert.false"].tag).toBe("expert-reveal");
  });

  it("keep the problem sentence within 30 words and the fixed copy exact", () => {
    expect(words(t("guided.problem.sentence", { falseCount: 100, total: 122 }))).toBeLessThanOrEqual(30);
    expect(t("guided.play")).toBe("Check this alarm");
    expect(t("guided.alarm.announce")).toBe("Alarm: heart stopped");
    expect(t("guided.safety")).toBe(
      "Banshee only lets an alarm wait when it has trustworthy proof the heart is beating. Break or fake that proof and the alarm comes straight back.",
    );
    expect(t(GUIDED_CHECK_KEYS[1])).toBe("signal lost (flat or disconnected)");
    expect(t(GUIDED_CHECK_KEYS[5])).toBe("too regular to be a real heart");
  });

  it("keep Reason_Line templates within 20 words and annotations within 10", () => {
    for (const key of guidedKeys.filter((k) => k.startsWith("guided.reason."))) {
      expect(words(t(key, { alibi: "heart's electrical signal, lead II", text: "x" })), key).toBeLessThanOrEqual(20);
    }
    for (const key of guidedKeys.filter((k) => k.startsWith("guided.annotation."))) {
      expect(words(t(key, { bpm: 101, sec: "4.0", check: t(GUIDED_CHECK_KEYS[6]) })), key).toBeLessThanOrEqual(10);
    }
  });
});
