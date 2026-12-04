// @vitest-environment jsdom
// Verdict_Step, Reasoning_Step, Toggletip and Expert_Reveal
// (guided-experience Req 3.10, 4, 6, 8, 12, 16.2, 16.3). Real records through
// the real Case_Verifier and answer-blind adapter; only canvas, Path2D and
// ResizeObserver are stubbed, because jsdom has none.

import { act, useCallback, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import { DISPLAY_LABELS } from "../../engine/index";
import { guidedReducer, initialGuided, type AppAction, type GuidedAction, type GuidedState } from "../../state";
import { t } from "../../strings";
import { createCaseStore, type CaseStore } from "../caseStore";
import { GuidedStory, type GuidedAudio } from "../GuidedStory";
import { ANNOUNCE_DELAY_MS } from "../LiveRegion";
import { reasonLine } from "../plainText";
import { STORY_TIMELINE } from "../storyTimeline";
import { placeBubble } from "../Toggletip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  const ctx = new Proxy(
    {},
    { get: (_t, prop) => (prop === "measureText" ? () => ({ width: 10 }) : () => {}), set: () => true },
  );
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement["getContext"];
  (globalThis as { Path2D?: unknown }).Path2D = class {
    moveTo() {}
    lineTo() {}
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

const cases: CaseStore = createCaseStore({
  loadManifest: async () => loadManifest(),
  loadRecord: async (id) => loadRecord(id),
});

function recordingAudio(log: string[]): GuidedAudio {
  return {
    stopAll: () => log.push("stopAll"),
    playAlarmTone: () => log.push("alarm"),
    stopAlarmTone: () => log.push("stopAlarm"),
    playWail: () => log.push("wail"),
  };
}

function Harness({ start, audio }: { start: GuidedState; audio: GuidedAudio }) {
  const [guided, dispatch] = useReducer(guidedReducer, start);
  // Stable, like the App's dispatch: GuidedStory's case effect depends on it.
  const appDispatch = useCallback((a: AppAction) => {
    if (a.type.startsWith("guided/")) dispatch(a as GuidedAction);
  }, []);
  return (
    <GuidedStory
      guided={guided}
      dispatch={appDispatch}
      audioStatus="ready"
      muted={false}
      onToggleMute={() => {}}
      onPlay={() => {}}
      onOpenExpert={() => {}}
      cases={cases}
      audio={audio}
    />
  );
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** At the verdict for `caseId` (null: the initial, runtime-verified selection). */
const atVerdict = (caseId: string | null): GuidedState => ({
  ...initialGuided,
  step: "verdict",
  caseId,
  caseStatus: "ready",
});

// Load both recordings once with the real engine, so each test mounts from the settled cache.
let asystoleId = "";
beforeAll(async () => {
  const [, first] = await Promise.all([cases.defaultCase(), cases.firstAsystoleCase()]);
  if (first.status !== "ready") throw new Error("no asystole recording");
  asystoleId = first.verified.record.recordId;
}, 60_000);

/** Real-time wait inside act. Real timers throughout: React's async act itself waits on setTimeout. */
const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function mount(start: GuidedState, log: string[]) {
  act(() => root.render(<Harness start={start} audio={recordingAudio(log)} />));
  for (let i = 0; i < 50 && !host.querySelector(".verdict-headline"); i++) await wait(0);
  expect(host.querySelector(".verdict-headline")).not.toBeNull();
}

const step = () => host.querySelector(".guided")?.getAttribute("data-step");
const buttonNamed = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(name));

describe("Verdict_Step and Reasoning_Step on the Default_Case (SUPPRESS)", () => {
  it("shows the headline, reason and Display_Label, focuses the headline, plays no wail, then lists every sensor", async () => {
    const log: string[] = [];
    await mount(atVerdict(null), log);
    const d = await cases.defaultCase();
    if (d.status !== "ready" || !d.verified.analysis.ok) throw new Error("default case not ready");
    const { verdict, explanation } = d.verified.analysis;
    expect(verdict).toBe("SUPPRESS");

    const h1 = host.querySelector("h1.verdict-headline")!;
    expect(h1.textContent).toBe("Alarm can wait");
    expect(document.activeElement).toBe(h1);
    expect(host.querySelector(".verdict-reason")?.textContent).toBe(reasonLine(explanation).text);
    expect(host.querySelector(".verdict-label")?.textContent).toContain(DISPLAY_LABELS.SUPPRESS);
    expect(host.querySelector(".verdict-icon")?.getAttribute("aria-label")).toBe(t("guided.verdict.iconSuppress"));
    expect(log).not.toContain("wail");
    expect(log).toContain("stopAlarm");

    // Verdict and Reason_Line announced through the Live_Region (Req 16.3).
    await wait(ANNOUNCE_DELAY_MS + 20);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      t("guided.verdict.announce", { headline: "Alarm can wait", reason: reasonLine(explanation).text }),
    );

    // The headline holds alone, then the reasoning rows arrive in Explanation order.
    expect(host.querySelector(".reasoning")).toBeNull();
    await wait(STORY_TIMELINE.verdictHoldSec * 1000 + 100);
    expect(step()).toBe("reasoning");
    const rows = [...host.querySelectorAll(".reasoning-row")];
    expect(rows).toHaveLength(explanation.channelReports.length);
    const proofRows = rows.filter((r) => r.hasAttribute("data-proof"));
    expect(proofRows).toHaveLength(1);
    expect(proofRows[0]!.textContent).toContain(t("guided.reasoning.proofMarker"));
    expect(host.querySelector(".reasoning-rule")?.textContent).toContain(explanation.rule.id);
    // Focus stayed on the headline across the step change.
    expect(document.activeElement).toBe(h1);
  });

  it("reveals the experts' finding only on request, in a separate panel", async () => {
    await mount(atVerdict(null), []);
    const finding = t("guided.expert.false");
    expect(host.textContent).not.toContain(finding);
    const btn = buttonNamed(t("guided.expert.button"))!;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    act(() => btn.click());
    const panel = host.querySelector("aside.expert-reveal")!;
    expect(panel.textContent).toContain(finding);
    expect(panel.textContent).toContain(t("label.false"));
    expect(panel.textContent).toContain(t("guided.expert.agree"));
    expect(panel.closest(".verdict")).toBeNull();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
  });

  it("Check again stops sound and restarts the same case from the replay", async () => {
    const log: string[] = [];
    await mount(atVerdict(null), log);
    expect(t("guided.replay")).toBe("Check again");
    act(() => buttonNamed(t("guided.replay"))!.click());
    expect(log).toContain("stopAll");
    expect(step()).toBe("replay");
  });
});

