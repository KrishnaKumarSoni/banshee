// @vitest-environment jsdom
// Verification_Grid render test (Req 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 13.7).
// jsdom + react-dom/client + act; no testing-library. The benchmark is an
// injected fixture, so no number here comes from public/results/benchmark.json.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONDITIONS,
  SPLITS,
  type Benchmark,
  type BenchmarkMetrics,
  type BenchmarkRecord,
  type BenchmarkState,
  type ConditionName,
} from "../data/benchmark";
import type { Manifest } from "../data/manifest";
import type { Verdict } from "../engine/index";
import { t } from "../strings";
import { VerificationGrid } from "../views/VerificationGrid";
import { groupCells, lineSegments } from "../components/RecordStrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── Fixture (arbitrary numbers, unrelated to the real benchmark) ──────

const metrics = (tp: number, fn: number, caught: number | null, score: number | null): BenchmarkMetrics => ({
  tp,
  fn,
  tn: 5,
  fp: 3,
  falseAlarmsCaught: caught,
  trueAlarmsMissed: fn,
  physionetScore: score,
});

const rec = (
  recordId: string,
  label: boolean,
  split: "dev" | "test",
  banshee: Partial<Record<ConditionName, Verdict>> = {},
): BenchmarkRecord => {
  const conditions = {} as BenchmarkRecord["conditions"];
  for (const c of CONDITIONS) {
    conditions[c] = {
      banshee: { verdict: banshee[c] ?? "RETAIN", ruleId: `rule-${c}`, ruleText: `Stored rule text for ${c}` },
      naive: { verdict: "SUPPRESS", ruleId: "naive-any" },
    };
  }
  return { recordId, label, split, conditions };
};

function fixture(records: BenchmarkRecord[], over: Partial<Benchmark> = {}): Benchmark {
  const m = {} as Benchmark["metrics"];
  for (const s of SPLITS) {
    m[s] = {} as Benchmark["metrics"][typeof s];
    for (const c of CONDITIONS) {
      m[s][c] = { banshee: metrics(4, 0, 0.375, 0.8125), naive: metrics(1, 3, null, null) };
    }
  }
  return {
    generatedAt: "2031-05-06T07:08:09.000Z",
    conditions: [...CONDITIONS],
    records,
    metrics: m,
    vetoCost: { dev: 9 },
    gridTrueAlarmsSuppressed: [],
    fnSweep: { attacks: 4321, trueAlarmsSuppressed: [] },
    ...over,
  };
}

const RECORDS = [rec("qq1", true, "dev"), rec("qq2", false, "dev", { clean: "SUPPRESS" }), rec("qq3", false, "test")];

const manifest: Manifest = {
  generatedWith: "test",
  records: RECORDS.map((r) => ({ recordId: r.recordId, label: r.label, split: r.split, channels: [] })),
  counts: { trueDev: 1, falseDev: 1, trueTest: 0, falseTest: 1 },
};

const loaded = (b: Benchmark) => () => Promise.resolve<BenchmarkState>({ status: "loaded", benchmark: b });

// ── Harness ───────────────────────────────────────────────────────────

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(loadBenchmark: () => Promise<BenchmarkState>, onOpenRecord = vi.fn()) {
  await act(async () => {
    root.render(<VerificationGrid manifest={manifest} onOpenRecord={onOpenRecord} loadBenchmark={loadBenchmark} />);
  });
  return onOpenRecord;
}

const cell = (condition: ConditionName, id: string): HTMLButtonElement => {
  const el = container.querySelector<HTMLButtonElement>(
    `.strip[data-condition="${condition}"] button[data-record="${id}"]`,
  );
  if (!el) throw new Error(`no cell ${id} under ${condition}`);
  return el;
};

const tooltip = () => container.querySelector('[role="tooltip"]');

