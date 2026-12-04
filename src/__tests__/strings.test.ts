import { describe, expect, it } from "vitest";
import { CHECK_KEYS, FALSE_ALARM_TAGS, STRINGS, t } from "../strings";

describe("strings", () => {
  it("substitutes template variables", () => {
    expect(t("metric.missedTemplate", { x: 0, n: 22 })).toBe("0 of 22 true alarms missed");
    expect(t("horde.clean", { attacks: 10000 })).toBe("No counterexample found in 10000 attacks");
  });

  it("returns text unchanged without vars and keeps unknown placeholders visible", () => {
    expect(t("grid.missing")).toBe("No benchmark results yet. Run `npm run bench`.");
    expect(t("metric.missedTemplate", { x: 1 })).toBe("1 of {n} true alarms missed");
  });

  it("has the required fixed copy", () => {
    expect(t("start.enter")).toBe("Enter the ward");
    expect(t("brand.tagline")).toBe("the alarm that checks for an alibi before it screams");
    expect(t("disclaimer.short")).toBe("Research prototype, not a medical device");
    expect([t("mute.on"), t("mute.muted"), t("mute.unavailable")]).toEqual([
      "SOUND ON",
      "MUTED",
      "SOUND UNAVAILABLE",
    ]);
    expect(t("label.expertTrue")).toBe("Expert label: true asystole");
    expect(t("label.expertFalse")).toBe("Expert label: not asystole");
    expect(t(CHECK_KEYS[1])).toBe("flat or disconnected");
    expect(t(CHECK_KEYS[5])).toBe("too regular to be a real heart (ghost pulse)");
  });

  it("uses 'false alarm' only in metric, legend, expert-reveal or problem-statistic entries", () => {
    for (const entry of Object.values(STRINGS)) {
      if (/false alarm/i.test(entry.text)) expect(FALSE_ALARM_TAGS).toContain(entry.tag);
      expect(entry.text).not.toMatch(/\b(safe|proven)\b/i);
    }
  });
});
