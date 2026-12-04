// Feature: alibi-engine, Property 6: Codec numeric precision.
// For all finite physical sample arrays with a given scale and offset,
// decode(encode(x)) is within scale/2 of x; non-finite <-> null <-> NaN.
// **Validates: Requirements 3.5, 2.7**

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, encode, encodeRecord, type ProcessedRecordJSON } from "./codec";
import { SPEC } from "./thresholds";
import type { ProcessedRecord, Role } from "./types";

/** Realistic per-channel encodings: scale 1e-6..10 (log-uniform), offset -1000..1000. */
const scaleArb = fc
  .double({ min: -6, max: 1, noNaN: true })
  .map((e) => 10 ** e)
  .filter((s) => Number.isFinite(s) && s > 0);
const offsetArb = fc.double({ min: -1000, max: 1000, noNaN: true });

/**
 * One sample for a given encoding: either a finite value within ±1e6 quantisation
 * steps of the offset (far beyond any real ADC range), or a non-finite value.
 */
const sampleArb = (scale: number, offset: number): fc.Arbitrary<number> =>
  fc.oneof(
    { weight: 9, arbitrary: fc.double({ min: -1e6, max: 1e6, noNaN: true }).map((k) => offset + k * scale) },
    { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, -Infinity) },
  );

const encodingCase = fc
  .tuple(scaleArb, offsetArb)
  .chain(([scale, offset]) =>
    fc.record({
      scale: fc.constant(scale),
      offset: fc.constant(offset),
      samples: fc.array(sampleArb(scale, offset), { minLength: 0, maxLength: 200 }),
    }),
  );

/** Floating-point slack for computing stored*scale+offset; far below any scale used. */
const fpSlack = (...magnitudes: number[]): number =>
  8 * Number.EPSILON * magnitudes.reduce((a, m) => a + Math.abs(m), 0);

describe("Property 6: codec numeric precision", () => {
  it("decoded value is within scale/2 of the original; non-finite maps to null", () => {
    fc.assert(
      fc.property(encodingCase, ({ scale, offset, samples }) => {
        const enc = encode(samples, scale, offset);
        expect(enc.scale).toBe(scale);
        expect(enc.offset).toBe(offset);
        expect(enc.samples.length).toBe(samples.length);
        enc.samples.forEach((s, i) => {
          const x = samples[i]!;
          if (!Number.isFinite(x)) {
            expect(s).toBeNull();
            return;
          }
          expect(s).not.toBeNull();
          expect(Number.isSafeInteger(s)).toBe(true);
          const decoded = (s as number) * scale + offset;
          const err = Math.abs(decoded - x);
          expect(err).toBeLessThanOrEqual(scale / 2 + fpSlack(x, offset, (s as number) * scale));
        });
      }),
      { numRuns: 300 },
    );
  });

  it("full records: decode(encodeRecord(r)) is within scale/2 and NaN stays NaN", () => {
    const roles: Role[] = ["ECG", "ABP", "PLETH"];
    const channelCase = fc.tuple(scaleArb, offsetArb, fc.constantFrom(...roles)).chain(([scale, offset, role]) =>
      fc.record({
        scale: fc.constant(scale),
        offset: fc.constant(offset),
        role: fc.constant(role),
        // Sparse overrides on a smooth base keep generation cheap for 3750 samples.
        base: fc.double({ min: -1e5, max: 1e5, noNaN: true }),
        overrides: fc.array(fc.tuple(fc.nat({ max: SPEC.SAMPLES_PER_CHANNEL - 1 }), sampleArb(scale, offset)), {
          maxLength: 50,
        }),
      }),
    );
    fc.assert(
      fc.property(fc.array(channelCase, { minLength: 1, maxLength: 4 }), (chs) => {
        const record: ProcessedRecord = {
          recordId: "prop6",
          label: false,
          split: "dev",
          fs: SPEC.FS_HZ,
          channels: chs.map((c, ci) => {
            const samples = new Float64Array(SPEC.SAMPLES_PER_CHANNEL);
            for (let i = 0; i < samples.length; i++) {
              samples[i] = c.offset + (c.base + 1000 * Math.sin(i / 7 + ci)) * c.scale;
            }
            for (const [i, v] of c.overrides) samples[i] = v;
            return { name: `ch${ci}`, role: c.role, samples };
          }),
        };
        const json = JSON.parse(
          JSON.stringify(encodeRecord(record, chs.map((c) => ({ scale: c.scale, offset: c.offset })))),
        ) as ProcessedRecordJSON;
        const back = decode(json);
        expect(back.channels.length).toBe(record.channels.length);
        const violations: string[] = [];
        back.channels.forEach((ch, ci) => {
          const { scale, offset } = chs[ci]!;
          const orig = record.channels[ci]!.samples;
          if (ch.samples.length !== orig.length) violations.push(`ch${ci} length ${ch.samples.length}`);
          for (let i = 0; i < orig.length; i++) {
            const x = orig[i]!;
            const y = ch.samples[i]!;
            if (!Number.isFinite(x)) {
              if (!Number.isNaN(y)) violations.push(`ch${ci}[${i}] non-finite ${x} decoded to ${y}`);
            } else if (!Number.isFinite(y)) {
              violations.push(`ch${ci}[${i}] finite ${x} decoded to ${y}`);
            } else if (Math.abs(y - x) > scale / 2 + fpSlack(x, offset, y - offset)) {
              violations.push(`ch${ci}[${i}] |${y} - ${x}| > ${scale}/2`);
            }
          }
        });
        expect(violations.slice(0, 5)).toEqual([]);
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});

describe("real records in public/data use the integer/null format", () => {
  const dataDir = fileURLToPath(new URL("../../public/data/", import.meta.url));
  const files = readdirSync(dataDir).filter((f) => f.endsWith(".json") && f !== "manifest.json");

  it("has 122 record files", () => {
    expect(files.length).toBe(122);
  });

  it("every stored sample is a safe integer or null, with finite positive scale and finite offset", () => {
    const violations: string[] = [];
    for (const f of files) {
      const raw = JSON.parse(readFileSync(dataDir + f, "utf8")) as ProcessedRecordJSON;
      for (const ch of raw.channels) {
        if (!(Number.isFinite(ch.scale) && ch.scale > 0)) violations.push(`${f} ${ch.name} scale ${ch.scale}`);
        if (!Number.isFinite(ch.offset)) violations.push(`${f} ${ch.name} offset ${ch.offset}`);
        if (ch.samples.length !== SPEC.SAMPLES_PER_CHANNEL) violations.push(`${f} ${ch.name} length`);
        const bad = ch.samples.findIndex((s) => !(s === null || Number.isSafeInteger(s)));
        if (bad !== -1) violations.push(`${f} ${ch.name} sample ${bad} = ${String(ch.samples[bad])}`);
      }
      // Decoding must succeed and map null to NaN, integers to finite values.
      const rec = decode(raw);
      rec.channels.forEach((ch, ci) => {
        const stored = raw.channels[ci]!.samples;
        for (let i = 0; i < stored.length; i++) {
          const ok = stored[i] === null ? Number.isNaN(ch.samples[i]) : Number.isFinite(ch.samples[i]!);
          if (!ok) {
            violations.push(`${f} ${ch.name}[${i}] null/NaN mismatch`);
            break;
          }
        }
      });
    }
    expect(violations).toEqual([]);
  }, 60_000);
});
