// @vitest-environment jsdom
// Expert Mode keeps every haunted-ward capability reachable (guided-experience
// design "Testing Strategy": Expert_Mode reachability walk).
// **Validates: Requirements 15.2, 15.3, 15.4, 15.8**
//
// A fixed walk from the Guided_App's initial state through the one
// Expert_Mode_Control to each haunted-ward view and its controls, then back to
// the same story state. The App runs on the real session stores: fetch is served
// from public/ on disk (the committed manifest, records and benchmark.json), so
// every verdict shown comes from the real engine. Only canvas, Path2D and
// ResizeObserver are stubbed, because jsdom has none.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ShellAudio } from "../../App";
import { App } from "../../App";
import type { PossessionConfig } from "../../data/possessionTypes";
import { GRID_CONDITION } from "../../engine/index";
import { appReducer, initialState, SHELL_VIEWS, type AppAction, type AppState } from "../../state";
import { t } from "../../strings";
import { REPLAY_SPEEDS } from "../../ui/replay";
import { LAB_FAMILIES } from "../../ui/possessionConfig";
import { sessionCases } from "../caseStore";
import { PREFERRED_DEFAULT_ID } from "../caseVerifier";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The walk runs the real engine on real records; under full-suite load it can
// exceed Vitest's 5 s default. A longer timeout changes no assertion.
const WALK_TIMEOUT_MS = 30_000;

const PUBLIC_DIR = resolve(__dirname, "../../../public");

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
  // Relative app URLs ("./data/…", "./results/…") resolve to the committed files in public/.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input).replace(/^\.\//, "");
    if (!/^(data|results)\/[\w.-]+\.json$/.test(url)) return { ok: false, status: 404, json: async () => null };
    try {
      const text = await readFile(resolve(PUBLIC_DIR, url), "utf8");
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    } catch {
      return { ok: false, status: 404, json: async () => null };
    }
  }) as unknown as typeof fetch;
});

