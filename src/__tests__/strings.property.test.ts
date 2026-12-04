// Feature: haunted-ward, Property 4: For any entry in STRINGS and for any numeric values substituted into its template, the rendered text contains no Forbidden_Claim_Word as a whole word (case-insensitive), contains "false alarm" only when the entry is tagged metric, legend, expert-reveal or problem-statistic (guided-experience Assumption 9), and the missed/clean templates render exactly as "X of N true alarms missed" and "No counterexample found in X attacks". DISPLAY_LABELS values also contain neither "false alarm" nor a Forbidden_Claim_Word.
// **Validates: Requirements 6.1, 6.2, 6.3, 6.5**
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DISPLAY_LABELS } from "../engine/index";
import { FALSE_ALARM_TAGS, STRINGS, t, type StringKey } from "../strings";

const FORBIDDEN = /\b(safe|proven)\b/i;
const FALSE_ALARM = /false[\s-]+alarm/i;
const NUM_RUNS = 200;

const KEYS = Object.keys(STRINGS) as StringKey[];

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));
}

/** Arbitrary numeric value, as any metric, count or time could be. */
const numeric = fc.oneof(
  fc.integer(),
  fc.nat({ max: 1_000_000 }),
  fc.double({ noNaN: false }),
  fc.double({ min: 0, max: 1, noNaN: true }),
);

/** A key plus arbitrary numbers for each of its placeholders. */
const keyWithVars = fc.constantFrom(...KEYS).chain((key) => {
  const names = placeholders(STRINGS[key].text);
  const varsArb = fc.tuple(...names.map(() => numeric)).map((values) =>
    Object.fromEntries(names.map((n, i) => [n, values[i]])),
  );
  return fc.tuple(fc.constant(key), names.length ? varsArb : fc.constant({}));
});

describe("Property 4: honest wording", () => {
  it("rendered strings never use forbidden words and say 'false alarm' only in metric/legend/expert-reveal/problem-statistic copy", () => {
    fc.assert(
      fc.property(keyWithVars, ([key, vars]) => {
        const text = t(key, vars);
        expect(text).not.toMatch(FORBIDDEN);
        if (FALSE_ALARM.test(text)) expect(FALSE_ALARM_TAGS).toContain(STRINGS[key].tag);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("every entry passes the scan without substitution", () => {
    for (const key of KEYS) {
      const { text, tag } = STRINGS[key];
      expect(text, key).not.toMatch(FORBIDDEN);
      if (FALSE_ALARM.test(text)) expect(FALSE_ALARM_TAGS, key).toContain(tag);
    }
  });

  it("missed and clean templates render in the exact honest phrasing", () => {
    fc.assert(
      fc.property(fc.nat(), fc.nat(), fc.nat(), (x, n, attacks) => {
        expect(t("metric.missedTemplate", { x, n })).toBe(`${x} of ${n} true alarms missed`);
        expect(t("horde.clean", { attacks })).toBe(`No counterexample found in ${attacks} attacks`);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("engine DISPLAY_LABELS contain neither 'false alarm' nor a forbidden word", () => {
    const labels = Object.values(DISPLAY_LABELS);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label).not.toMatch(FALSE_ALARM);
      expect(label).not.toMatch(FORBIDDEN);
    }
  });
});
