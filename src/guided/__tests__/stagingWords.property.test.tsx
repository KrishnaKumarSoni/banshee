// @vitest-environment jsdom
// Feature: guided-experience, Property 9: No staging words in user-visible text
// For all UI_Strings in src/strings.ts (every tag, slots filled with engine-style
// values), and for the rendered DOM text, accessible names and titles of the
// default view and the later screens reachable from it, the text contains no
// Staging_Words (case-insensitive whole words) and no "step N of M" pattern.
// Internal identifiers (class names, data-* attributes, ids, file names) are allowed.
// **Validates: Requirements A1.1, A1.3, A1.4**

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import fc from "fast-check";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadManifest, loadRecord } from "../../../scripts/lib/loadRecords";
import type { ShellAudio } from "../../App";
import { App } from "../../App";
import { analyse } from "../../data/analysis";
import { DISPLAY_LABELS, GRID_CONDITION } from "../../engine/index";
import type { PossessionConfig } from "../../data/possessionTypes";
import { initialState, type AppState, type GuidedState } from "../../state";
import { STRINGS, t, type StringKey } from "../../strings";
import { sessionCases } from "../caseStore";
import { TERM_IDS, term } from "../vocabulary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NUM_RUNS = 300;
const PUBLIC_DIR = resolve(__dirname, "../../../public");

// ── Scanner ──────────────────────────────────────────────────────────────

const STAGING_WORDS =
  /(?<![\p{L}\p{N}_])(stor(?:y|ies)|guided|demos?|demonstrations?|scenes?|walkthroughs?|let['\u2019]s|imagine)(?![\p{L}\p{N}_])/iu;
const STEP_N_OF_M = /\bstep\s+\d+\s+of\s+\d+\b/i;

/** The offending fragment, or null when the text is clean. */
function stagingOffence(text: string): string | null {
  return STAGING_WORDS.exec(text)?.[0] ?? STEP_N_OF_M.exec(text)?.[0] ?? null;
}

/** Attributes whose values are read or shown to the user. */
const VISIBLE_ATTRS = ["aria-label", "title", "alt", "placeholder", "aria-valuetext", "aria-roledescription", "aria-description"];
const REF_ATTRS = ["aria-describedby", "aria-labelledby"];

interface Finding {
  where: string;
  text: string;
  offence: string;
}

/** Every user-visible string under `root`: text nodes, accessible-name attributes and their id references. */
function visibleTexts(root: Element): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (parent && (parent.closest("script, style") !== null)) continue;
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
        if (target?.textContent) out.push({ where: `${a}=#${id} on <${tag}>`, text: target.textContent });
      }
    }
    // Text drawn on the screen as a control's value.
    if (el instanceof HTMLInputElement && (el.type === "button" || el.type === "submit") && el.value) {
      out.push({ where: `value on <input>`, text: el.value });
    }
  }
  return out;
}

function scanDom(root: Element): Finding[] {
  const findings: Finding[] = [];
  for (const { where, text } of visibleTexts(root)) {
    const offence = stagingOffence(text);
    if (offence) findings.push({ where, text, offence });
  }
  return findings;
}

// ── Engine-style slot values ─────────────────────────────────────────────

const manifest = loadManifest();
const CHANNEL_NAMES = [...new Set(manifest.records.flatMap((r) => r.channels.map((c) => c.name)))];
const RECORD_IDS = manifest.records.map((r) => r.recordId);
let RULE_TEXTS: string[] = [];
let CHECK_NAMES: string[] = [];

beforeAll(() => {
  // Rule texts are fixed per rule id apart from the channel names they quote, so
  // scanning records until every rule id has appeared covers every rule wording.
  const ALL_RULES = ["alibi-confirmed", "no-trustworthy-alibi", "silent-witness-veto", "no-evidence"];
  const seenIds = new Set<string>();
  const rules = new Set<string>();
  const checks = new Set<string>();
  for (const r of manifest.records) {
    const a = analyse(loadRecord(r.recordId));
    if (!a.ok) continue;
    seenIds.add(a.explanation.rule.id);
    rules.add(a.explanation.rule.text);
    for (const c of a.explanation.channelReports) if (c.failedCheckName) checks.add(c.failedCheckName);
    if (ALL_RULES.every((id) => seenIds.has(id))) break;
  }
  RULE_TEXTS = [...rules];
  CHECK_NAMES = [...checks];
  expect(RULE_TEXTS.length).toBeGreaterThan(0);
}, 300_000);

