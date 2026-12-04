// @vitest-environment jsdom
// Horde_View render test (haunted-ward Req 9.2, 9.3, 9.5-9.10).
// jsdom + react-dom/client + act; no testing-library. The runner is a fake
// StartHorde driven by the test, so every number here comes from the events
// the test emits, never from the engine.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StartHorde, StartHordeOptions } from "../horde/hordeClientTypes";
import type { HordeCounterexample, HordeProgress, HordeResult } from "../horde/hordeTypes";
import { REDUCED_MOTION_QUERY } from "../ui/useReducedMotion";
import { t } from "../strings";
import { HordeView } from "../views/HordeView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reduced = false;
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === REDUCED_MOTION_QUERY && reduced;
    },
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
  })) as unknown as typeof window.matchMedia;
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement["getContext"];
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

// ── Fake runner ───────────────────────────────────────────────────────

interface Fake {
  start: StartHorde;
  opts: () => StartHordeOptions;
  stop: ReturnType<typeof vi.fn>;
}

function fakeRunner(): Fake {
  let last: StartHordeOptions | null = null;
  const stop = vi.fn();
  return {
    start: (o) => {
      last = o;
      return { stop };
    },
    opts: () => {
      if (!last) throw new Error("runner not started");
      return last;
    },
    stop,
  };
}

const progress = (over: Partial<HordeProgress> = {}): HordeProgress => ({
  attacksTried: 0,
  trueAlarmsSilenced: 0,
  p2Violations: 0,
  counterexamples: [],
  ...over,
  perFamily: (over.perFamily ?? {}) as HordeProgress["perFamily"],
});

// A finished run as the engine reports it.
const done = (over: Partial<HordeProgress> = {}, budget = 5000): HordeResult => {
  // Built as a variable so the fixture fits both the engine shape and the UI mirror.
  const r = { ...progress(over), budget, cancelled: false, summary: "" };
  return r;
};

const ghostCxFull = {
  recordId: "a161l",
  family: "ghostPulse" as const,
  channel: "ABP",
  startSec: 12.5,
  strength: 0.8,
  rate: 88,
  jitter: 0.03,
  seed: 4242,
  property: "P1" as const,
  label: true,
  verdict: "SUPPRESS" as const,
  ruleId: "alibi",
};
const ghostCx: HordeCounterexample = ghostCxFull;

// ── Harness ───────────────────────────────────────────────────────────

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  reduced = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(start: StartHorde | null, onOpenInLab = vi.fn(), labelOf?: (id: string) => boolean | undefined) {
  act(() =>
    root.render(
      <HordeView
        startHorde={start}
        budgets={[1000, 5000, 20000]}
        defaultBudget={5000}
        seed={77}
        labelOf={labelOf}
        onOpenInLab={onOpenInLab}
        now={() => 0}
      />,
    ),
  );
  return onOpenInLab;
}

const q = (sel: string) => host.querySelector(sel);
const text = (testid: string) => q(`[data-testid="${testid}"]`)?.textContent ?? null;
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const click = (b: HTMLButtonElement | undefined) => {
  if (!b) throw new Error("button missing");
  act(() => b.click());
};

