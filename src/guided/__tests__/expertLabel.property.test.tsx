// @vitest-environment jsdom
// Feature: guided-experience, Property 5: Expert label is invisible before the verdict
// For all Selected_Records and all states before "What did the experts say?" is
// activated (landing/provenance, replay phases, investigation phases, verdict and
// reasoning screens), the rendered DOM (text, accessible names, titles, alt,
// descriptions, open Term_Definitions) contains none of the Expert_Label phrases,
// and is identical whatever the record's manifest Label and Split are.
// The landing Problem_Statistic is aggregate dataset copy: it is allowed, but must
// be identical whatever this record's Label is.
// **Validates: Requirements 12.1, 12.6**
//
// Cost: each real record is analysed once with the real engine; the cached
// analysis is reused while fast-check permutes Labels and Splits across the
// manifest (counts preserved, so the aggregate statistic is fixed) and forces
// this record's Label and Split to arbitrary values.

import fc from "fast-check";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import { analyse, type Analysis } from "../../data/analysis";
import type { Manifest } from "../../data/manifest";
import type { ProcessedRecord, Split } from "../../engine/index";
import { initialGuided, type GuidedState } from "../../state";
import { t, type StringKey } from "../../strings";
import type { CaseOutcome, CaseStore } from "../caseStore";
import { GuidedStory, type GuidedAudio } from "../GuidedStory";
import { ANNOUNCE_DELAY_MS } from "../LiveRegion";
import { problemStatistic } from "../plainText";
import { ExpertRevealPanel } from "../steps/ExpertReveal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NUM_RUNS = 100;

/** Fixed real records: SUPPRESS on PLETH and on ABP, RETAIN on a true and on a not-asystole label. */
const RECORD_IDS = ["a279l", "a142s", "a105l", "a287l"] as const;

// ── Expert_Label scanner ─────────────────────────────────────────────────

const LABEL_STRING_KEYS: StringKey[] = [
  "guided.expert.false",
  "guided.expert.true",
  "guided.expert.agree",
  "guided.expert.disagree",
  "guided.expert.title",
  "label.true",
  "label.false",
  "label.expertTrue",
  "label.expertFalse",
];

const LABEL_PATTERNS: RegExp[] = [
  /\bexperts?\s+(judged|found|said|who reviewed|reviewed)\b/i,
  /\b(true|false|real)\s+alarms?\b/i,
  /\b(true|not)\s+asystole\b/i,
  /\b(dev|test)\b/i,
  /\b(true|false)\b/i,
];

function labelOffence(text: string): string | null {
  const norm = text.replace(/\s+/g, " ");
  for (const key of LABEL_STRING_KEYS) {
    const s = t(key);
    if (norm.toLowerCase().includes(s.toLowerCase())) return `string ${key}`;
  }
  for (const re of LABEL_PATTERNS) {
    const m = re.exec(norm);
    if (m) return m[0];
  }
  return null;
}

const VISIBLE_ATTRS = ["aria-label", "title", "alt", "placeholder", "aria-valuetext", "aria-roledescription", "aria-description"];
const REF_ATTRS = ["aria-describedby", "aria-labelledby"];
/** Aggregate dataset copy, checked separately (allowed, but label-independent). */
const STATISTIC_SELECTOR = ".problem-sentence";

function visibleTexts(root: Element): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (parent && parent.closest("script, style") !== null) continue;
    if (parent && parent.closest(STATISTIC_SELECTOR) !== null) continue;
    const text = n.textContent ?? "";
    if (text.trim()) out.push({ where: `text in <${parent?.tagName.toLowerCase() ?? "?"}>`, text });
  }
  for (const el of [root, ...root.querySelectorAll("*")]) {
    const tag = el.tagName.toLowerCase();
    for (const a of VISIBLE_ATTRS) {
      const v = el.getAttribute(a);
      if (v) out.push({ where: `${a} on <${tag}>`, text: v });
    }
    for (const a of REF_ATTRS) {
      for (const id of (el.getAttribute(a) ?? "").split(/\s+/).filter(Boolean)) {
        const target = doc.getElementById(id);
        if (target?.textContent && target.closest(STATISTIC_SELECTOR) === null) {
          out.push({ where: `${a}=#${id} on <${tag}>`, text: target.textContent });
        }
      }
    }
    if (el instanceof HTMLInputElement && el.value) out.push({ where: `value on <input>`, text: el.value });
  }
  return out;
}

function scan(root: Element): string[] {
  return visibleTexts(root).flatMap(({ where, text }) => {
    const o = labelOffence(text);
    return o ? [`${where}: "${o}" in "${text.slice(0, 120)}"`] : [];
  });
}

/**
 * The live-timing line (task 6.4) carries a measured duration: normalise its digits only.
 * React's client `useId` values (":r2df:") come from a global counter that grows with
 * every mount, so they are renumbered by order of first appearance.
 */