const SLOT_NAMES = [
  "x", "n", "sec", "bpm", "headline", "reason", "sensor", "check", "fault", "alibi", "text", "plain", "channel",
  "falseCount", "total", "gap", "window", "term", "annotation", "summary", "attacks", "count", "id", "record",
  "condition", "state", "split", "label", "verdict", "rule", "speed", "shown", "pct", "name", "role", "loaded",
  "missed", "message", "reason", "url", "preset", "when", "records", "strength", "seed", "rate", "jitter", "target",
];

// ── Rendering ────────────────────────────────────────────────────────────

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

const silentAudio = (): ShellAudio => ({
  status: "ready",
  unlock: () => Promise.resolve(),
  setMuted: () => {},
  stopAll: () => {},
});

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

async function waitFor(cond: () => boolean, what: string, timeoutMs = 10_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** A Guided_Fault as the Challenge_Step builds it (GRID_CONDITION), on a channel both recordings have. */
const FAULT: PossessionConfig = {
  channel: "PLETH",
  family: "ghostPulse",
  startSec: GRID_CONDITION.startSec,
  strength: GRID_CONDITION.strength,
  seed: GRID_CONDITION.seed,
  ghost: { ...GRID_CONDITION.ghost },
};

/**
 * Every state the default view can reach, for the initial (verified default)
 * selection and for a chosen asystole recording. A fault is applied on the
 * verdict screens too, so the Challenge_Step result is scanned.
 */
function reachableStates(asystoleId: string): { name: string; guided: GuidedState }[] {
  const out: { name: string; guided: GuidedState }[] = [];
  const g = initialState.guided;
  for (const caseId of [null, asystoleId]) {
    const storyCase = caseId ?? "default";
    const base: GuidedState = { ...g, caseId, caseStatus: "ready" };
    out.push({ name: `${storyCase}/replay sweep`, guided: { ...base, step: "replay", phase: 0 } });
    out.push({ name: `${storyCase}/replay alarm`, guided: { ...base, step: "replay", phase: 1 } });
    for (let p = 0; p < 4; p++) out.push({ name: `${storyCase}/investigation ${p}`, guided: { ...base, step: "investigation", phase: p } });
    for (const step of ["verdict", "reasoning"] as const) {
      for (const expertReveal of [false, true]) {
        out.push({ name: `${storyCase}/${step}${expertReveal ? " + experts" : ""}`, guided: { ...base, step, phase: 2, expertReveal } });
      }
    }
    out.push({ name: `${storyCase}/reasoning + fault`, guided: { ...base, step: "reasoning", phase: 2, fault: FAULT } });
  }
  return out;
}

/** Scans the whole document, then again with each term definition open. */
async function scanWithToggletips(label: string): Promise<Finding[]> {
  const findings = scanDom(document.body).map((f) => ({ ...f, where: `${label}: ${f.where}` }));
  const tips = [...document.body.querySelectorAll<HTMLButtonElement>("button.toggletip-btn")];
  for (const [i, btn] of tips.entries()) {
    act(() => btn.click());
    await flush();
    findings.push(...scanDom(document.body).map((f) => ({ ...f, where: `${label} (definition ${i} open): ${f.where}` })));
    if (btn.getAttribute("aria-expanded") === "true") act(() => btn.click());
  }
  return findings;
}

// ── Tests ────────────────────────────────────────────────────────────────

describe("Property 9: No staging words in user-visible text", () => {
  it("self-check: the scanner catches synthetic offenders and allows internal identifiers", () => {
    for (const bad of [
      "Our story begins",
      "Two STORIES",
      "Guided tour",
      "Watch the demo",
      "A demonstration",
      "Scene 3",
      "Walkthrough",
      "Let's check",
      "Let\u2019s check",
      "Imagine a ward",
      "Step 2 of 5",
      "step 10 of 12",
    ]) {
      expect(stagingOffence(bad), bad).not.toBeNull();
    }
    for (const ok of ["Storyline-free copy: history, demolish, scenery, imagined, steps 2", "Check this alarm", "a279l"]) {
      expect(stagingOffence(ok), ok).toBeNull();
    }

    const el = document.createElement("div");
    el.className = "guided guided-step-placeholder";
    el.setAttribute("data-step", "story");
    el.id = "guided-step-title";
    el.innerHTML = `<button class="scene-btn" data-scene="1">Check</button><span id="d">Back to the demo</span><a title="Next scene" aria-describedby="d" href="#">x</a><img alt="A guided view" />`;
    document.body.appendChild(el);
    const findings = scanDom(el);
    el.remove();
    expect(findings.map((f) => f.where).sort()).toEqual(
      ["alt on <img>", "aria-describedby=#d on <a>", "text in <span>", "title on <a>"].sort(),
    );
  });

  it("every UI_String in strings.ts, raw and with engine-style slot values, has no staging words", () => {
    const keys = Object.keys(STRINGS) as StringKey[];
    for (const key of keys) expect(stagingOffence(STRINGS[key].text), key).toBeNull();

    const slot = fc.oneof(
      fc.integer({ min: -1_000, max: 1_000_000 }),
      fc.double({ min: 0, max: 400, noNaN: true }).map((x) => x.toFixed(1)),
      fc.constantFrom(...CHANNEL_NAMES),
      fc.constantFrom(...RECORD_IDS),
      fc.constantFrom(...TERM_IDS.map((id) => term(id).plain)),
      fc.constantFrom(...TERM_IDS.map((id) => term(id).tech)),
      fc.constantFrom(...Object.values(DISPLAY_LABELS)),
      fc.integer({ min: 0, max: 10_000 }).map((i) => RULE_TEXTS[i % RULE_TEXTS.length]!),
      fc.integer({ min: 0, max: 10_000 }).map((i) => (CHECK_NAMES.length ? CHECK_NAMES[i % CHECK_NAMES.length]! : "flat")),
      fc.constantFrom(...keys.filter((k) => !/\{\w+\}/.test(STRINGS[k].text)).map((k) => STRINGS[k].text)),
    );
    fc.assert(
      fc.property(fc.constantFrom(...keys), fc.dictionary(fc.constantFrom(...SLOT_NAMES), slot), (key, vars) => {
        const text = t(key, vars);
        expect(stagingOffence(text), `${key}: ${text}`).toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("the default view renders no staging words in text, accessible names, titles or descriptions", async () => {
    act(() => root.render(<App audio={silentAudio()} />));
    await waitFor(() => host.querySelector(".guided")?.getAttribute("data-step") === "problem", "landing view");
    const outcome = await sessionCases.defaultCase();
    expect(outcome.status).toBe("ready");
    await waitFor(() => host.querySelector(".provenance") !== null, "provenance line");
    await flush();
    expect(await scanWithToggletips("landing")).toEqual([]);
  }, 60_000);

  it("every later screen for the default and an asystole recording renders no staging words", async () => {
    const arrest = await sessionCases.firstAsystoleCase();
    expect(arrest.status).toBe("ready");
    const arrestId = arrest.status === "ready" ? arrest.verified.record.recordId : "";
    const findings: Finding[] = [];
    for (const { name, guided } of reachableStates(arrestId)) {
      const state: AppState = { ...initialState, guided };
      act(() => root.render(<App key={name} audio={silentAudio()} initial={state} />));
      // Wait for the real engine-driven screen, not the loading placeholder.
      const ready = guided.step === "verdict" || guided.step === "reasoning" ? ".verdict" : ".stage";
      await waitFor(() => host.querySelector(ready) !== null, `${name} renders`);
      if (guided.expertReveal) {
        const reveal = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(t("guided.expert.button")));
        if (reveal && host.querySelector(".expert-reveal") === null) act(() => reveal.click());
        await waitFor(() => host.querySelector(".expert-reveal") !== null, `${name} expert reveal`);
      }
      await flush();
      findings.push(...(await scanWithToggletips(name)));
    }
    expect(findings).toEqual([]);
  }, 120_000);

  it("Expert Mode views opened from the default view render no staging words", async () => {
    act(() => root.render(<App audio={silentAudio()} />));
    const control = () => host.querySelector<HTMLButtonElement>("button.expert-toggle");
    await waitFor(() => control() !== null, "Expert Mode control");
    act(() => control()!.click());
    await waitFor(() => host.querySelectorAll("button.picker-row").length > 0, "Ward record picker");
    const findings: Finding[] = scanDom(document.body).map((f) => ({ ...f, where: `ward: ${f.where}` }));
    const nav = host.querySelector(`nav[aria-label="${t("nav.label")}"]`)!;
    for (const view of ["lab", "grid", "horde"] as const) {
      const tab = [...nav.querySelectorAll("button")].find((b) => b.textContent?.includes(t(`nav.${view}`)));
      act(() => tab!.click());
      await flush();
      findings.push(...scanDom(document.body).map((f) => ({ ...f, where: `${view}: ${f.where}` })));
    }
    expect(findings).toEqual([]);
  }, 60_000);
});
