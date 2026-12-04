// @vitest-environment jsdom
// Possession_Lab render smoke test (Req 7.3, 7.5, 7.6, 10.4).
// jsdom + react-dom/client + act; no testing-library. Canvas, Path2D and
// ResizeObserver are stubbed (jsdom has none); audio is a counting stand-in.

import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { analyse, analysePossessed, bannerText, clearAnalysisCache } from "../data/analysis";
import type { DataStore } from "../data/dataStore";
import type { Manifest } from "../data/manifest";
import { SAMPLES_PER_CHANNEL, type ProcessedRecord } from "../engine/index";
import { appReducer, initialState, type AppAction, type AppState } from "../state";
import { t } from "../strings";
import { shouldWailLab } from "../ui/labGate";
import { toPossessionConfig, type LabPossession } from "../ui/possessionConfig";
import { PossessionLab, type LabAudio } from "../views/PossessionLab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // A 2D context that accepts every call and assignment.
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => (prop === "measureText" ? () => ({ width: 10 }) : () => {}),
      set: () => true,
    },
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

// Synthetic true asystole: flat ECG, flat ABP. A perfectly periodic ghost
// pulse on ABP gives the naive filter beats; Banshee's trust checks refuse it.
const flat = (v: number) => new Float64Array(SAMPLES_PER_CHANNEL).fill(v);
const record: ProcessedRecord = {
  recordId: "syn01",
  label: true,
  split: "dev",
  fs: 125,
  channels: [
    { name: "II", role: "ECG", samples: flat(0) },
    { name: "ABP", role: "ABP", samples: flat(80) },
  ],
};
const manifest: Manifest = {
  generatedWith: "test",
  records: [
    {
      recordId: "syn01",
      label: true,
      split: "dev",
      channels: [
        { name: "II", role: "ECG" },
        { name: "ABP", role: "ABP" },
      ],
    },
  ],
  counts: { trueDev: 1, falseDev: 0, trueTest: 0, falseTest: 0 },
};
const ghost: LabPossession = {
  channel: "ABP",
  family: "ghostPulse",
  startSec: 0,
  strength: 1,
  ghost: { rateBpm: 72, jitter: 0 },
  seed: 13,
};

let container: HTMLDivElement;
let root: Root;
let dispatchRef: (a: AppAction) => void = () => {};

function Harness({ initial, audio, store }: { initial: AppState; audio: LabAudio; store: DataStore }) {
  const [state, dispatch] = useReducer(appReducer, initial);
  dispatchRef = dispatch;
  return (
    <PossessionLab
      selectedRecordId={state.selectedRecordId}
      possession={state.possession}
      dispatch={dispatch}
      audio={audio}
      store={store}
    />
  );
}

const flush = () => act(async () => {});

beforeEach(() => {
  clearAnalysisCache();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("PossessionLab", () => {
  it("shows the 2×2 engine verdicts, the possessed witness, the headline and wails once", async () => {
    const audio = { stopAll: vi.fn(), playWail: vi.fn() };
    const store: DataStore = { loadManifest: async () => manifest, loadRecord: async () => record };
    const initial: AppState = { ...initialState, view: "lab", selectedRecordId: "syn01", possession: ghost };

    await act(async () => root.render(<Harness initial={initial} audio={audio} store={store} />));
    await flush();

    // Expected values straight from the engine adapter.
    const clean = analyse(record);
    const poss = analysePossessed(record, toPossessionConfig(ghost)!);
    if (!clean.ok || !poss.ok) throw new Error("engine error on synthetic record");
    const want = [clean.naive.verdict, poss.naive.verdict, clean.verdict, poss.verdict].map(bannerText);
    const cells = [...container.querySelectorAll(".matrix-cell")];
    expect(cells).toHaveLength(4);
    expect(cells.map((c) => c.querySelector(".verdict-label")?.textContent)).toEqual(want);

    // This scenario is the scene 3 moment: naive SUPPRESS, Banshee RETAIN on a true asystole.
    expect(shouldWailLab(true, poss.naive.verdict, poss.verdict)).toBe(true);
    const headline = container.querySelector(".lab-headline");
    expect(headline?.textContent).toContain(t("lab.headline"));
    expect(container.querySelector('.ward-edge[data-edge="retain"]')).not.toBeNull();
    expect(audio.playWail).toHaveBeenCalledTimes(1);

    // Possessed channel's Witness_Card from the possessed Explanation.
    const card = container.querySelector(".witness-card.is-possessed");
    expect(card?.querySelector(".witness-name")?.textContent).toBe("ABP");
    const report = poss.explanation.channelReports.find((r) => r.name === "ABP")!;
    expect(report.failedCheck).not.toBeNull();
    expect(card?.textContent).toContain(t(`check.${report.failedCheck as 1}`));

    // Label shown with the verdicts.
    expect(container.querySelector(".case-label")?.textContent).toBe(t("label.expertTrue"));
    expect(container.textContent ?? "").not.toMatch(/false alarm|\bsafe\b|\bproven\b/i);

    // A parameter change that keeps the headline state does not wail again.
    await act(async () => dispatchRef({ type: "possession/rate", bpm: 80 }));
    await flush();
    expect(container.querySelector(".lab-headline")).not.toBeNull();
    expect(audio.playWail).toHaveBeenCalledTimes(1);

    // A new possession family is a new reveal (scene 3 step 2): it wails again
    // exactly when the headline state holds for it.
    const noiseCfg = toPossessionConfig({ ...ghost, ghost: { ...ghost.ghost, rateBpm: 80 }, family: "noise" })!;
    const noisePoss = analysePossessed(record, noiseCfg);
    const noiseHeadline = noisePoss.ok && shouldWailLab(true, noisePoss.naive.verdict, noisePoss.verdict);
    await act(async () => dispatchRef({ type: "possession/family", family: "noise" }));
    await flush();
    expect(container.querySelector(".lab-headline") !== null).toBe(noiseHeadline);
    expect(audio.playWail).toHaveBeenCalledTimes(noiseHeadline ? 2 : 1);

    // Leaving the view silences it.
    const stops = audio.stopAll.mock.calls.length;
    act(() => root.unmount());
    expect(audio.stopAll.mock.calls.length).toBeGreaterThan(stops);
    root = createRoot(container);
  });

  it("shows a load error without any verdict banner or expert label", async () => {
    const audio = { stopAll: vi.fn(), playWail: vi.fn() };
    const store: DataStore = {
      loadManifest: async () => manifest,
      loadRecord: async (id) => {
        throw Object.assign(new Error("boom"), { id, reason: "HTTP 404" });
      },
    };
    const initial: AppState = { ...initialState, view: "lab", selectedRecordId: "syn01", possession: ghost };

    await act(async () => root.render(<Harness initial={initial} audio={audio} store={store} />));
    await flush();

    expect(container.textContent).toContain(t("error.record", { id: "syn01", reason: "HTTP 404" }));
    expect(container.querySelector(".verdict-banner")).toBeNull();
    expect(container.querySelector(".lab-headline")).toBeNull();
    expect(container.querySelector(".case-label")).toBeNull();
    expect(audio.playWail).not.toHaveBeenCalled();
  });
});