describe("Verdict_Step on a chosen asystole recording (RETAIN)", () => {
  it("reads 'Alarm stays on' and plays the wail once", async () => {
    const log: string[] = [];
    await mount(atVerdict(asystoleId), log);
    expect(host.querySelector("h1.verdict-headline")?.textContent).toBe("Alarm stays on");
    expect(host.querySelector(".verdict-label")?.textContent).toContain(DISPLAY_LABELS.RETAIN);
    expect(log.filter((l) => l === "wail")).toHaveLength(1);
    expect(log).not.toContain("stopAlarm");
  });
});

describe("Toggletip (Req 6.1-6.4)", () => {
  it("opens on activation, describes its button, closes on Escape or outside press and returns focus", async () => {
    await mount(atVerdict(null), []);
    const btn = host.querySelector<HTMLButtonElement>(".verdict-label .toggletip-btn")!;
    expect(btn.getAttribute("aria-label")).toContain(DISPLAY_LABELS.SUPPRESS);
    expect(btn.getAttribute("aria-describedby")).toBeNull();

    act(() => btn.click());
    const id = btn.getAttribute("aria-describedby")!;
    const bubble = document.getElementById(id)!;
    expect(bubble.textContent).toContain(t("term.SUPPRESS.def"));

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.getElementById(id)).toBeNull();
    expect(document.activeElement).toBe(btn);

    act(() => btn.click());
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    act(() => {
      document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await wait(10);
    expect(document.activeElement).toBe(btn);

    // A second activation closes a pinned tip.
    act(() => btn.click());
    act(() => btn.click());
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });

  it("places the bubble inside the viewport and off an avoided element", () => {
    const viewport = { width: 1280, height: 720 };
    const size = { width: 300, height: 100 };
    // Near the right edge: clamped inside.
    const right = placeBubble({ left: 1250, right: 1274, top: 100, bottom: 124 }, size, viewport, []);
    expect(right.left + size.width).toBeLessThanOrEqual(viewport.width);
    // Below would cover the avoided headline: goes above.
    const anchor = { left: 100, right: 124, top: 300, bottom: 324 };
    const avoid = [{ left: 0, right: 800, top: 330, bottom: 420 }];
    const p = placeBubble(anchor, size, viewport, avoid);
    expect(p.top + size.height).toBeLessThanOrEqual(anchor.top);
  });
});
