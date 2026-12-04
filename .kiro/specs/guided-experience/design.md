# Design Document: guided-experience

## Overview

`guided-experience` replaces the "Enter the ward" start screen with a Guided_Story: a scripted, ~16‑second walk that teaches a non‑technical viewer the problem, Banshee's investigation, the verdict and the safety mechanism, then lets them try to fool it. The existing haunted‑ward views move behind one Expert_Mode control, unchanged.

This is a presentation layer. It adds `src/guided/*`, makes small edits to `src/App.tsx`, `src/state.ts`, `src/strings.ts`, `src/theme.css`, and adds `.kiro/steering/design-quality.md`. It does not touch `src/engine/`, `scripts/bench.ts` or `benchmark.json`. Every verdict, rule, reason, statistic and annotation is derived at runtime from the engine (through `src/data/analysis.ts`), `manifest.json` or `benchmark.json`.

Research prototype, not a medical device. Results describe performance on this dataset only.

### Key design decisions (decisive; no alternatives)

- **No `motion` library.** CSS transitions with a spring‑approximating `cubic-bezier` cover every reveal and are interruptible (they retarget from the current computed value). Canvas keeps its own rAF loop. This keeps bundle and build untouched (satisfies Req 21.4, Assumption 12). Design-quality.md pins the curves.
- **Reuse `MonitorCanvas`.** The guided replay uses the existing `MonitorCanvas` (`src/components/MonitorCanvas.tsx`) with its `possessed`, `cursorOverride`, `speed`, `onOnset`, `onCursor` props. Annotations are a new overlay layer (absolutely positioned HTML, not canvas) so we add no drawing code.
- **Reuse the analysis adapter.** `analyse(rec, key)` and `analysePossessed(clean, config)` already memoize answer‑blind engine calls; the guided layer calls only these plus `toEngineInput`, `gridTargetChannel`, `GRID_CONDITION`, `GRID_POSSESSIONS`, `DISPLAY_LABELS`, `EVIDENCE_WINDOW`, `GAP_LIMIT_SEC`, `ONSET_SEC` from `src/engine/index.ts`.

## Architecture

```mermaid
flowchart TD
  App[App.tsx] -->|view==guided| Guided[GuidedStory]
  App -->|view in ward/lab/grid/horde| Expert[Expert_Mode wraps existing views]
  Guided --> CV[caseVerifier]
  Guided --> Steps[Story steps]
  Guided --> Templates[plainText templates]
  CV --> Adapter[data/analysis.ts]
  Steps --> Monitor[MonitorCanvas + Annotations]
  Steps --> Audio[AudioEngine]
  Templates --> Adapter
  Adapter --> Engine[engine/index.ts]
  CV --> Manifest[manifest.json via dataStore]
```

`App` gains a `guided` view that is the initial view. The Guided_Story drives its own small state machine (step + phase + fault). Expert_Mode is the current shell (TopBar + Ward/Lab/Grid/Horde). Entering Expert_Mode remembers the story step/case/fault and restores it on exit.

## Components and Interfaces

New files under `src/guided/`:

