// Unit tests for the Horde_Runner (Req 14) and the shared attack generators (Req 14.2, 15.7).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Decision } from "./decision";
import { ATTACK_SPACE, recordsAttackArb } from "./generators";
import { DEFAULT_HORDE_BATCH_SIZE, runHorde, runHordeWith, type HordeProgress } from "./horde";
import { decode } from "./codec";
import type { EngineInput, ProcessedRecord } from "./types";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(HERE, "../../public/data");

function load(id: string): ProcessedRecord {
  return decode(JSON.parse(readFileSync(join(DATA_DIR, `${id}.json`), "utf8")));
}

const manifest = JSON.parse(readFileSync(join(DATA_DIR, "manifest.json"), "utf8")) as {
  records: { recordId: string; label: boolean }[];
};
const firstTrue = manifest.records.find((r) => r.label)!.recordId;
const firstFalse = manifest.records.find((r) => !r.label)!.recordId;
const REAL = [load(firstTrue), load(firstFalse)].map((record) => ({ record, label: record.label }));

/** Fast stand-in decide: every channel untrusted, RETAIN. Used where speed matters more than verdicts. */
const retainAll = (input: EngineInput): Decision => ({
  verdict: "RETAIN",
  explanation: {
    channelReports: input.channels.map((c) => ({
      name: c.name, role: c.role, trusted: false, silentWitness: false, failedCheck: 1,
      failedCheckName: "flat", beatsFound: 0, heartRateBpm: null, longestGapSec: 16,
    })),
    rule: { id: "no-trustworthy-alibi", text: "test" },
  },
});

describe("shared attack generators", () => {
  it("cover all 5 families and every channel, and stay inside the spec ranges", () => {
    const recs = REAL.map((r) => r.record);
    const samples = fc.sample(recordsAttackArb(recs), { seed: 7, numRuns: 2000 });
    const families = new Set(samples.map((s) => s.attack.family));
    expect([...families].sort()).toEqual([...ATTACK_SPACE.families].sort());
    for (const [i, rec] of recs.entries()) {
      const seen = new Set(samples.filter((s) => s.recordIndex === i).map((s) => s.attack.channel));
      expect([...seen].sort()).toEqual(rec.channels.map((c) => c.name).sort());
    }
    for (const { attack: a } of samples) {
      expect(a.startSec).toBeGreaterThanOrEqual(0);
      expect(a.startSec).toBeLessThanOrEqual(30);
      expect(a.strength).toBeGreaterThanOrEqual(0);
      expect(a.strength).toBeLessThanOrEqual(1);
      expect(a.rateBpm).toBeGreaterThanOrEqual(30);
      expect(a.rateBpm).toBeLessThanOrEqual(200);
      expect(a.jitter).toBeGreaterThanOrEqual(0);
      expect(a.jitter).toBeLessThanOrEqual(0.2);
      expect(Number.isInteger(a.seed)).toBe(true);
    }
    // The ranges are reached, not just respected: jitter near 0 and near 0.20.
    expect(samples.some((s) => s.attack.jitter < 0.01)).toBe(true);
    expect(samples.some((s) => s.attack.jitter > 0.19)).toBe(true);
  });
});

