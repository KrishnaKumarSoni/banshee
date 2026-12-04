// Smoke test for the public engine API: everything is reachable from index.ts
// and decide() runs on a real decoded record from public/data/.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ATTACK_FAMILIES,
  decide,
  decideJson,
  decode,
  detectBeats,
  DISPLAY_LABELS,
  EVIDENCE_WINDOW,
  fs,
  GRID_POSSESSIONS,
  naiveFilter,
  Onset,
  pulseShapedNoise,
  REFERENCE_SEGMENT,
  SAMPLES_PER_CHANNEL,
  type AttackFamilyName,
  type EngineInput,
  type ProcessedRecord,
} from "./index";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../public/data");

function firstRecordJson(): unknown {
  const manifest = JSON.parse(readFileSync(join(DATA_DIR, "manifest.json"), "utf8"));
  const id: string = manifest.records[0].recordId;
  return JSON.parse(readFileSync(join(DATA_DIR, `${id}.json`), "utf8"));
}

describe("engine public API (index.ts)", () => {
  it("exposes the constants from SPEC", () => {
    expect(Onset).toBe(30);
    expect(fs).toBe(125);
    expect(SAMPLES_PER_CHANNEL).toBe(3750);
    expect(EVIDENCE_WINDOW).toEqual({ startSec: 14, endSec: 30 });
    expect(REFERENCE_SEGMENT).toEqual({ startSec: 0, endSec: 10 });
  });

  it("exposes the 5 attack families and the 4 grid possessions", () => {
    expect(ATTACK_FAMILIES.map((f) => f.family)).toEqual([
      "disconnect",
      "noise",
      "freeze",
      "ghostPulse",
      "pulseShapedNoise",
    ]);
    expect(ATTACK_FAMILIES[4]).toBe(pulseShapedNoise);
    expect(GRID_POSSESSIONS).not.toContain(pulseShapedNoise);
    const name: AttackFamilyName = "pulseShapedNoise";
    expect(name).toBe(pulseShapedNoise.family);
  });

  it("decodes a real record and decides with a complete explanation", () => {
    const json = firstRecordJson();
    const rec: ProcessedRecord = decode(json);
    const input: EngineInput = { recordId: rec.recordId, channels: rec.channels };
    const { verdict, explanation } = decide(input);

    expect(["RETAIN", "SUPPRESS"]).toContain(verdict);
    expect(DISPLAY_LABELS[verdict]).toBeTruthy();
    expect(explanation.channelReports.map((r) => r.name)).toEqual(rec.channels.map((c) => c.name));
    expect(explanation.rule.id).not.toBe("");
    expect(explanation.rule.text).not.toBe("");
    expect(decideJson(json)).toEqual(decide(input));

    for (const c of rec.channels) expect(Array.isArray(detectBeats(c))).toBe(true);
    expect(["RETAIN", "SUPPRESS"]).toContain(naiveFilter(input).verdict);
  });
});