- `caseVerifier.ts` — pure. `verifyDefault(manifest, load, analyse)` and `verifyArrest(...)` return `{ ok: true; record; analysis } | { ok: false }`. `PREFERRED_DEFAULT_ID = "a279l"` is the single config constant (Req 2.1). `defaultCheck(label, verdict) = label === false && verdict === "SUPPRESS"`; `arrestCheck(label, verdict) = label === true && verdict === "RETAIN"`. Selection is manifest‑order, deterministic (Req 2.2–2.6, 14.2). Fallback preference: passes Default_Check **and** has an ECG `failedCheck===1` **and** a PLETH/ABP Alibi_Channel; else first passing Default_Check; else honest message.
- `alibiChannel.ts` — pure. `selectAlibi(explanation)` = first `ChannelReport` in order with `trusted && longestGapSec < GAP_LIMIT_SEC` (Assumption 3); `faultTarget(explanation, record)` = alibi name, else `gridTargetChannel(record)` (Assumption 4).
- `plainText.ts` — pure template system (below). All plain‑English generation.
- `vocabulary.ts` — the fixed Vocabulary table (Req 5.1) and `TermDefinition` table.
- `storyTimeline.ts` — the `Story_Timeline` constant and a pure `phaseStart(timeline, channelCount)` helper proving the ≤16 s budget (Req 3.2, 3.8).
- `GuidedStory.tsx` — orchestrates steps, owns the step/phase/fault reducer, renders the current step. Uses CSS transitions keyed on phase.
- `steps/*` — `ProblemStep`, `ReplayStep` (wraps `MonitorCanvas`), `InvestigationStep` (annotations over the monitor), `VerdictStep`, `ReasoningStep`, `ChallengeStep`, `ExpertReveal`, `RealArrestControl`.
- `Annotations.tsx` — HTML overlay reading engine beat times/reports; shapes+text, max 3 at once (Req 7).
- `TermChip.tsx` — Plain_Term primary + Technical_Term secondary + a `Toggletip` button (click/tap/Enter/Space, Esc closes, returns focus) (Req 5, 6).
- `Toggletip.tsx` — button‑triggered popover, `aria-describedby`, kept in viewport, never covers Verdict_Headline/Play_Control.
- `LiveRegion.tsx` — polite `role="status"` for verdict and fault announcements (Req 16.3, 11.10); `role="alert"`‑style "Alarm: heart stopped" line fired once (Req 16.4).
- `ExpertMode.tsx` — renders the existing shell (TopBar + current views); `onClose` restores the story.

Reused: `MonitorCanvas`, `AudioEngine` (`unlock`, `setMuted`, `stopAll`, `playAlarmTone`, `playWail`), `Footer`, `data/analysis.ts`, `data/dataStore.ts` (`loadManifest`, `loadRecord`), `data/paths.ts`, `strings.ts`.

### Information architecture

- **Guided_App = Guided_Story (default) + Expert_Mode.** `App` renders `GuidedStory` when `view==="guided"`, else the existing shell.
- **Expert_Mode_Control**: one labelled `<button aria-expanded>` ("Expert Mode"), present on every Story_Step including Problem_Step (Req 1.5, 15.1, 15.7). Activating it dispatches `openExpert`; closing dispatches `closeExpert` restoring `guidedReturn`.
- Hotkeys `1`–`4` (outside text inputs) open Expert_Mode at the matching haunted‑ward scene (Req 15.6), reusing the existing preset/hotkey plumbing (haunted‑ward task 13); after the verdict, opening Expert_Mode lands on the Ward for the current Story_Case (Req 15.5).

### State model additions (`src/state.ts`)

Add `"guided"` to `View`; set `initialState.view = "guided"`. Add:

```ts
interface GuidedState {
  step: "problem"|"replay"|"investigation"|"verdict"|"reasoning"; // linear
  phase: number;              // index into Story_Timeline phases, drives reveals
  storyCase: "default"|"arrest";
  fault: PossessionConfig | null;   // null = clean; built from GRID_CONDITION
  expertReveal: boolean;
  caseStatus: "verifying"|"ready"|"unavailable";
}
```

`AppState` gains `guided: GuidedState` and `guidedReturn: GuidedState | null` (snapshot while Expert_Mode is open). New actions: `guided/case`, `guided/advance`, `guided/skipToVerdict`, `guided/replay`, `guided/applyFault`, `guided/resetFault`, `guided/toggleExpertReveal`, `guided/switchCase`, `openExpert`, `closeExpert`. `openExpert` sets `view` to the target shell view and stores `guidedReturn = guided`; `closeExpert` sets `view="guided"` and restores it. The haunted‑ward reducers (`possessionReducer`, `replayReducer`) are untouched; their state stays valid behind Expert_Mode.