describe("runHorde", () => {
  it(
    "reports monotonic progress after every batch and is deterministic for the same seed (real records)",
    async () => {
      const run = async () => {
        const events: HordeProgress[] = [];
        const result = await runHorde({ records: REAL, budget: 10, batchSize: 4, seed: 42, onBatch: (p) => events.push(p) });
        return { events, result };
      };
      const a = await run();
      expect(a.events.map((e) => e.attacksTried)).toEqual([4, 8, 10]);
      for (let i = 1; i < a.events.length; i++) {
        const [p, q] = [a.events[i - 1]!, a.events[i]!];
        expect(q.trueAlarmsSilenced).toBeGreaterThanOrEqual(p.trueAlarmsSilenced);
        expect(q.p2Violations).toBeGreaterThanOrEqual(p.p2Violations);
        expect(q.counterexamples.length).toBeGreaterThanOrEqual(p.counterexamples.length);
      }
      expect(Object.values(a.result.perFamily).reduce((s, n) => s + n, 0)).toBe(10);
      expect(a.result.cancelled).toBe(false);
      const b = await run();
      expect(b.result).toEqual(a.result);
      expect(b.events).toEqual(a.events);
    },
    120_000,
  );

  it("draws the same attacks for any batch size", async () => {
    const seen: string[][] = [[], []];
    for (const [j, batchSize] of [1, 7].entries()) {
      await runHordeWith(
        { records: REAL, budget: 15, batchSize, seed: 3, onBatch: () => {} },
        { decide: (input) => { seen[j]!.push(input.channels.map((c) => c.samples[3000]).join(",")); return retainAll(input); } },
      );
    }
    expect(seen[1]).toEqual(seen[0]);
  });

  it("stops after the current batch on shouldCancel or an aborted signal", async () => {
    let calls = 0;
    const r1 = await runHordeWith(
      { records: REAL, budget: 100, batchSize: 5, seed: 1, onBatch: () => calls++, shouldCancel: () => calls >= 1 },
      { decide: retainAll },
    );
    expect(r1.attacksTried).toBe(5);
    expect(r1.cancelled).toBe(true);

    const signal = { aborted: false };
    const r2 = await runHordeWith(
      { records: REAL, budget: 100, batchSize: 5, seed: 1, signal, onBatch: (p) => { if (p.attacksTried >= 10) signal.aborted = true; } },
      { decide: retainAll },
    );
    expect(r2.attacksTried).toBe(10);
    expect(r2.cancelled).toBe(true);
  });

  it("reports 'no counterexample found in X attacks' only when none was found", async () => {
    const r = await runHordeWith({ records: REAL, budget: 20, seed: 9, onBatch: () => {} }, { decide: retainAll });
    expect(r.counterexamples).toEqual([]);
    expect(r.summary).toBe("no counterexample found in 20 attacks");
  });

  it("reports counterexamples with full params when decide is broken", async () => {
    // Broken decide: any possessed record becomes SUPPRESS with every channel a covering alibi;
    // clean records (original channel arrays) stay RETAIN with no alibi.
    const cleanChannels = new Set(REAL.map((r) => r.record.channels));
    const broken = (input: EngineInput): Decision => {
      if (cleanChannels.has(input.channels)) return retainAll(input);
      const d = retainAll(input);
      return {
        verdict: "SUPPRESS",
        explanation: {
          channelReports: d.explanation.channelReports.map((c) => ({ ...c, trusted: true, failedCheck: null, failedCheckName: null, longestGapSec: 1 })),
          rule: { id: "alibi-confirmed", text: "broken" },
        },
      };
    };
    const r = await runHordeWith({ records: REAL, budget: 30, batchSize: 10, seed: 5, onBatch: () => {} }, { decide: broken });
    const onTrue = r.counterexamples.filter((c) => c.property === "P1");
    expect(r.trueAlarmsSilenced).toBeGreaterThan(0);
    expect(onTrue.length).toBe(r.trueAlarmsSilenced);
    expect(r.p2Violations).toBe(30);
    expect(r.counterexamples.length).toBe(r.trueAlarmsSilenced + 30);
    for (const c of onTrue) {
      expect(c.recordId).toBe(firstTrue);
      expect(c.label).toBe(true);
      for (const k of ["family", "channel", "startSec", "strength", "rate", "jitter", "seed"] as const) {
        expect(c[k]).toBeDefined();
      }
    }
    expect(r.summary).toMatch(/counterexamples? found in 30 attacks/);
    expect(r.summary).not.toMatch(/no counterexample|safe|proven/i);
  });

  it("uses at least the default batch size and a macrotask yield", async () => {
    const events: number[] = [];
    let tickRan = false;
    setTimeout(() => (tickRan = true), 0);
    await runHordeWith(
      { records: REAL, budget: DEFAULT_HORDE_BATCH_SIZE * 2, seed: 2, onBatch: (p) => events.push(p.attacksTried) },
      { decide: retainAll },
    );
    expect(events).toEqual([DEFAULT_HORDE_BATCH_SIZE, DEFAULT_HORDE_BATCH_SIZE * 2]);
    expect(tickRan).toBe(true);
  });
});

describe("horde.ts and generators.ts are browser-safe", () => {
  it("import nothing Node-only and touch no DOM globals", () => {
    for (const f of ["horde.ts", "generators.ts"]) {
      const src = readFileSync(join(HERE, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]!);
      for (const m of imports) expect(m === "fast-check" || m.startsWith("./")).toBe(true);
      const banned = ["process", "require", "window", "document", "worker_threads"];
      expect(src).not.toMatch(new RegExp(`\\b(${banned.join("|")})\\b`));
    }
  });
});