describe("VerificationGrid", () => {
  it("renders the metrics table and one strip per condition with text-labelled cells", async () => {
    await mount(loaded(fixture(RECORDS)));
    const rows = container.querySelectorAll(".vgrid-table tbody tr");
    expect([...rows].map((r) => r.getAttribute("data-condition"))).toEqual([...CONDITIONS]);
    const text = container.textContent ?? "";
    // Stored metrics, formatted: 0.375 → 37.5%, 0.8125 → 0.813, null → n/a; X of N with N = tp + fn.
    expect(text).toContain("37.5%");
    expect(text).toContain("0.813");
    expect(text).toContain(t("metric.notApplicable"));
    expect(text).toContain(t("metric.missedTemplate", { x: 0, n: 4 }));
    expect(text).toContain(t("metric.missedTemplate", { x: 3, n: 4 }));
    expect(text).toContain(t("metric.vetoDevCost", { count: 9 }));
    expect(text).toContain(t("metric.fnSweep", { attacks: 4321, missed: 0 }));
    expect(text).toContain(t("grid.generatedAt", { when: "2031-05-06T07:08:09.000Z" }));

    const strips = container.querySelectorAll(".strip-rows .strip");
    expect(strips).toHaveLength(CONDITIONS.length);
    for (const s of strips) expect(s.querySelectorAll("button.strip-cell")).toHaveLength(RECORDS.length);
    // State is in each cell's accessible name, not only its colour.
    expect(cell("clean", "qq3").getAttribute("aria-label")).toContain(t("legend.retainedFalseAlarm"));
    expect(cell("clean", "qq2").getAttribute("aria-label")).toContain(t("legend.correct"));
    expect(container.querySelector(".vgrid-missed")).toBeNull();
  });

  it("shows the tooltip on focus and hover, and activating a cell opens the record", async () => {
    const onOpen = await mount(loaded(fixture(RECORDS)));
    const c = cell("noise", "qq1");
    act(() => c.focus());
    const tip = tooltip();
    expect(tip).not.toBeNull();
    expect(c.getAttribute("aria-describedby")).toBe(tip!.id);
    const tipText = tip!.textContent ?? "";
    for (const s of [
      t("tooltip.record", { id: "qq1" }),
      t("tooltip.split", { split: t("split.dev") }),
      t("label.expertTrue"),
      t("tooltip.banshee", { verdict: t("verdict.retain") }),
      t("tooltip.naive", { verdict: t("verdict.suppress") }),
      t("tooltip.rule", { rule: "Stored rule text for noise" }),
    ]) {
      expect(tipText).toContain(s);
    }

    act(() => c.blur());
    expect(tooltip()).toBeNull();
    act(() => {
      cell("freeze", "qq3").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(tooltip()?.textContent).toContain(t("tooltip.record", { id: "qq3" }));

    act(() => cell("freeze", "qq3").click());
    expect(onOpen).toHaveBeenCalledWith("qq3");
  });

  it("shows the missing state when there is no benchmark", async () => {
    await mount(() => Promise.resolve({ status: "missing", reason: "HTTP 404" }));
    expect(container.textContent).toContain("No benchmark results yet. Run `npm run bench`.");
    expect(container.querySelector(".vgrid-table")).toBeNull();
  });

  it("shows a red banner listing each true alarm SUPPRESSed", async () => {
    const records = [...RECORDS, rec("qq9", true, "test", { ghostPulse: "SUPPRESS" })];
    const onOpen = await mount(loaded(fixture(records)));
    const banner = container.querySelector('.vgrid-missed[role="alert"]');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain(t("grid.missedBanner"));
    expect(banner!.textContent).toContain(t("grid.missedBannerItem", { id: "qq9", condition: t("possession.ghostPulse") }));
    const missed = cell("ghostPulse", "qq9");
    expect(missed.getAttribute("data-state")).toBe("missedTrueAlarm");
    expect(missed.getAttribute("aria-label")).toContain(t("legend.missedTrueAlarm"));
    act(() => banner!.querySelector<HTMLButtonElement>("button")!.click());
    expect(onOpen).toHaveBeenCalledWith("qq9");
  });

  it("wraps each strip onto lines and moves Up/Down between lines, then strips", async () => {
    await mount(loaded(fixture(RECORDS)));
    // Unmeasured (jsdom) layout: two lines per strip, so 3 cells split 2 + 1.
    const first = container.querySelector(".strip-rows .strip")!;
    expect([...first.querySelectorAll(".strip-line")].map((l) => l.querySelectorAll("button.strip-cell").length)).toEqual([2, 1]);

    const at = (s: number, i: number) =>
      container.querySelector<HTMLButtonElement>(`button.strip-cell[data-strip="${s}"][data-index="${i}"]`)!;
    const focused = () => {
      const el = document.activeElement as HTMLElement;
      return `${el.dataset.strip}/${el.dataset.index}`;
    };
    const press = (key: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });

    act(() => at(0, 0).focus());
    press("ArrowDown");
    expect(focused()).toBe("0/2");
    press("ArrowDown");
    expect(focused()).toBe("1/0");
    press("ArrowUp");
    expect(focused()).toBe("0/2");
    press("ArrowUp");
    expect(focused()).toBe("0/0");
    press("End");
    expect(focused()).toBe("0/2");
    press("Home");
    expect(focused()).toBe("0/0");
    press("ArrowRight");
    expect(focused()).toBe("0/1");
  });
});

describe("lineSegments", () => {
  it("splits grouped cells into lines of perLine cells, continuing groups across breaks", () => {
    const cells = RECORDS.map((r, k) => ({ recordId: r.recordId, split: r.split, label: r.label, k }));
    const groups = groupCells(cells as unknown as Parameters<typeof groupCells>[0]);
    const lines = lineSegments(groups, 2);
    expect(lines.map((l) => l.map((seg) => seg.cells.map((c) => c.recordId)))).toEqual([[["qq1"], ["qq2"]], [["qq3"]]]);
    expect(lines.flat().map((seg) => seg.start)).toEqual([0, 1, 2]);
    expect(lineSegments(groups, 3)).toHaveLength(1);
  });
});