## Data Models

- **Vocabulary** (`vocabulary.ts`): `{ plain, tech, def }[]`, exactly the Req 5.1 pairs. asystole="heart stopped"; ECG="heart's electrical signal (ECG)"; PLETH="fingertip pulse (PPG)"; ABP="blood pressure line (arterial BP)"; alibi witness="proof of heartbeat"; silent witness="a working sensor that sees no heartbeat"; no evidence="can't be trusted"; RETAIN="Alarm stays on"; SUPPRESS="Alarm can wait". Each `def` ≤25 words.
- **Sensor_Status**: `trusted → "proof of heartbeat"`; else `silentWitness → "a working sensor that sees no heartbeat"`; else `"can't be trusted"` (mirrors haunted‑ward Assumption 3).
- **Story_Timeline** (`storyTimeline.ts`), measured from Play_Control activation:

| Phase | Duration | Note |
| --- | --- | --- |
| replay | 5.0 s | 30 s at 6× (Req 3.3, Assumption 10) |
| alarm | 1.0 s | monitor alarm + tone |
| investigation | 1.3 s × channelCount (cap 4) | 0.3–2.0 s per sensor (Req 3.5) |
| verdict | appears at phase end | |

Worst case (4 channels): 5.0 + 1.0 + 5.2 = 11.2 s ≤ 16.0 s (Req 3.6, 3.8). Challenge_Step controls mount with the Verdict_Step (<1.0 s, Req 3.7). Under Reduced_Motion the same phases run as discrete state changes with a stepping cursor on a fully drawn trace (Req 3.11, 17.2).

- **Fault config**: every Guided_Fault builds a `PossessionConfig` from `GRID_CONDITION` (`startSec: ONSET−16`, `strength: 1.0`, `seed: 2015`, `ghost: {rateBpm:80, jitter:0}`) with `family` from the chosen fault and `channel` = Fault_Target, then calls `analysePossessed(clean, config)` (Req 10.4). No parameter controls in the story.

### Plain‑English template system (`plainText.ts`)

Pure functions keyed **only** by engine values, filled **only** from engine/manifest/benchmark values (Req 9.3). No per‑record prose, no record id in any string (Req 9.7, 7.10).

- `reasonLine(ruleId, explanation, alibi)` → one sentence ≤20 words keyed by `DecisionRuleId`:
  - `alibi-confirmed` → "Banshee found trustworthy proof the heart is beating: the {alibi plainTerm}." (Req 4.5)
  - `no-trustworthy-alibi` → "Banshee found no trustworthy proof the heart is beating."
  - `silent-witness-veto` → "A working sensor sees no heartbeat, so the alarm stands."
  - `no-evidence` → "Banshee had no sensor it could trust."
  - unknown id → render `rule.text` with a "technical detail" marker (Assumption 2).
- `verdictHeadline(verdict)` → `"Alarm can wait"` / `"Alarm stays on"`; `secondaryLabel(verdict)=DISPLAY_LABELS[verdict]` (Req 4.2, 4.7).
- `summaryAnnotation(report)` → keyed by Sensor_Status and `failedCheck`, filled with `heartRateBpm`, `beatsFound`, `longestGapSec` (Req 7.2).
- `failedCheckPhrase(n)` → the existing `CHECK_KEYS`/`check.n` strings, prefixed plainly (e.g. 5 → "too regular to be a real heart") (Req 5.5).
- `faultExplanation(clean, faulted, fault, target, alibiClean, alibiFaulted)` → ≤40 words, keyed by verdict‑changed, both rule ids, whether target was the clean alibi, the faulted target's Sensor_Status/`failedCheck`, and the faulted alibi (Req 11).
- `expertReveal(label, cleanVerdict)` → plain sentence with "false alarm" allowed (tag `expert-reveal`) + agreement line (Req 12.3, 12.4).