function silentAudio(log: string[] = []): ShellAudio {
  const audio = {
    status: "locked" as ShellAudio["status"],
    unlock: () =>
      Promise.resolve().then(() => {
        audio.status = "ready";
      }),
    setMuted: () => {},
    stopAll: () => log.push("stopAll"),
  };
  return audio;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const buttons = (scope: ParentNode = host) => [...scope.querySelectorAll("button")];
const buttonByText = (text: string, scope: ParentNode = host) =>
  buttons(scope).find((b) => b.textContent?.trim().includes(text));
const expertControl = () => host.querySelector<HTMLButtonElement>("button.expert-toggle");
const tab = (label: string) => {
  const nav = host.querySelector(`nav[aria-label="${t("nav.label")}"]`);
  return nav ? buttonByText(label, nav) : undefined;
};
const shellView = () => host.querySelector(".shell")?.getAttribute("data-view") ?? null;
const storyStep = () => host.querySelector(".guided")?.getAttribute("data-step") ?? null;
const headings = () => [...host.querySelectorAll("h1, h2, h3")].map((h) => h.textContent?.trim() ?? "");
const click = (el: HTMLElement | undefined | null, what: string) => {
  expect(el, `${what} is rendered`).toBeTruthy();
  act(() => el!.click());
};

/** Polls the rendered app until `cond` holds, flushing React and pending fetches. */
async function waitFor(cond: () => boolean, what: string, timeoutMs = 8000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

/** Lets the story's case-verification effect resolve from the (already settled) session cache. */
const flushStory = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const fault: PossessionConfig = {
  channel: "PLETH",
  family: "noise",
  startSec: GRID_CONDITION.startSec,
  strength: GRID_CONDITION.strength,
  seed: GRID_CONDITION.seed,
  ghost: { ...GRID_CONDITION.ghost },
};

/** A post-verdict story state with a Guided_Fault applied, for the return-to-story checks. */
function postVerdictState(storyCase: "default" | "arrest"): AppState {
  return {
    ...initialState,
    guided: {
      ...initialState.guided,
      step: "reasoning",
      phase: 2,
      storyCase,
      fault,
      expertReveal: true,
      caseStatus: "ready",
    },
  };
}

describe("Expert_Mode reachability walk (Req 15.2, 15.3, 15.8)", () => {
  it("reaches Ward, Possession Lab, Verification Grid and Horde from the initial state", async () => {
    act(() => root.render(<App audio={silentAudio()} />));
    expect(storyStep()).toBe("problem");
    expect(shellView()).toBeNull();

    // Through the Expert_Mode_Control only (Req 15.2).
    const control = expertControl();
    expect(control?.textContent).toContain(t("guided.expertMode"));
    expect(control?.getAttribute("aria-expanded")).toBe("false");
    click(control, "Expert_Mode_Control");
    await waitFor(() => shellView() === "ward", "Expert_Mode opens on the Ward");
    expect(expertControl()?.getAttribute("aria-expanded")).toBe("true");

    // Navigation: one tab per haunted-ward view.
    for (const v of SHELL_VIEWS) expect(tab(t(`nav.${v}`)), `tab ${v}`).toBeTruthy();

    // ── Ward: record picker over every manifest record, replay speeds ──
    const manifest = JSON.parse(await readFile(resolve(PUBLIC_DIR, "data/manifest.json"), "utf8")) as {
      records: { recordId: string }[];
    };
    await waitFor(() => host.querySelectorAll("button.picker-row").length > 0, "Ward record picker lists records");
    expect(headings()).toContain(t("picker.title"));
    expect(host.querySelectorAll("button.picker-row")).toHaveLength(manifest.records.length);
    expect(host.querySelector(`input[aria-label="${t("picker.search")}"]`)).not.toBeNull();
    const speedGroup = host.querySelector(`[role="group"][aria-label="${t("replay.speed")}"]`);
    expect(speedGroup, "replay speed group").not.toBeNull();
    expect(buttons(speedGroup!).map((b) => b.textContent)).toEqual(
      REPLAY_SPEEDS.map((s) => t("replay.speedValue", { speed: s })),
    );
    const toolbar = host.querySelector(`[role="toolbar"][aria-label="${t("replay.controls")}"]`)!;
    for (const k of ["replay.play", "replay.restart", "replay.skip"] as const) {
      expect(buttonByText(t(k), toolbar), k).toBeTruthy();
    }
    // Picking a record loads it on the monitor and enables the replay controls.
    const pick = buttons().find((b) => b.classList.contains("picker-row") && b.textContent?.includes("a142s"));
    click(pick, "record a142s in the picker");
    await waitFor(() => host.querySelector(".ward-bed-id")?.textContent === "a142s", "Ward shows the picked record");
    await waitFor(() => !buttonByText(t("replay.restart"), toolbar)?.disabled, "replay controls enabled");
    const sixX = buttonByText(t("replay.speedValue", { speed: 6 }), speedGroup!);
    click(sixX, "6× speed");
    expect(sixX!.getAttribute("aria-pressed")).toBe("true");

    // ── Possession Lab: naive-filter comparison and full possession parameters ──
    click(tab(t("nav.lab")), "Possession Lab tab");
    expect(shellView()).toBe("lab");
    expect(tab(t("nav.lab"))?.getAttribute("aria-current")).toBe("page");
    expect(headings()).toContain(t("lab.controls"));
    const matrix = host.querySelector("table.matrix");
    expect(matrix, "naive vs Banshee matrix").not.toBeNull();
    const rowHeads = [...matrix!.querySelectorAll('th[scope="row"]')].map((th) => th.textContent);
    expect(rowHeads).toEqual([t("lab.matrixNaive"), t("lab.matrixBanshee")]);
    // Both filters give an engine verdict on the clean and the possessed record.
    await waitFor(
      () => matrix!.querySelectorAll(".matrix-cell .verdict-banner[data-verdict]").length === 4,
      "naive and Banshee verdicts, clean and possessed",
    );
    const possess = host.querySelector("section.possess")!;
    expect(possess.querySelector("select"), "channel picker").not.toBeNull();
    const familyGroup = possess.querySelector('[role="group"]')!;
    expect(buttons(familyGroup).map((b) => b.textContent)).toEqual(
      LAB_FAMILIES.map((f) => t(`possession.${f}`)),
    );
    for (const k of ["lab.start", "lab.strength", "lab.rate", "lab.jitter"] as const) {
      const label = [...possess.querySelectorAll("label")].find((l) => l.textContent === t(k));
      expect(label, `${k} slider label`).toBeTruthy();
      const input = label!.htmlFor ? document.getElementById(label!.htmlFor) : null;
      expect((input as HTMLInputElement | null)?.type, `${k} slider`).toBe("range");
    }
    expect(buttonByText(t("lab.reroll"), possess), "seed reroll").toBeTruthy();
    // Ghost-pulse parameters unlock when the ghost family is chosen.
    click(buttonByText(t("possession.ghostPulse"), familyGroup), "ghost pulse family");
    expect(possess.querySelector<HTMLFieldSetElement>("fieldset.possess-ghost")?.disabled).toBe(false);

    // ── Verification Grid ──
    click(tab(t("nav.grid")), "Verification Grid tab");
    expect(shellView()).toBe("grid");
    await waitFor(() => headings().includes(t("grid.metricsTitle")), "grid metrics from benchmark.json");
    expect(headings()).toContain(t("grid.title"));
    expect(headings()).toContain(t("grid.stripsTitle"));
    expect(host.querySelector(`[role="grid"][aria-label="${t("grid.stripsLabel")}"]`)).not.toBeNull();

    // ── Unleash the Horde ──
    click(tab(t("nav.horde")), "Horde tab");
    expect(shellView()).toBe("horde");
    expect(headings()).toContain(t("horde.title"));

    // Disclaimer and attribution stay on every Expert_Mode view (Req 1.4).
    expect(host.querySelector(".footer")?.textContent).toContain(t("disclaimer.short"));

    // ── Close back to the story ──
    click(expertControl(), "Expert_Mode_Control (close)");
    expect(shellView()).toBeNull();
    expect(storyStep()).toBe("problem");
    expect(expertControl()?.getAttribute("aria-expanded")).toBe("false");
  }, WALK_TIMEOUT_MS);

  // Haunted-ward task 9.4 has not shipped the Horde view: App renders a
  // placeholder (title + intro). Not asserted until the real view exists.
  it.todo("Horde: run controls (Unleash, Stop, budget, seed) and live counters are reachable");
});

describe("Closing Expert_Mode restores the story (Req 15.4, 15.5)", () => {
  it("opens the Ward on the current Story_Case and returns to the same step and case", async () => {
    const log: string[] = [];
    act(() => root.render(<App audio={silentAudio(log)} initial={postVerdictState("default")} />));
    expect(storyStep()).toBe("reasoning");

    // After the verdict, Expert_Mode opens the Ward on the verified Story_Case.
    const verified = await sessionCases.defaultCase();
    expect(verified.status).toBe("ready");
    await flushStory();
    click(expertControl(), "Expert_Mode_Control");
    await waitFor(
      () => host.querySelector(".ward-bed-id")?.textContent === PREFERRED_DEFAULT_ID,
      "Ward shows the Story_Case record",
    );

    // Wander through every view and change haunted-ward state.
    click(tab(t("nav.lab")), "Lab tab");
    const familyGroup = host.querySelector('section.possess [role="group"]')!;
    click(buttonByText(t("possession.freeze"), familyGroup), "freeze family");
    click(tab(t("nav.grid")), "Grid tab");
    click(tab(t("nav.horde")), "Horde tab");
    click(tab(t("nav.ward")), "Ward tab");

    click(expertControl(), "Expert_Mode_Control (close)");
    expect(storyStep()).toBe("reasoning");
    expect(log.filter((l) => l === "stopAll").length).toBeGreaterThanOrEqual(2);
    await flushStory();

    // Reopening still lands on the same Story_Case: the case survived the round trip.
    click(expertControl(), "Expert_Mode_Control (reopen)");
    await waitFor(
      () => host.querySelector(".ward-bed-id")?.textContent === PREFERRED_DEFAULT_ID,
      "Ward shows the same Story_Case record",
    );
  }, WALK_TIMEOUT_MS);

  it("keeps the arrest Story_Case across Expert_Mode", async () => {
    // The Real_Arrest_Case the engine verifies this session (same session cache the App uses).
    const arrest = await sessionCases.arrestCase();
    expect(arrest.status).toBe("ready");
    const arrestId = arrest.status === "ready" ? arrest.verified.record.recordId : "";
    expect(arrestId).not.toBe(PREFERRED_DEFAULT_ID);

    act(() => root.render(<App audio={silentAudio()} initial={postVerdictState("arrest")} />));
    await flushStory();
    click(expertControl(), "Expert_Mode_Control");
    await waitFor(() => host.querySelector(".ward-bed-id")?.textContent === arrestId, "Ward shows the arrest case");
    click(expertControl(), "Expert_Mode_Control (close)");
    expect(storyStep()).toBe("reasoning");
    // The story is still on the arrest case after the return, not the default one.
    await flushStory();
    click(expertControl(), "Expert_Mode_Control (reopen)");
    await waitFor(() => host.querySelector(".ward-bed-id")?.textContent === arrestId, "Ward shows the arrest case again");
  }, WALK_TIMEOUT_MS);

  it("restores the exact story state (step, phase, case, fault, reveal) after any Expert_Mode walk", () => {
    // The same action sequence the App dispatches during the DOM walk above.
    const start = postVerdictState("arrest");
    const walk: AppAction[] = [
      { type: "openExpert", view: "ward", recordId: "a142s", autoplay: false },
      { type: "replay/speed", speed: 6 },
      { type: "selectRecord", id: "a103l", autoplay: true },
      { type: "setView", view: "lab" },
      { type: "possession/family", family: "freeze" },
      { type: "possession/strength", value: 0.5 },
      { type: "setView", view: "grid" },
      { type: "setView", view: "horde" },
      { type: "closeExpert" },
    ];
    const end = walk.reduce(appReducer, start);
    expect(end.view).toBe("guided");
    expect(end.guided).toEqual(start.guided);
    expect(end.guidedReturn).toBeNull();
  }, WALK_TIMEOUT_MS);
});