function normalise(html: string): string {
  const ids = new Map<string, string>();
  return html
    .replace(/(Analysed in your browser in )[\d.,\s]+(ms)/g, "$1N $2")
    .replace(/:r[0-9a-z]+:|«r[0-9a-z]+»/g, (id) => {
      if (!ids.has(id)) ids.set(id, `:id${ids.size}:`);
      return ids.get(id)!;
    });
}

/** Null when equal, else the two fragments around the first differing character. */
function firstDifference(a: string, b: string): { got: string; want: string } | null {
  if (a === b) return null;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 120);
  return { got: a.slice(from, i + 120), want: b.slice(from, i + 120) };
}

// ── Real data, analysed once ─────────────────────────────────────────────

const manifest: Manifest = loadManifest();
const records = new Map<string, ProcessedRecord>();
const analyses = new Map<string, Analysis>();
const STATISTIC_TEXT = problemStatistic(manifest).text;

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
  for (const id of RECORD_IDS) {
    const rec = loadRecord(id);
    const a = analyse(rec);
    if (!a.ok) throw new Error(`engine failed on ${id}`);
    records.set(id, rec);
    analyses.set(id, a);
  }
}, 120_000);

/** A store that serves one record, with the given manifest and the cached clean analysis. */
function storeFor(rec: ProcessedRecord, m: Manifest): CaseStore {
  const outcome: CaseOutcome = {
    status: "ready",
    manifest: m,
    verified: { ok: true, record: rec, analysis: analyses.get(rec.recordId)! },
  };
  return {
    manifest: () => Promise.resolve(m),
    defaultCase: () => Promise.resolve(outcome),
    recordCase: () => Promise.resolve(outcome),
    firstAsystoleCase: () => Promise.resolve(outcome),
  };
}

/** The record as the app would load it under manifest `m`: same samples, Label and Split from `m`. */
function relabelled(id: string, m: Manifest): ProcessedRecord {
  const entry = m.records.find((r) => r.recordId === id)!;
  return { ...records.get(id)!, label: entry.label, split: entry.split };
}

// ── Pre-reveal states ────────────────────────────────────────────────────

function preRevealStates(rec: string, channelCount: number): { name: string; guided: GuidedState }[] {
  // caseId is the record itself: every record is an ordinary selection (A2.5, A3.1).
  const base: GuidedState = { ...initialGuided, caseId: rec, caseStatus: "ready", expertReveal: false };
  const out: { name: string; guided: GuidedState }[] = [
    { name: "landing", guided: { ...base, step: "problem", phase: 0 } },
    { name: "replay sweep", guided: { ...base, step: "replay", phase: 0 } },
    { name: "replay alarm", guided: { ...base, step: "replay", phase: 1 } },
  ];
  for (let p = 0; p < channelCount; p++) {
    out.push({ name: `investigation ${p}`, guided: { ...base, step: "investigation" as const, phase: p } });
  }
  out.push({ name: "verdict", guided: { ...base, step: "verdict" as const, phase: 0 } });
  out.push({ name: "reasoning", guided: { ...base, step: "reasoning" as const, phase: 0 } });
  return out;
}

const CASES = RECORD_IDS.flatMap((id) =>
  preRevealStates(id, manifest.records.find((r) => r.recordId === id)!.channels.length).map((s) => ({ id, ...s })),
);

// ── Rendering ────────────────────────────────────────────────────────────

const silentAudio: GuidedAudio = { stopAll: () => {} };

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

const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

function readySelector(step: GuidedState["step"]): string {
  if (step === "problem") return `.provenance-record, ${STATISTIC_SELECTOR}[data-ready="true"]`;
  if (step === "reasoning") return ".verdict-screen-reasoning > *";
  if (step === "verdict") return ".verdict-headline";
  return ".stage";
}

interface Snapshot {
  /** document.body HTML with nothing open, then with each Term_Definition open in turn. */
  html: string[];
  findings: string[];
  statistic: string | null;
}

/**
 * Renders the frozen state (dispatch is a no-op, so timed phases never move on),
 * waits for the engine-driven screen and any live announcement, then snapshots.
 */
async function render(rec: ProcessedRecord, m: Manifest, name: string, guided: GuidedState): Promise<Snapshot> {
  act(() =>
    root.render(
      <GuidedStory
        guided={guided}
        dispatch={() => {}}
        audioStatus="ready"
        muted={false}
        onToggleMute={() => {}}
        onPlay={() => {}}
        onOpenExpert={() => {}}
        cases={storeFor(rec, m)}
        audio={silentAudio}
      />,
    ),
  );
  const ready = () =>
    guided.step === "problem"
      ? host.querySelector(".provenance-record") !== null &&
        host.querySelector(`${STATISTIC_SELECTOR}[data-ready="true"]`) !== null
      : host.querySelector(readySelector(guided.step)) !== null;
  for (let i = 0; i < 100 && !ready(); i++) await wait(5);
  if (!ready()) throw new Error(`${rec.recordId} ${name}: screen did not render`);
  await wait(ANNOUNCE_DELAY_MS + 20);

  const label = `${rec.recordId} ${name}`;
  const html = [normalise(document.body.innerHTML)];
  const findings = scan(document.body).map((f) => `${label}: ${f}`);
  const tips = [...document.body.querySelectorAll<HTMLButtonElement>("button.toggletip-btn")];
  for (const [i, btn] of tips.entries()) {
    act(() => btn.click());
    await wait(0);
    html.push(normalise(document.body.innerHTML));
    findings.push(...scan(document.body).map((f) => `${label} (definition ${i} open): ${f}`));
    if (btn.getAttribute("aria-expanded") === "true") act(() => btn.click());
    await wait(0);
  }
  const statistic = host.querySelector(STATISTIC_SELECTOR)?.textContent ?? null;
  act(() => root.render(<></>));
  return { html, findings, statistic };
}