Every guided string lives in `strings.ts` with a `tag` extended to `"ui"|"metric"|"legend"|"expert-reveal"|"problem-statistic"` (amends haunted‑ward Req 6; Assumption 9). The wording test forbids "false alarm" outside `metric|legend|expert-reveal|problem-statistic` and forbids "safe"/"proven" everywhere.

### Case verification (default and arrest)

`PREFERRED_DEFAULT_ID = "a279l"` (verified: manifest label=false, clean engine verdict SUPPRESS, rule `alibi-confirmed`, PLETH alibi ~101 bpm; fault on PLETH → RETAIN `no-trustworthy-alibi`). On load, `verifyDefault` loads the preferred record, runs `analyse`, and accepts it iff `defaultCheck`. On failure it scans manifest order for the ECG‑check‑1 + pulse‑alibi preference, then any Default_Check pass, else shows the honest message and keeps Expert_Mode usable (Req 2.3–2.5, 2.9, 21.5). `verifyArrest` (triggered by "Now watch a real cardiac arrest") selects the first Arrest_Check record whose rule is `silent-witness-veto`/`no-evidence` (first match: `a142s`), else first Arrest_Check, else hides the control (Req 14.2, 14.4). All checks read engine output only; the Expert_Label is never consulted (Req 2.10, 12).

### Fault challenge

Challenge_Step offers the four Guided_Faults ("Unplug a sensor"/disconnect, "Add interference"/noise, "Freeze a sensor"/freeze, "Fake a heartbeat"/ghost pulse). Fault_Target preselects the alibi channel, else `gridTargetChannel`; a picker lists every channel by Plain_Term (Req 10.1–10.3). Known outcomes on `a279l`: fault on the PLETH alibi → RETAIN `no-trustworthy-alibi` (wail plays); fault on an ECG lead → SUPPRESS unchanged ("Banshee was not relying on that sensor"); ghost pulse 80 bpm jitter 0 is rejected by trust check 5. The faulted trace draws violet from fault start to Onset via `MonitorCanvas` `possessed` + a text label "Faulted: <name>" (Req 10.6). "Reset" clears `fault` and restores the clean cached analysis; the clean record is never mutated (the adapter copies samples) (Req 10.7, 10.8).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do, bridging human‑readable specifications and machine‑verifiable guarantees.*

### Property 1: P-G1 — Everything displayed is derived, nothing stored

*For all* records and engine Explanations, every number and verdict phrase in a Reason_Line, Reasoning_Step row or Annotation equals the corresponding engine value (or a value computed from engine beat times/samples) rounded as displayed; and the guided modules import engine values only from `src/engine/index.ts` and define no beat detector, trust check, decision rule, possession or metric.

**Validates: Requirements 2.8, 7.8, 8.5, 9.1, 9.3, 9.6**

### Property 2: P-G2 — Default case is verified at runtime

*For all* manifests and per‑record engine results, the Case_Verifier selects a Default_Case only when that record passes the Default_Check, and selects the Preferred_Default_Id whenever it passes the Default_Check; the selection is deterministic for the same inputs.

**Validates: Requirements 2.2, 2.6, 2.7**

### Property 3: P-G3 — Fault explanations match the engine

*For all* pairs of clean and faulted Explanations, the Fault_Explanation claims "changed" exactly when the two Verdicts differ, names only failed checks present in the faulted Fault_Target's report, and names as remaining proof only a channel trusted in the faulted Explanation.

**Validates: Requirements 11.1, 11.8**

### Property 4: P-G4 — "false alarm" never appears in a Banshee verdict, and no claim words anywhere

*For all* Explanation_Templates and all engine‑valued slot fillings, the filled text contains neither "safe" nor "proven" (whole word, case‑insensitive), and contains "false alarm" only in strings tagged `metric`, `legend`, `expert-reveal` or `problem-statistic`.

**Validates: Requirements 13.1, 13.2, 13.3, 13.5**

