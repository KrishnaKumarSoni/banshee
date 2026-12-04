// @vitest-environment jsdom
// Investigation pacing, Annotation overlay and canvas text alternative
// (guided-experience Req 3.5, 7.2-7.7, 7.9, 16.8). Uses the real a279l record
// through the answer-blind adapter.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyse, type Analysis } from "../../data/analysis";
import { decode, type ProcessedRecord } from "../../engine/index";
import { Annotations } from "../Annotations";
import { annotationsFor, channelEvidence } from "../annotationModel";
import { canvasAlt } from "../GuidedStory";
import { summaryAnnotation } from "../plainText";
import { STORY_TIMELINE } from "../storyTimeline";
import { InvestigationStep, investigationSchedule } from "../steps/InvestigationStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const record = decode(
  JSON.parse(readFileSync(resolve(process.cwd(), "public/data/a279l.json"), "utf8")),
) as ProcessedRecord;
const analysis = analyse(record) as Analysis;
const evidence = channelEvidence(record, analysis.explanation, analysis.beats);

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
  vi.useRealTimers();
});

describe("investigationSchedule (Req 3.5)", () => {
  it("spaces results 0.3-2.0 s apart and ends at the phaseStart verdict time", () => {
    for (const n of [1, 2, 3, 4, 6]) {
      const { resultAt, doneAt } = investigationSchedule(STORY_TIMELINE, n);
      expect(resultAt).toHaveLength(n);
      expect(resultAt[0]).toBe(0);
      const times = [...resultAt, doneAt];
      for (let i = 1; i < times.length; i++) {
        expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(0.3);
        expect(times[i]! - times[i - 1]!).toBeLessThanOrEqual(2.0);
      }
      expect(STORY_TIMELINE.replaySec + STORY_TIMELINE.alarmSec + doneAt).toBeLessThanOrEqual(16.0);
    }
  });
});

describe("InvestigationStep", () => {
  it("reveals each sensor in Explanation order on the timeline, then advances once", () => {
    vi.useFakeTimers();
    const phases: number[] = [];
    const onDone = vi.fn();
    let phase = 0;
    const render = () =>
      root.render(
        <InvestigationStep
          evidence={evidence}
          explanation={analysis.explanation}
          phase={phase}
          onPhase={(p) => {
            phases.push(p);
            phase = p;
            render();
          }}
          onDone={onDone}
        />,
      );
    act(render);
    const items = () => [...host.querySelectorAll(".sensor-item")].map((li) => li.getAttribute("data-state"));
    expect(items()).toEqual(["current", "pending", "pending"]);
    const { resultAt, doneAt } = investigationSchedule(STORY_TIMELINE, evidence.length);
    act(() => vi.advanceTimersByTime(resultAt[1]! * 1000));
    expect(items()).toEqual(["done", "current", "pending"]);
    act(() => vi.advanceTimersByTime((doneAt - resultAt[1]!) * 1000 - 1));
    expect(items()).toEqual(["done", "done", "current"]);
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(phases).toEqual([1, 2]);
    expect(onDone).toHaveBeenCalledTimes(1);
    // Every status has a shape icon and a text status, not colour alone.
    expect(host.querySelectorAll(".sensor-icon")).toHaveLength(evidence.length);
    expect(host.textContent).toContain("proof of heartbeat");
  });
});

describe("Annotations overlay (Req 7.2-7.7, 7.9)", () => {
  it("draws every Annotation of a stage as text plus a shape, at most 3", () => {
    // jsdom has no layout; give the overlay a size.
    const rect = { width: 1600, height: 700, top: 0, left: 0, right: 1600, bottom: 700, x: 0, y: 0, toJSON() {} };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect as DOMRect);
    const ecg = evidence[0]!;
    const anns = annotationsFor({ step: "investigation", channel: ecg.report.name }, evidence, analysis.explanation);
    act(() => root.render(<Annotations channels={record.channels} annotations={anns} activeChannel={ecg.report.name} />));
    spy.mockRestore();
    const texts = [...host.querySelectorAll(".ann")].map((e) => e.textContent);
    expect(texts).toEqual(anns.map((a) => a.text));
    expect(texts.length).toBeLessThanOrEqual(3);
    expect(texts).toContain(summaryAnnotation(ecg.report));
    // Shapes: label bar, marker diamond on a dashed line, Onset line.
    expect(host.querySelector(".ann-label")).not.toBeNull();
    expect(host.querySelector(".ann-marker-head, .ann-span")).not.toBeNull();
    expect(host.querySelector(".ann-vline-onset")).not.toBeNull();
    expect(host.querySelector(".ann-row-active")).not.toBeNull();
    expect(host.querySelector(".ann-layer")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("canvasAlt (Req 16.8)", () => {
  it("lists each questioned sensor's summary and only the name of the rest", () => {
    const none = canvasAlt(evidence, analysis.explanation, -1);
    const all = canvasAlt(evidence, analysis.explanation, evidence.length - 1);
    for (const ev of evidence) {
      expect(none).not.toContain(summaryAnnotation(ev.report));
      expect(all).toContain(summaryAnnotation(ev.report));
    }
  });
});
