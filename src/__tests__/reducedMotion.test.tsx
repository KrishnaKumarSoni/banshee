// @vitest-environment jsdom
// Reduced_Motion handling (Req 4.9, 7.4, 13.5) and the Ward's SUPPRESS alarm-tone stop.
// jsdom + react-dom/client + act; matchMedia, canvas, Path2D and ResizeObserver are stubbed.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MonitorCanvas } from "../components/MonitorCanvas";
import { analyse, clearAnalysisCache } from "../data/analysis";
import type { DataStore } from "../data/dataStore";
import { parseManifest, type Manifest } from "../data/manifest";
import { decode } from "../engine/codec";
import { SAMPLES_PER_CHANNEL, type ProcessedRecord } from "../engine/index";
import { appReducer, initialState, type AppAction, type AppState } from "../state";
import type { LabPossession } from "../ui/possessionConfig";
import { REDUCED_MOTION_QUERY, useReducedMotion } from "../ui/useReducedMotion";
import { PossessionLab } from "../views/PossessionLab";
import { WardView, type WardAudio } from "../views/WardView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── matchMedia mock: one controllable prefers-reduced-motion query ──
let reduced = false;
const listeners = new Set<() => void>();
function setReduced(v: boolean): void {
  reduced = v;
  for (const l of [...listeners]) l();
}

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === REDUCED_MOTION_QUERY && reduced;
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    addListener: (l: () => void) => listeners.add(l),
    removeListener: (l: () => void) => listeners.delete(l),
    dispatchEvent: () => true,
  })) as unknown as typeof window.matchMedia;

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

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  clearAnalysisCache();
  reduced = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () => act(async () => {});

// ── Fixtures ──
const flat = (v: number) => new Float64Array(SAMPLES_PER_CHANNEL).fill(v);
const synthetic: ProcessedRecord = {
  recordId: "syn01",
  label: true,
  split: "dev",
  fs: 125,
  channels: [
    { name: "II", role: "ECG", samples: flat(0) },
    { name: "ABP", role: "ABP", samples: flat(80) },
  ],
};
const synManifest: Manifest = {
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

const dataDir = resolve(__dirname, "../../public/data");
const realManifest = (): Manifest => parseManifest(JSON.parse(readFileSync(resolve(dataDir, "manifest.json"), "utf8")));
const realRecord = (id: string): ProcessedRecord => decode(JSON.parse(readFileSync(resolve(dataDir, `${id}.json`), "utf8")));

// ── Tests ──
describe("useReducedMotion", () => {
  it("returns the matchMedia value and follows changes", () => {
    function Probe() {
      return <span>{useReducedMotion() ? "reduced" : "full"}</span>;
    }
    reduced = true;
    act(() => root.render(<Probe />));
    expect(host.textContent).toBe("reduced");
    act(() => setReduced(false));
    expect(host.textContent).toBe("full");
    act(() => setReduced(true));
    expect(host.textContent).toBe("reduced");
  });
});

describe("Reduced_Motion: no glitch, pulse or animation classes", () => {
  it("MonitorCanvas glitches the possessed segment only when motion is allowed", () => {
    const render = () =>
      act(() =>
        root.render(
          <MonitorCanvas
            record={synthetic}
            beats={{}}
            playing={false}
            speed={1}
            cursorOverride={30}
            possessed={{ channel: "ABP", startSec: 15 }}
          />,
        ),
      );
    render();
    const mon = () => host.querySelector<HTMLElement>(".monitor")!;
    expect(mon().dataset.glitch).toBe("on");
    expect(mon().classList.contains("monitor--glitch")).toBe(true);
    act(() => setReduced(true));
    expect(mon().dataset.glitch).toBe("off");
    expect(mon().classList.contains("monitor--glitch")).toBe(false);
  });

  it("the Lab shows its headline and red edge statically", async () => {
    const audio = { stopAll: vi.fn(), playWail: vi.fn() };
    const store: DataStore = { loadManifest: async () => synManifest, loadRecord: async () => synthetic };
    const initial: AppState = { ...initialState, view: "lab", selectedRecordId: "syn01", possession: ghost };
    function Harness() {
      const [state, dispatch] = useReducer(appReducer, initial);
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
    reduced = true;
    await act(async () => root.render(<Harness />));
    await flush();
    expect(host.querySelector(".lab-headline")).not.toBeNull();
    expect(host.querySelector('.ward-edge[data-edge="retain"]')).not.toBeNull();
    expect(host.querySelector(".is-pulsing, .is-revealing, .monitor--glitch, [data-glitch='on']")).toBeNull();

    act(() => setReduced(false));
    expect(host.querySelector(".ward-edge.is-pulsing")).not.toBeNull();
    expect(host.querySelector(".lab-headline.is-revealing")).not.toBeNull();
    expect(host.querySelector(".monitor[data-glitch='on']")).not.toBeNull();
  });
});

describe("Ward_View verdict effects", () => {
  let dispatchRef: (a: AppAction) => void = () => {};
  const manifest = realManifest();

  async function skipToVerdict(id: string, audio: WardAudio) {
    const rec = realRecord(id);
    const store: DataStore = { loadManifest: async () => manifest, loadRecord: async () => rec };
    const initial: AppState = { ...initialState, view: "ward", selectedRecordId: id };
    function Harness() {
      const [state, dispatch] = useReducer(appReducer, initial);
      dispatchRef = dispatch;
      return (
        <WardView
          selectedRecordId={state.selectedRecordId}
          replay={state.replay}
          dispatch={dispatch}
          audio={audio}
          store={store}
        />
      );
    }
    await act(async () => root.render(<Harness />));
    await flush();
    const result = analyse(rec);
    if (!result.ok) throw new Error(result.message);
    await act(async () => dispatchRef({ type: "replay/skip", count: result.explanation.channelReports.length }));
    await flush();
    return result.verdict;
  }

  const mkAudio = () => ({ stopAll: vi.fn(), playAlarmTone: vi.fn(), stopAlarmTone: vi.fn(), playWail: vi.fn() });

  it("RETAIN under Reduced_Motion: static red edge, no flash, static Banshee pose; the wail plays", async () => {
    reduced = true;
    const audio = mkAudio();
    expect(await skipToVerdict("a776s", audio)).toBe("RETAIN");
    expect(host.querySelector('.ward-edge[data-edge="retain"]')).not.toBeNull();
    expect(host.querySelector(".alarm-indicator")).not.toBeNull();
    expect(host.querySelector(".is-pulsing, .is-flashing, .banshee--animated")).toBeNull();
    expect(host.querySelector(".banshee--static")?.getAttribute("data-pose")).toBe("rise");
    expect(audio.playAlarmTone).toHaveBeenCalledTimes(1);
    expect(audio.playWail).toHaveBeenCalledTimes(1);
    expect(audio.stopAlarmTone).not.toHaveBeenCalled();
  });

  it("SUPPRESS stops the repeating alarm tone and does not wail", async () => {
    const audio = mkAudio();
    expect(await skipToVerdict("a104s", audio)).toBe("SUPPRESS");
    expect(audio.playAlarmTone).toHaveBeenCalledTimes(1);
    expect(audio.stopAlarmTone).toHaveBeenCalledTimes(1);
    expect(audio.playWail).not.toHaveBeenCalled();
    expect(audio.playAlarmTone.mock.invocationCallOrder[0]!).toBeLessThan(audio.stopAlarmTone.mock.invocationCallOrder[0]!);
  });
});