### Property 5: P-G5 — Expert label is invisible before the verdict

*For all* Story_Cases and all story states before the Verdict_Headline is shown, the rendered Guided_Story DOM contains none of the Expert_Label phrases in any text, accessible name, title or Term_Definition.

**Validates: Requirements 12.1, 12.6**

### Property 6: P-G6 — Verdict naming and label/split invariance

*For all* engine Verdicts, the Verdict_Headline equals the Vocabulary Plain_Term for that Verdict and the secondary label equals `DISPLAY_LABELS[verdict]`; and *for all* records, changing a record's Label or Split leaves every Verdict_Headline, Reason_Line, Reasoning_Step row, Annotation and Fault_Explanation unchanged.

**Validates: Requirements 4.7, 9.5**

### Property 7: Timing budget holds for 1–4 channels

*For all* channel counts 1 to 4, the sum of Story_Timeline phase durations from Play_Control activation to the Verdict_Headline is at most 16.0 s, and each phase starts only after the previous phase ends.

**Validates: Requirements 3.8**

### Property 8: One reasoning row per channel report

*For all* Explanations, the Reasoning_Step shows exactly one row per Channel_Report in Explanation order, and each row's Sensor_Status and numbers equal that Channel_Report's fields.

**Validates: Requirements 8.5**

Expert‑Mode reachability (Req 15.8, the P‑G6 reachability obligation) is an example‑based test, not a property: a fixed walk from the initial state reaching each haunted‑ward view and control through the Expert_Mode_Control.

## Error Handling

- **Case unverifiable** (no Default_Check pass): Problem_Step shows a plain message, keeps Expert_Mode_Control usable, Play_Control stays disabled with a text reason (Req 2.5, 1.6).
- **Manifest/record load failure**: plain error naming what failed; Expert_Mode_Control stays usable (Req 21.5). Reuses `ManifestLoadError`/`RecordLoadError` reasons.
- **Engine throw**: `analyse` returns `AnalysisError`; the step shows the error message and no verdict (existing adapter behaviour).
- **Web Audio unavailable**: story continues with all text/visuals; shows "Sound unavailable" (Req 19.5). Mute control present on every step (Req 19.4); sound stops on step restart, fault apply/reset, Expert_Mode open/close (Req 19.3) via `audio.stopAll()`.
- **Fallback from preferred id**: one `console.warn` naming id + reason (Req 2.9).

## Testing Strategy

PBT applies: the guided layer is pure text/selection logic over engine output, with large input spaces (records, explanations, template slots). Library: **fast-check** with **Vitest** (already in the stack); `npm test` runs them. Each property test runs **≥100 iterations** and is tagged `// Feature: guided-experience, Property N: <text>`.

- **Property tests** (one per property above), using stubbed engine results and generated manifests/explanations where the real engine is not needed, and real records (`public/data`) for derivation checks.
- **Unit/example tests**: contrast of every Design_Quality_Steering token pair (≥4.5:1 body, ≥3:1 large/non‑text, ≥7:1 more‑contrast body — Req 18.5); word budget ≤90 for `a279l` (Req 20.3); Term_Definition keyboard/touch open+Esc+focus return (Req 6); Live_Region announces verdict and "Alarm: heart stopped" once (Req 16.3, 16.4); Reduced_Motion shows no glitch/pulse/spring classes (Req 17.1); Expert_Mode reachability walk (Req 15.8); default/arrest verification on the real manifest.
- **Manual validation**: hallway comprehension script of four questions with ≥3 non‑expert viewers; answers recorded in `notes/`; a wrong answer by ≥2 people is a defect (Req 20.4, 20.5).

## Visual & motion design (applies the design skills)

### Type scale and colour (verified contrast on `#000` / panel `#0b0d10`)

