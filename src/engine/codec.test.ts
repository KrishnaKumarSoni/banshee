import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CodecError, decode, encode, type ProcessedRecordJSON } from "./codec";

const dataDir = fileURLToPath(new URL("../../public/data/", import.meta.url));
const readJson = (file: string): unknown => JSON.parse(readFileSync(dataDir + file, "utf8"));

function validRecord(): ProcessedRecordJSON {
  return {
    recordId: "x001",
    label: true,
    split: "dev",
    fs: 125,
    onsetSec: 30,
    channels: [
      {
        name: "II",
        role: "ECG",
        scale: 0.001,
        offset: 0.5,
        samples: Array.from({ length: 3750 }, (_, i) => (i === 3 ? null : i - 100)),
      },
    ],
  };
}

describe("codec.decode", () => {
  it("decodes a real record from public/data", () => {
    const manifest = readJson("manifest.json") as {
      records: { recordId: string; label: boolean; split: string; channels: { name: string; role: string }[] }[];
    };
    const entry = manifest.records[0]!;
    const raw = readJson(`${entry.recordId}.json`) as ProcessedRecordJSON;
    const rec = decode(raw);

    expect(rec.recordId).toBe(entry.recordId);
    expect(rec.label).toBe(entry.label);
    expect(rec.split).toBe(entry.split);
    expect(rec.fs).toBe(125);
    expect(rec.channels.map((c) => ({ name: c.name, role: c.role }))).toEqual(entry.channels);
    for (const [ci, ch] of rec.channels.entries()) {
      const src = raw.channels[ci]!;
      expect(ch.samples).toBeInstanceOf(Float64Array);
      expect(ch.samples.length).toBe(3750);
      src.samples.forEach((s, i) => {
        if (s === null) expect(ch.samples[i]).toBeNaN();
        else expect(ch.samples[i]).toBeCloseTo(s * src.scale + src.offset, 12);
      });
    }
  });

  it("applies physical = stored * scale + offset and maps null to NaN", () => {
    const rec = decode(validRecord());
    const s = rec.channels[0]!.samples;
    expect(s[0]).toBeCloseTo(-100 * 0.001 + 0.5, 12);
    expect(s[3]).toBeNaN();
    expect(s[3749]).toBeCloseTo(3649 * 0.001 + 0.5, 12);
  });

  it("names the record and field when a field is missing", () => {
    const bad = validRecord() as unknown as Record<string, unknown>;
    delete bad.split;
    expect(() => decode(bad)).toThrow(CodecError);
    try {
      decode(bad);
    } catch (e) {
      expect((e as CodecError).recordId).toBe("x001");
      expect((e as CodecError).field).toBe("split");
      expect((e as Error).message).toContain("x001");
      expect((e as Error).message).toContain("split");
    }
  });

  it("names the record and field when a channel has the wrong sample count", () => {
    const bad = validRecord();
    bad.channels[0]!.samples = bad.channels[0]!.samples.slice(0, 3749);
    expect(() => decode(bad)).toThrow(/x001.*channels\[0\]\.samples.*3749/);
  });

  it("rejects a missing channel scale", () => {
    const bad = validRecord() as unknown as { channels: Record<string, unknown>[] };
    delete bad.channels[0]!.scale;
    expect(() => decode(bad)).toThrow(/channels\[0\]\.scale/);
  });

  it("rejects a missing recordId", () => {
    const bad = validRecord() as unknown as Record<string, unknown>;
    delete bad.recordId;
    expect(() => decode(bad)).toThrow(/recordId/);
  });
});

describe("codec.encode", () => {
  it("rounds to integers, maps non-finite to null, and decodes within scale/2", () => {
    const x = [0.5, 0.5004, 0.4996, -1.2347, NaN, Infinity, -Infinity];
    const enc = encode(x, 0.001, 0.5);
    expect(enc.samples).toEqual([0, 0, 0, -1735, null, null, null]);
    enc.samples.forEach((s, i) => {
      if (s !== null) expect(Math.abs(s * 0.001 + 0.5 - x[i]!)).toBeLessThanOrEqual(0.0005 + 1e-12);
    });
    expect(Object.is(enc.samples[0], -0)).toBe(false);
  });

  it("rejects a non-positive scale", () => {
    expect(() => encode([1], 0, 0)).toThrow(RangeError);
  });
});
