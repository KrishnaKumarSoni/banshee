import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { benchmarkUrl, CONDITIONS, loadBenchmark, parseBenchmark, SPLITS } from "../benchmark";

const realPath = resolve(fileURLToPath(new URL("../../../public/results/benchmark.json", import.meta.url)));
const realText = readFileSync(realPath, "utf8");
const real = (): Record<string, any> => JSON.parse(realText);

describe("parseBenchmark on the real benchmark.json", () => {
  it("succeeds and keeps the grid fields", () => {
    const res = parseBenchmark(real());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const b = res.benchmark;
    const raw = real();
    expect(b.generatedAt).toBe(raw.generatedAt);
    expect([...b.conditions].sort()).toEqual([...CONDITIONS].sort());
    expect(b.records.length).toBe(raw.records.length);
    expect(b.records.length).toBeGreaterThan(0);
    for (const r of b.records) {
      for (const c of CONDITIONS) {
        expect(["RETAIN", "SUPPRESS"]).toContain(r.conditions[c].banshee.verdict);
        expect(r.conditions[c].banshee.ruleText.length).toBeGreaterThan(0);
      }
    }
    for (const s of SPLITS) {
      for (const c of CONDITIONS) expect(b.metrics[s][c].banshee).toEqual(raw.metrics[s][c].banshee);
    }
    expect(b.vetoCost.dev).toBe(raw.vetoCost.dev);
    expect(b.fnSweep.attacks).toBe(raw.fnSweep.attacks);
  });
});

describe("parseBenchmark failures", () => {
  const mutated = (edit: (b: Record<string, any>) => void): Record<string, any> => {
    const b = real();
    edit(b);
    return b;
  };

  const cases: [string, unknown][] = [
    ["null", null],
    ["a number", 42],
    ["an array", []],
    ["a string", "benchmark"],
    ["missing metrics", mutated((b) => delete b.metrics)],
    ["missing a metrics condition", mutated((b) => delete b.metrics.test.noise)],
    ["string tp", mutated((b) => (b.metrics.dev.clean.banshee.tp = "15"))],
    ["non-finite score", mutated((b) => (b.metrics.dev.clean.naive.physionetScore = Number.POSITIVE_INFINITY))],
    ["NaN falseAlarmsCaught", mutated((b) => (b.metrics.test.freeze.banshee.falseAlarmsCaught = Number.NaN))],
    ["wrong verdict string", mutated((b) => (b.records[0].conditions.clean.banshee.verdict = "SILENCE"))],
    ["lowercase verdict", mutated((b) => (b.records[0].conditions.noise.naive.verdict = "retain"))],
    ["missing record condition", mutated((b) => delete b.records[0].conditions.ghostPulse)],
    ["records not an array", mutated((b) => (b.records = {}))],
    ["empty records", mutated((b) => (b.records = []))],
    ["unsafe record id", mutated((b) => (b.records[0].recordId = "../x"))],
    ["duplicate record id", mutated((b) => (b.records[1].recordId = b.records[0].recordId))],
    ["bad split", mutated((b) => (b.records[0].split = "train"))],
    ["unknown condition", mutated((b) => (b.conditions = [...b.conditions.slice(1), "haunted"]))],
    ["missing generatedAt", mutated((b) => delete b.generatedAt)],
    ["fractional veto cost", mutated((b) => (b.vetoCost.dev = 1.5))],
    ["missing fnSweep attacks", mutated((b) => delete b.fnSweep.attacks)],
    ["bad sweep offender", mutated((b) => (b.fnSweep.trueAlarmsSuppressed = [{ recordId: 1 }]))],
  ];

  it.each(cases)("returns failure without throwing for %s", (_name, input) => {
    let res: ReturnType<typeof parseBenchmark> | undefined;
    expect(() => {
      res = parseBenchmark(input);
    }).not.toThrow();
    expect(res?.ok).toBe(false);
    if (res && !res.ok) expect(res.reason.length).toBeGreaterThan(0);
  });

  it("tolerates extra fields", () => {
    const b = mutated((x) => {
      x.somethingNew = { nested: [1, 2] };
      x.records[0].extra = true;
      x.metrics.dev.clean.banshee.extra = "ok";
    });
    expect(parseBenchmark(b).ok).toBe(true);
  });
});

describe("loadBenchmark", () => {
  const respond = (body: string, status = 200) => async (): Promise<Response> => new Response(body, { status });

  it("fetches results/benchmark.json by relative path", async () => {
    const requested: string[] = [];
    const state = await loadBenchmark(async (url) => {
      requested.push(url);
      return new Response(realText);
    }, "./");
    expect(requested).toEqual(["./results/benchmark.json"]);
    expect(state.status).toBe("loaded");
    for (const base of [undefined, "/", "/banshee/"]) expect(benchmarkUrl(base).startsWith("/")).toBe(false);
  });

  it("returns missing for fetch errors, non-OK status, invalid JSON and parse failure", async () => {
    const states = await Promise.all([
      loadBenchmark(async () => {
        throw new TypeError("network down");
      }, "./"),
      loadBenchmark(respond("not found", 404), "./"),
      loadBenchmark(respond("{ truncated", 200), "./"),
      loadBenchmark(respond(JSON.stringify({ generatedAt: "x" }), 200), "./"),
    ]);
    for (const s of states) expect(s.status).toBe("missing");
  });
});