| Role | 1920×1080 | 1440/1280 | line-height | weight |
| --- | --- | --- | --- | --- |
| Verdict_Headline (Inter) | 72 px | 48 px | 1.05 | 700 |
| Reason_Line | 32 px | 24 px | 1.3 | 500 |
| Body | 20 px | 16 px | 1.5 | 400 |
| Secondary Technical_Term | 15 px | 13 px | 1.4 | 500 |
| BANSHEE wordmark (Cinzel) | ≤56 px | ≤40 px | 1.1 | 600 |

Verdict_Headline is the largest text on screen, above the wordmark (Req 4.1, 18.2, 18.3). JetBrains Mono `tabular-nums` on every changing numeric (HR, gap, counts). Letter‑spacing: −0.02em on the headline, 0 on body, +0.05em on uppercase labels (apple-design §15, better-typography). Measure capped ~65ch on body copy.

Verified ratios (computed): `--text #d8dde3` 15.4:1 on black; `--alarm #ff1f2e` 5.5:1 (RETAIN headline, large → passes 3:1 and 4.5:1); `--pleth #3fd8ff` 12.5:1; `--possessed #a66bff` 6.2:1; `--focus #ffd75e` 15.1:1. More‑contrast body uses `--hc-text #f5f7fa` (19.6:1) and `--hc-dim #c3cad3` (12.7:1, ≥7:1). RETAIN also carries a red dot + "Alarm stays on" text; SUPPRESS a calm check + "Alarm can wait" — colour is never the only signal (Req 4.8, 18.6, better-accessibility, better-colors).

### Motion (CSS tokens in design-quality.md)

Critically‑damped default: `--ease-spring: cubic-bezier(0.33, 1, 0.68, 1)` at `--dur-reveal: 400ms` (approximates damping 1.0, response ~0.4 — apple-design §4). Reveals use `opacity`+`translateY(8px→0)`, staggered ~100 ms per chunk (fluid-design §9, better-polish). Transitions (not keyframes) so a Skip/Replay mid‑reveal retargets from the current value (fluid-design §2, apple-design §3). Press feedback `scale(0.96)` on controls (better-polish). Under `prefers-reduced-motion` all transforms drop to ≤150 ms opacity/instant (fluid-design §10, apple-design §14); `prefers-reduced-transparency` makes panels/toggletips opaque; `prefers-contrast: more` swaps the hc tokens and removes glow behind text (Req 17).

### Skill application (by name)

- **fluid-design** — physics‑approximating easing, interruptible CSS transitions, choreographed stagger, reduced‑motion path.
- **apple-design** — critically‑damped spring values, response on press, spatial consistency (verdict emerges where investigation concluded), optical type tracking, translucency only where it aids hierarchy.
- **better-ui / better-interface** — the review checklist and escalation triggers (accessible name, focus ring, keyboard path, contrast, colour‑alone, reduced‑motion) gate the guided screens.
- **better-typography** — role‑based scale, tabular numbers, balance/pretty wrapping, 16 px floor, descending hierarchy with the verdict dominant.
- **better-accessibility** — native `<button>`, `:focus-visible` rings, toggletip without hover, live regions, colour never the only signal, 200% zoom reflow.
- **better-layout** — group by space, verdict near the top/leading edge, no clip/scroll at the target viewports.
- **better-writing** — verb‑first buttons, plain words, one voice, no "false alarm" in verdicts, sentence case.
- **better-colors** — reuse theme tokens by role, one hue one meaning, measure rendered pairs.
- **better-polish** — concentric radius, interruptible transitions, scale‑on‑press, motion restraint with a static cue behind every animated change.

## Haunted‑ward specs affected

