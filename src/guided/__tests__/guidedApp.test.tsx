// @vitest-environment jsdom
// Guided landing, Problem_Step and Expert_Mode wiring (guided-experience
// Req 1.1-1.6, 2.5, 15.1, 15.2, 15.4, 15.7, 16.6, 19.4, 21.5).
// jsdom + react-dom/client + act; the case store and audio are stand-ins, the
// manifest/statistic path uses the real problemStatistic template.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ShellAudio } from "../../App";
import { App } from "../../App";
import type { Manifest } from "../../data/manifest";
import { t } from "../../strings";
import type { CaseOutcome, CaseStore } from "../caseStore";
import { problemStatistic } from "../plainText";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // Expert_Mode renders the real Ward/Grid; jsdom has no canvas, Path2D or ResizeObserver.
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
  // No network in tests: the real views' own fetches fail and show their error states.
  globalThis.fetch = (() => Promise.reject(new Error("offline"))) as typeof fetch;
});
const manifest: Manifest = {
  generatedWith: "test",
  counts: { trueDev: 1, falseDev: 2, trueTest: 0, falseTest: 0 },
  records: [
    { recordId: "x1", label: false, split: "dev", channels: [] },
    { recordId: "x2", label: false, split: "dev", channels: [] },
    { recordId: "x3", label: true, split: "dev", channels: [] },
  ],
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function fakeCases(outcome: Promise<CaseOutcome>): CaseStore {
  return {
    manifest: () => Promise.resolve(manifest),
    defaultCase: () => outcome,
    recordCase: () => outcome,
    firstAsystoleCase: () => Promise.resolve({ status: "unavailable", manifest }),
  };
}

function fakeAudio(log: string[]): ShellAudio {
  const audio = {
    status: "locked" as ShellAudio["status"],
    unlock: () => {
      log.push("unlock");
      return Promise.resolve().then(() => {
        audio.status = "ready";
      });
    },
    setMuted: (m: boolean) => log.push(`muted:${m}`),
    stopAll: () => log.push("stopAll"),
  };
  return audio;
}

// A minimal ready outcome; the story steps after Problem are placeholders in this task.
const readyOutcome = {
  status: "ready",
  manifest,
  verified: { ok: true, record: { recordId: "x1", channels: [] }, analysis: {} },
} as unknown as CaseOutcome;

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

const flush = () => act(async () => {});
const button = (text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;

describe("Problem_Step (Req 1.1, 1.2, 1.6)", () => {
  it("lands on the story with wordmark, statistic sentence, disabled Play with a reason, footer and Expert Mode", async () => {
    const pending = deferred<CaseOutcome>();
    act(() => root.render(<App audio={fakeAudio([])} cases={fakeCases(pending.promise)} />));
    await flush();
    const text = host.textContent ?? "";
    expect(text).toContain(t("brand.wordmark"));
    expect(text).toContain(problemStatistic(manifest).text);
    expect(text).toContain("2 of 3");
    const play = button(t("guided.play"))!;
    expect(play.disabled).toBe(true);
    expect(text).toContain(t("guided.verifying"));
    expect(text).toContain(t("guided.playDisabledReason"));
    expect(host.querySelector(".footer")?.textContent).toContain(t("disclaimer.short"));
    const expert = button(t("guided.expertMode"))!;
    expect(expert.getAttribute("aria-expanded")).toBe("false");
    // Exactly one primary control on the Problem_Step. The only other button is the
    // Recording_Picker's secondary "Random recording" (Amendment A2.3).
    expect(host.querySelectorAll(".problem .btn-play")).toHaveLength(1);
    const others = [...host.querySelectorAll(".problem button:not(.btn-play)")].map((b) => b.textContent?.trim());
    expect(others).toEqual([t("guided.picker.random")]);
    expect(text).toContain(t("mute.on"));
  });

  it("enables Play when verified; Play unlocks audio in the gesture and starts the replay", async () => {
    const log: string[] = [];
    act(() => root.render(<App audio={fakeAudio(log)} cases={fakeCases(Promise.resolve(readyOutcome))} />));
    await flush();
    const play = button(t("guided.play"))!;
    expect(play.disabled).toBe(false);
    expect(document.activeElement).toBe(play);
    log.length = 0;
    act(() => play.click());
    expect(log[0]).toBe("unlock");
    expect(host.querySelector(".guided")?.getAttribute("data-step")).toBe("replay");
  });

  it("shows the unavailable message and keeps Expert Mode usable (Req 2.5)", async () => {
    act(() =>
      root.render(<App audio={fakeAudio([])} cases={fakeCases(Promise.resolve({ status: "unavailable", manifest }))} />),
    );
    await flush();
    expect(host.textContent).toContain(t("guided.unavailable.default"));
    expect(button(t("guided.play"))!.disabled).toBe(true);
    expect(button(t("guided.expertMode"))!.disabled).toBe(false);
  });

  it("names what failed to load (Req 21.5)", async () => {
    const outcome: CaseOutcome = { status: "error", kind: "manifest", reason: "HTTP 404" };
    act(() => root.render(<App audio={fakeAudio([])} cases={fakeCases(Promise.resolve(outcome))} />));
    await flush();
    expect(host.textContent).toContain(t("guided.error.manifest", { reason: "HTTP 404" }));
  });
});

describe("Expert_Mode (Req 15.1, 15.2, 15.4, 15.7)", () => {
  it("opens the haunted-ward shell and closes back to the same story step", async () => {
    const log: string[] = [];
    act(() => root.render(<App audio={fakeAudio(log)} cases={fakeCases(Promise.resolve(readyOutcome))} />));
    await flush();
    act(() => button(t("guided.play"))!.click());
    act(() => button(t("guided.expertMode"))!.click());
    await flush();
    const shell = host.querySelector(".shell");
    expect(shell?.getAttribute("data-view")).toBe("ward");
    expect(host.querySelector("nav.tabs")).not.toBeNull();
    const control = button(t("guided.expertMode"))!;
    expect(control.getAttribute("aria-expanded")).toBe("true");
    expect(control.textContent).toContain(t("guided.expertMode.close"));
    expect(host.querySelector(".footer")).not.toBeNull();
    act(() => control.click());
    await flush();
    expect(host.querySelector(".guided")?.getAttribute("data-step")).toBe("replay");
    expect(log.filter((l) => l === "stopAll").length).toBeGreaterThanOrEqual(2);
  });

  it("M toggles mute on the story and shows the state as text (Req 16.6)", async () => {
    act(() => root.render(<App audio={fakeAudio([])} cases={fakeCases(Promise.resolve(readyOutcome))} />));
    await flush();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "m" }));
    });
    expect(host.textContent).toContain(t("mute.muted"));
  });

  it("4 opens the Verification Grid in Expert_Mode", async () => {
    act(() => root.render(<App audio={fakeAudio([])} cases={fakeCases(Promise.resolve(readyOutcome))} />));
    await flush();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "4" }));
    });
    await flush();
    expect(host.querySelector(".shell")?.getAttribute("data-view")).toBe("grid");
  });
});