// ── Label/Split permutation generator ────────────────────────────────────

/**
 * A manifest whose Labels and Splits are permuted across records (so the
 * aggregate counts stay fixed) and whose `target` record has the forced Label
 * and Split, obtained by swapping with another record holding them.
 */
const permutedManifest = (target: string) =>
  fc
    .record({
      labelKeys: fc.array(fc.double({ noNaN: true }), { minLength: manifest.records.length, maxLength: manifest.records.length }),
      splitKeys: fc.array(fc.double({ noNaN: true }), { minLength: manifest.records.length, maxLength: manifest.records.length }),
      label: fc.boolean(),
      split: fc.constantFrom<Split>("dev", "test"),
    })
    .map(({ labelKeys, splitKeys, label, split }): Manifest => {
      const order = (keys: number[]) => keys.map((k, i) => [k, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
      const lo = order(labelKeys);
      const so = order(splitKeys);
      const labels = lo.map((i) => manifest.records[i]!.label);
      const splits = so.map((i) => manifest.records[i]!.split);
      const ti = manifest.records.findIndex((r) => r.recordId === target);
      const swap = <T,>(arr: T[], want: T) => {
        if (arr[ti] === want) return;
        const j = arr.findIndex((v, k) => k !== ti && v === want);
        if (j >= 0) [arr[ti], arr[j]] = [arr[j]!, arr[ti]!];
      };
      swap(labels, label);
      swap(splits, split);
      return {
        ...manifest,
        records: manifest.records.map((r, i) => ({ ...r, label: labels[i]!, split: splits[i]! })),
      };
    });

// ── Tests ────────────────────────────────────────────────────────────────

describe("Property 5: Expert label is invisible before the verdict", () => {
  it("self-check: the scanner catches every Expert_Reveal rendering and the label words", () => {
    for (const label of [true, false]) {
      for (const v of ["RETAIN", "SUPPRESS"] as const) {
        act(() => root.render(<ExpertRevealPanel label={label} cleanVerdict={v} />));
        expect(scan(host).length, `label=${label} verdict=${v}`).toBeGreaterThan(0);
      }
    }
    for (const bad of ["a false alarm", "True alarm", "true asystole", "Not asystole", "split: dev", "TEST", "Experts judged it"]) {
      expect(labelOffence(bad), bad).not.toBeNull();
    }
    for (const ok of ["Alarm can wait", "What did the experts say?", "Heart stopped", "ASYSTOLE", "a279l", "testimony", "device"]) {
      expect(labelOffence(ok), ok).toBeNull();
    }
    // The aggregate statistic itself names the category: that is why it is checked separately.
    expect(labelOffence(STATISTIC_TEXT)).not.toBeNull();
  });

  const baselines = new Map<string, Snapshot>();

  it("every pre-reveal screen of every fixed record shows no Expert_Label text", async () => {
    const findings: string[] = [];
    for (const c of CASES) {
      const snap = await render(relabelled(c.id, manifest), manifest, c.name, c.guided);
      baselines.set(`${c.id}|${c.name}`, snap);
      findings.push(...snap.findings);
      if (c.guided.step === "problem") expect(snap.statistic, `${c.id} statistic`).toBe(STATISTIC_TEXT);
    }
    expect(findings).toEqual([]);
    expect(baselines.size).toBe(CASES.length);
  }, 300_000);

  it("the pre-reveal DOM is identical whatever the record's Label and Split are", async () => {
    expect(baselines.size).toBe(CASES.length);
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...CASES).chain((c) => fc.tuple(fc.constant(c), permutedManifest(c.id))),
        async ([c, m]) => {
          const snap = await render(relabelled(c.id, m), m, c.name, c.guided);
          expect(snap.findings).toEqual([]);
          if (c.guided.step === "problem") {
            expect(snap.statistic).toBe(STATISTIC_TEXT);
            expect(problemStatistic(m).text).toBe(STATISTIC_TEXT);
          }
          const base = baselines.get(`${c.id}|${c.name}`)!;
          expect(snap.html.length).toBe(base.html.length);
          for (let i = 0; i < base.html.length; i++) {
            const d = firstDifference(snap.html[i]!, base.html[i]!);
            if (d) throw new Error(`${c.id} ${c.name} view ${i} differs:\n got:  ${d.got}\n want: ${d.want}`);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  }, 600_000);
});