- **Superseded**: haunted‑ward Req 1.1/1.3/1.5 and task 1.5's `StartScreen` as landing; the Guided_Story's Play_Control takes over audio unlock (Req 1.2). `StartScreen.tsx` stays in the tree but is no longer the entry; App renders `GuidedStory` first.
- **Amended**: haunted‑ward Req 6 / task 1.2 — `StringTag` gains `expert-reveal` and `problem-statistic`; the wording property is widened accordingly. Haunted‑ward Req 12 / task 13 — hotkeys `1`–`4` open Expert_Mode at the matching scene (presets may reuse the Case_Verifier). Haunted‑ward Req 13 / task 11 — polish values come from `design-quality.md`.
- **Kept**: haunted‑ward Req 1.4 (disclaimer + attribution on every view) now also covers the Guided_Story (reuse `Footer`).
- **Unchanged in capability**: haunted‑ward Req 2–5, 7–11, 14, served inside Expert_Mode. The guided layer wraps the existing views; it must not rewrite them (another session owns tasks 6–8).

## Open issues

1. **`runHorde` not yet exported.** `src/engine/index.ts` lists it as pending (alibi‑engine task 14); Expert_Mode's Horde (Req 15.3) depends on it and on haunted‑ward task 9. Guided‑experience does not block on it: Expert_Mode wraps whatever the shell renders. Dependency, not a guided‑layer task.
2. **Verification Grid / Possession Lab checkpoint** (haunted‑ward tasks 6–8) are in another session. Expert_Mode must render the live shell, so the guided work only adds `view==="guided"` branching and the return‑snapshot; it does not edit `WardView`/`PossessionLab`/grid/horde.
3. **requirements.md left unchanged.** Reviewed against the engine API, the benchmark and the 16 s budget; found no contradiction. Assumptions 1–2 match `src/engine/index.ts` exports and `DecisionRuleId`; the budget in Req 3.6/3.8 (≤16 s from Play_Control) is consistent with the orchestrator's 16–20 s wall‑clock storyboard once the ~4 s pre‑Play problem read is included. No edit made.
4. **Disagreement with storyboard timing, minor.** The orchestrator storyboard places the verdict at "16–20 s". The requirement budgets ≤16 s *from Play_Control*; the Story_Timeline here puts the verdict at ~11 s from Play_Control for 4 channels, leaving headroom. Kept the tighter budget; it is safer and still matches the demo feel.
5. **Suggested steering edit (not made here):** when Expert_Mode ships, add a one‑line note to `.kiro/steering/product.md` that the landing screen is now the Guided_Story, not "Enter the ward". Out of this task's write scope.

## Amendment A (product owner, 19:50 IST)

This section implements requirements Amendment A (A1–A9). Where it conflicts with any earlier part of this design, this section wins.

### Framing

The default view is a simplified view of the real tool: real input (a chosen PhysioNet recording) → live processing (replay, per-sensor checks, engine run in the browser) → output (verdict, reasons, fault challenge, expert reveal). It is not presented as a story. Internal identifiers (`src/guided/`, `GuidedState`, `view === "guided"`, type and file names) keep `guided`; none of them reach visible text, accessible names or titles (A1.2).

### Recording picker and provenance

- **`src/guided/RecordPicker.tsx`**: a native `<select>` labelled "Choose a recording", listing every manifest record in manifest order. Each option shows the record id plus one chip per sensor, named by Plain_Term from `vocabulary.ts`. The picker never reads or shows `label` or `split` (A2.2). Asystole records can be selected like any other record (A7.2).
- **Random_Control** ("Random recording"): derives a seed from the click (`event.timeStamp` mixed with `performance.now()`, hashed to a 32-bit integer) and picks `manifest[seed % n]` (A2.3). This is UI selection only. The engine's seeded RNG and `GRID_CONDITION.seed` are untouched.
- **Provenance line** on the landing view: the record id, its sensors by Plain_Term, and "Real ICU recording, PhysioNet/Computing in Cardiology Challenge 2015" (A2.1).
- **State.** `GuidedState.storyCase: "default" | "arrest"` is replaced by `caseId: string`, and the action `guided/switchCase` is replaced by `guided/selectRecord(id)`. Selecting a record resets the view to the landing state for that record (`step: "problem"`, `phase: 0`, `fault: null`, `expertReveal: false`, `caseStatus: "verifying"`) and loads the record lazily through `dataStore.loadRecord`. `verifyDefault` supplies only the initial `caseId` (A2.4). The Default_Case has the same markup, labels and styling as any other record, with no badge or highlight (A2.5).