describe("HordeView", () => {
  it("shows budgets as attack counts, the seed, and passes both to the runner", () => {
    const fake = fakeRunner();
    render(fake.start);
    expect(button("1,000 attacks")).toBeDefined();
    expect(button("20,000 attacks")?.getAttribute("aria-pressed")).toBe("false");
    expect(button("5,000 attacks")?.getAttribute("aria-pressed")).toBe("true");
    expect(text("horde-seed")).toBe("77");
    click(button("20,000 attacks"));
    click(button(t("horde.unleash")));
    expect(fake.opts().budget).toBe(20000);
    expect(fake.opts().seed).toBe(77);
    expect(text("horde-budget")).toBe("20,000 attacks");
  });

  it("shows load progress, then counters matching the last progress event", () => {
    const fake = fakeRunner();
    render(fake.start);
    click(button(t("horde.unleash")));
    act(() => fake.opts().onLoading({ loaded: 40, total: 122 }));
    expect(host.textContent).toContain(t("horde.loading", { loaded: 40, total: 122 }));
    act(() => {
      fake.opts().onProgress(progress({ attacksTried: 200, perFamily: { noise: 120, freeze: 80 } as HordeProgress["perFamily"] }));
      fake.opts().onProgress(
        progress({ attacksTried: 1400, p2Violations: 0, perFamily: { disconnect: 300, noise: 500, freeze: 600 } as HordeProgress["perFamily"] }),
      );
    });
    expect(text("horde-attacks")).toBe("1,400");
    expect(text("horde-silenced")).toBe("0");
    expect(text("horde-p2")).toBe("0");
    expect(text("horde-family-noise")).toBe("500");
    expect(text("horde-family-freeze")).toBe("600");
    expect(text("horde-family-disconnect")).toBe("300");
    expect(q('[data-testid="horde-family-ghostPulse"]')).toBeNull();
    expect(q(".horde-silenced")?.getAttribute("data-alarm")).toBe("false");
    // No result sentence while the run is still going.
    expect(text("horde-final")).toBeNull();
  });

  it("shows the clean sentence only when the run reports zero counterexamples", () => {
    const fake = fakeRunner();
    render(fake.start);
    click(button(t("horde.unleash")));
    act(() => fake.opts().onProgress(progress({ attacksTried: 3000 })));
    act(() => fake.opts().onDone({ result: done({ attacksTried: 5000 }), partial: false }));
    expect(text("horde-final")).toBe(t("horde.clean", { attacks: 5000 }));
    expect(text("horde-attacks")).toBe("5,000");
    expect(text("horde-partial")).toBeNull();
    expect(host.querySelectorAll('[data-testid="horde-cx-card"]').length).toBe(0);
  });

  it("Stop calls stop(), shows stopping, then the partial label when done arrives", () => {
    const fake = fakeRunner();
    render(fake.start);
    click(button(t("horde.unleash")));
    act(() => fake.opts().onProgress(progress({ attacksTried: 800 })));
    click(button(t("horde.stop")));
    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(t("horde.stopping"));
    act(() => fake.opts().onDone({ result: done({ attacksTried: 1000 }), partial: true }));
    expect(text("horde-partial")).toBe(t("horde.partial", { attacks: 1000 }));
    expect(host.textContent).not.toContain(t("horde.stopping"));
  });

  it("renders counterexample cards in full, red silenced count, and opens one in the Lab", () => {
    const fake = fakeRunner();
    const onOpen = render(fake.start, vi.fn(), (id) => (id === "a161l" ? true : undefined));
    click(button(t("horde.unleash")));
    const pulseCxFull = {
      recordId: "b500s",
      family: "pulseShapedNoise" as const,
      channel: "PLETH",
      startSec: 20,
      strength: 0.5,
      rate: 60,
      jitter: 0.1,
      seed: 9,
      property: "P2" as const,
      label: false,
      verdict: "SUPPRESS" as const,
      ruleId: "alibi",
    };
    const pulseCx: HordeCounterexample = pulseCxFull;
    const result = progress({ attacksTried: 2000, trueAlarmsSilenced: 1, p2Violations: 1, counterexamples: [ghostCx, pulseCx] });
    act(() => fake.opts().onProgress(result));
    act(() => fake.opts().onDone({ result: done(result), partial: false }));

    expect(text("horde-silenced")).toBe("1");
    expect(q(".horde-silenced")?.getAttribute("data-alarm")).toBe("true");
    expect(text("horde-final")).not.toBe(t("horde.clean", { attacks: 2000 }));
    expect(host.textContent).not.toContain(t("horde.clean", { attacks: 2000 }));

    const cards = [...host.querySelectorAll('[data-testid="horde-cx-card"]')];
    expect(cards.length).toBe(2);
    const field = (card: Element, f: string) => card.querySelector(`[data-field="${f}"]`)?.textContent ?? null;
    const [first, second] = cards as [Element, Element];
    expect(field(first, "record")).toBe("a161l");
    expect(field(first, "label")).toBe(t("label.true"));
    expect(field(first, "family")).toBe(t("possession.ghostPulse"));
    expect(field(first, "channel")).toBe("ABP");
    expect(field(first, "start")).toBe(t("lab.startValue", { sec: "17.5" }));
    expect(field(first, "strength")).toBe("80%");
    expect(field(first, "rate")).toBe("88 bpm");
    expect(field(first, "jitter")).toBe("3%");
    expect(field(first, "seed")).toBe("4242");
    expect(field(first, "property")).toBe("P1");
    expect(first.textContent).toContain(t("horde.cx.p1"));
    // Non-ghost card has no rate or jitter; the engine-echoed label wins.
    expect(field(second, "rate")).toBeNull();
    expect(field(second, "jitter")).toBeNull();
    expect(field(second, "label")).toBe(t("label.false"));

    const open = [...first.querySelectorAll("button")].find((b) => b.textContent === t("horde.cx.open"));
    click(open);
    expect(onOpen).toHaveBeenCalledWith(ghostCx);
    // Pulse-shaped noise is Horde-only: the control is disabled with a note.
    const open2 = second.querySelector("button") as HTMLButtonElement;
    expect(open2.disabled).toBe(true);
    expect(second.textContent).toContain(t("horde.cx.labOnly"));
  });

  it("renders a canvas Swarm normally and a static bar without canvas under Reduced_Motion", () => {
    const fake = fakeRunner();
    render(fake.start);
    expect(q("canvas.swarm-canvas")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    reduced = true;
    render(fake.start);
    expect(q("canvas")).toBeNull();
    expect(q('.swarm[data-reduced="true"]')).not.toBeNull();
    click(button(t("horde.unleash")));
    act(() => fake.opts().onProgress(progress({ attacksTried: 2500 })));
    const bar = q('[role="progressbar"]');
    expect(bar?.getAttribute("aria-valuenow")).toBe("50");
    expect(bar?.getAttribute("aria-valuetext")).toBe(t("horde.progressValue", { attacks: "2,500", budget: "5,000" }));
  });

  it("disables Unleash and says so when no runner is available", () => {
    render(null);
    expect(button(t("horde.unleash"))?.disabled).toBe(true);
    expect(host.textContent).toContain(t("horde.unavailable"));
  });
});