### Live timing

- **`src/guided/liveTiming.ts`**: `timedAnalyse(key, run)` records `performance.now()` before and after the first un-memoised `analyse` / `analysePossessed` call for a key. The key is `recordId` plus the fault config (or `clean`). A module-level cache returns the first measurement for repeat calls with the same key, so the displayed N never comes from a memoised hit (A5.1).
- **Samples analysed** is the sum of `samples.length` over the record's channels, using the faulted record when a fault is applied (A5.2).
- **Display:** "Analysed in your browser in N ms · S samples". N and S come only from runtime measurement and record data, never from constants or stored values. A unit test checks this with a stubbed `performance.now()` and two records of different length (A5.3).

### Copy changes

- The landing primary control "Play the alarm" becomes **"Check this alarm"**. It still unlocks Web Audio inside the same gesture (A4.1, A4.2).
- **"Skip to verdict"** stays (A4.3). The restart control "Replay" becomes **"Check again"** (A4.4).
- While the replay runs, the view shows "Replaying the real 30 seconds before the alarm, at 6× speed" (A6.1).
- No Staging_Words appear in any visible string. The Expert Mode hotkey strings `hotkeys.scene1`–`hotkeys.scene4` ("Scene N") are reworded by content, for example "1 Pulse on another sensor", "2 Every sensor silent", "3 Fault on a true alarm", "4 Results and stress test" (A1.3).
- The Problem_Step and Story_Step wording in earlier sections is internal only and is never shown.

### Real cardiac arrest step removed (A7)

- The "Now watch a real cardiac arrest" control, `RealArrestControl` and the arrest Story_Case are removed (A7.1).
- `verifyArrest` stays in `caseVerifier.ts` as a pure, tested function.
- No UI code calls `verifyArrest`. Expert Mode's hotkey `2` (every sensor silent on a true alarm) picks the first record in manifest order whose manifest label is true, by inline scan.

### Template robustness (A3)

Every Explanation_Template must produce a complete sentence for every manifest record: 1–4 channels, any mix of ECG, ABP and PLETH roles, and every Decision_Rule id. When `heartRateBpm` is null the template shows "—". When there is no Alibi_Channel, the template falls back to the no-alibi wording. No slot may render as empty, "undefined", "null" or "NaN".

### Correctness properties added

### Property 9: No staging words (required)

*For all* UI_Strings in `src/strings.ts` (every tag), and for the rendered DOM text, accessible names and titles of the default view, the text contains no Staging_Words (case-insensitive whole words) and no "step N of M" pattern.

**Validates: Requirements A1.1, A1.3, A1.4**

### Property 10: Templates complete for every manifest record (required)

*For all* manifest records' channel combinations, all Verdicts and all Decision_Rule ids (with generated Channel_Report field values, including null heart rate and missing alibi), every filled Explanation_Template (Reason_Line, summary Annotation, Reasoning_Step sentence, Fault_Explanation, Expert_Reveal) has every slot filled and contains no empty slot, "undefined", "null" or "NaN".

**Validates: Requirements A3.1, A3.2, A3.3**

Property 2 (P-G2) now covers only the initial selection. Properties 1, 3–8 apply to the Selected_Record in place of the Story_Case. Both new properties run in `npm test` with fast-check (≥100 iterations) and are tagged `// Feature: guided-experience, Property N: <text>`.

### Amendment A open issue

- **Resolved (orchestrator decision): hotkey `2` and A7.3.** Expert Mode hotkey `2` selects the first record in manifest order whose manifest label is true, with no `verifyArrest` call. A7.3 holds as written.
