# Implementation Plan: guided-experience

## Overview

Build the Guided_Story in TypeScript (Vite + React, strict) as a presentation layer over the existing engine adapter. Pure logic first (vocabulary, case verifier, templates), then app wiring with Expert_Mode, then the story screens in order, then polish and a final review. Every task leaves `npm test` and `npm run build` passing.

**Write scope for every task:** add new files under `src/guided/` and new tests; make small edits only to `src/App.tsx`, `src/state.ts`, `src/strings.ts`, `src/theme.css`. Do not touch `src/engine/**`, the logic of `src/data/analysis.ts`, `src/views/*` or existing components; reuse them by composition only (`MonitorCanvas`, `Footer`, `AudioEngine`, `dataStore`, `analysis`). Another session is finishing haunted-ward tasks 6-8 now, so Expert_Mode wraps the live shell unchanged. No `motion` package: CSS transitions plus the existing rAF canvas loop. If an engine export is missing or renamed, follow the engine and report it.

## Tasks

- [x] 1. Vocabulary, strings, timeline and theme tokens
  - [x] 1.1 Create vocabulary, guided strings and the Story_Timeline
    - `src/guided/vocabulary.ts`: the Req 5.1 Plain_Term / Technical_Term pairs, each Term_Definition ≤25 words, sensor naming helper (role Plain_Term plus channel name when a role repeats)
    - `src/strings.ts`: extend the tag type with `expert-reveal` and `problem-statistic`; add every guided copy key up front (Problem_Step sentence template, Play_Control, loading/unavailable messages, alarm text, Reason_Line, summary Annotation, failed-check, Fault_Explanation, Expert_Reveal templates, lay safety sentence, control labels). No record id in any string
    - `src/guided/storyTimeline.ts`: `STORY_TIMELINE` (replay 5.0 s, alarm 1.0 s, 1.3 s per sensor capped at 4) and pure `phaseStart(timeline, channelCount)`
    - _Requirements: 3.2, 3.3, 3.5, 5.1, 5.3, 5.4, 5.5, 9.7, 13.2_
  - [x] 1.2 Add design-quality tokens to `src/theme.css`
    - Type-scale, `--ease-spring`, `--dur-reveal`, `--focus-ring`, `--hc-*` tokens from `.kiro/steering/design-quality.md`
    - _Requirements: 18.1, 18.2, 18.3, 18.8_
  - [ ]* 1.3 Write property test for the timing budget
    - **Property 7: Timing budget holds for 1-4 channels**
    - **Validates: Requirements 3.8**
  - [ ]* 1.4 Write contrast unit test for every design-quality token pair
    - _Requirements: 18.4, 18.5_

- [ ] 2. Alibi selection and runtime case verification
  - [-] 2.1 Implement `src/guided/alibiChannel.ts` and `src/guided/caseVerifier.ts`
    - `selectAlibi(explanation)`, `faultTarget(explanation, record)` with `gridTargetChannel` fallback
    - `PREFERRED_DEFAULT_ID = "a279l"`, `defaultCheck`, `arrestCheck`, `verifyDefault` and `verifyArrest` with injected `load`/`analyse`, manifest-order fallback, records loaded one at a time, one `console.warn` on fallback, Expert_Label never displayed
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 2.10, 14.2, 14.4, 21.2_
  - [~] 2.2 Write property test: default case only if verified at runtime
    - **Property 2 (P-G2): Default case is verified at runtime**
    - `src/guided/__tests__/caseVerifier.property.test.ts`, fast-check ≥100 runs, generated manifests with stubbed engine results per record
    - **Validates: Requirements 2.2, 2.6, 2.7**

- [ ] 3. Plain-English templates and annotation model
  - [~] 3.1 Implement `src/guided/plainText.ts` and `src/guided/annotationModel.ts`
    - `verdictHeadline`, `secondaryLabel`, `reasonLine` (≤20 words, unknown rule id → `rule.text` with "technical detail" marker), `sensorStatus`, `summaryAnnotation`, `failedCheckPhrase`, `faultExplanation` (≤40 words), `expertReveal`, `problemStatistic(manifest)`
    - Annotation model from `detectBeats` beat times, Channel_Reports, samples and `EVIDENCE_WINDOW`/`GAP_LIMIT_SEC`/`ONSET_SEC`: "Signal lost here" (longest NaN run ≥0.5 s), "No heartbeat for X s", "Alarm fired here", "Proof of heartbeat"; max 3 at once, ≤10 words each
    - Keyed only by engine values, filled only from engine, manifest or sample values
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.10, 8.4, 9.3, 11.1-11.7, 11.9, 12.3, 12.4_
  - [~] 3.2 Write property test: no hardcoded results text
    - **Property 1 (P-G1): Everything displayed is derived, nothing stored**
    - Real records from `public/data/` plus generated Explanations; every number and verdict phrase equals the engine value as rounded; static scan that `src/guided/**` imports engine values only from `src/engine/index.ts` and defines no detector, trust check, rule, possession or metric formula
    - **Validates: Requirements 2.8, 7.8, 8.5, 9.1, 9.3, 9.6**
  - [~] 3.3 Write property test: fault explanations match the engine
    - **Property 3 (P-G3): Fault explanations match the engine**
    - "changed" exactly when verdicts differ; only checks present in the faulted target report; remaining proof only a channel trusted in the faulted Explanation
    - **Validates: Requirements 11.1, 11.8**
  - [~] 3.4 Write property test: "false alarm" never in a Banshee verdict
    - **Property 4 (P-G4): No "false alarm" in Banshee text, no claim words anywhere**
    - All templates × arbitrary engine-valued slots, plus every `strings.ts` entry by tag
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.5**
  - [ ]* 3.5 Write property tests for verdict naming/invariance and reasoning rows
    - **Property 6: Verdict naming and label/split invariance** (Validates: Requirements 4.7, 9.5)
    - **Property 8: One reasoning row per channel report** (Validates: Requirements 8.5)

- [ ] 4. Guided view, Problem_Step and Expert_Mode wiring
  - [~] 4.1 Add guided state, Problem_Step and Expert_Mode
    - `src/state.ts`: `"guided"` view as initial view, `GuidedState`, `guidedReturn`, the guided actions, `openExpert`/`closeExpert` restoring step, case and fault
    - `src/guided/GuidedStory.tsx` (reducer-driven step switch) and `src/guided/steps/ProblemStep.tsx`: wordmark, problem sentence with runtime Problem_Statistic, "Play the alarm" (disabled with text reason while verifying; unlocks audio in the gesture), unavailable and load-error messages
    - `src/guided/ExpertMode.tsx`: renders the existing TopBar and views unchanged; `src/App.tsx` branches on `view === "guided"`; Expert_Mode_Control (`aria-expanded`) and `Footer` on every step; hotkeys `1`-`4` open Expert_Mode at the matching scene, ignored in text inputs; `M` mute with text state
    - _Requirements: 1.1-1.6, 2.5, 15.1, 15.2, 15.4, 15.5, 15.6, 15.7, 16.6, 16.7, 19.4, 19.5, 21.1, 21.5_
  - [~] 4.2 Write Expert_Mode reachability test
    - **Expert Mode keeps every haunted-ward capability reachable** (design reachability walk)
    - jsdom from initial state: through the Expert_Mode_Control reach Ward (record picker, replay speeds), Possession Lab (naive comparison, full parameters), Verification Grid, Horde, and close back to the same story state
    - **Validates: Requirements 15.2, 15.3, 15.4, 15.8**

- [ ] 5. Replay, alarm and investigation
  - [~] 5.1 Build `ReplayStep`, `InvestigationStep`, `Annotations.tsx`, `LiveRegion.tsx`
    - Compose `MonitorCanvas` at 6× (30 s in 5.0 s), alarm "Heart stopped" / ASYSTOLE with tone at Onset, per-sensor results paced by `STORY_TIMELINE`, HTML annotation overlay with text plus shape, canvas text alternative, "Skip to verdict" reaching the same end state and audio
    - Live_Region: "Alarm: heart stopped" once, verdict and fault announcements
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.9, 7.2-7.7, 7.9, 16.2, 16.4, 16.8_
  - [ ]* 5.2 Write unit tests for phase order, Skip and the Live_Region
    - Fake timers; alarm announced once; Skip end state equals unskipped
    - _Requirements: 3.1, 3.9, 16.3, 16.4_

- [ ] 6. Verdict, reasoning, terms and Expert_Reveal
  - [~] 6.1 Build `VerdictStep`, `ReasoningStep`, `TermChip.tsx`, `Toggletip.tsx`, `ExpertReveal`
    - Verdict_Headline as largest text, Reason_Line, Display_Label secondary, icon plus colour, wail only on RETAIN; reasoning rows in Explanation order with alibi row marked; toggletips by click/tap/Enter/Space, Escape and outside click close and return focus, `aria-describedby`, kept in viewport; "What did the experts say?" as a separate panel; "Replay" control
    - _Requirements: 3.6, 3.10, 4.1-4.9, 5.2, 5.6, 5.7, 6.1-6.6, 8.1-8.4, 12.1-12.5, 16.3_
  - [~] 6.2 Write property test: expert label never visible before the verdict
    - **Property 5 (P-G5): Expert label is invisible before the verdict**
    - Render every pre-verdict state for generated cases and labels; scan text, accessible names, titles and toggletip content
    - **Validates: Requirements 12.1, 12.6**
  - [ ]* 6.3 Write unit tests for Term_Definition toggletips
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [ ] 7. Challenge_Step and real cardiac arrest
  - [~] 7.1 Build `ChallengeStep` and `RealArrestControl`
    - Four Guided_Faults with technical labels, Fault_Target preselected by `faultTarget`, channel picker by Plain_Term, `PossessionConfig` from `GRID_CONDITION` through `analysePossessed`, result within 1.0 s, violet trace with "Faulted: <name>" text, "Reset", wail on RETAIN, lay safety sentence within 1.0 s of the verdict
    - "Now watch a real cardiac arrest" via `verifyArrest`, same story order and timing, return to the Default_Case, hidden with a message when unavailable
    - _Requirements: 3.7, 10.1-10.10, 11.10, 14.1-14.6, 20.2_
  - [ ]* 7.2 Write unit tests for faults and the arrest step
    - Clean record unchanged after a fault; Reset restores clean verdict
    - _Requirements: 10.7, 10.8, 14.3_

- [ ] 8. Polish: motion, accessibility paths, layout and audio
  - [~] 8.1 Apply design-quality rules to the guided screens
    - Guided styles via `src/theme.css` tokens: spring transitions and ≤600 ms stagger, `scale(0.96)` press, `:focus-visible` ring, reduced-motion (opacity ≤150 ms, stepping cursor on a fully drawn trace), reduced-transparency opaque panels, more-contrast `--hc-*` tokens without glow, no overlap or scroll at 1920×1080 and 1440×900, no clipping at 1280×720
    - `audio.stopAll()` on step restart, fault apply/reset, Expert_Mode open/close
    - _Requirements: 3.11, 16.1, 16.5, 17.1-17.4, 18.2-18.8, 19.1, 19.2, 19.3_
  - [ ]* 8.2 Write reduced-motion and word-budget unit tests
    - Mocked `matchMedia` shows no glitch, pulse or spring classes; ≤90 words read from Problem_Step to the lay safety sentence for the Default_Case
    - _Requirements: 17.1, 20.1, 20.3_

- [~] 9. Final checkpoint: tests, build, walkthrough and interface review
  - `npm test`, `npm run build` and `npm run bench` pass; `git diff` on `src/engine/` is empty from this work
  - Write `notes/guided-walkthrough.md`: what a first-time viewer sees and reads at 5, 10, 20 and 30 seconds, judged against the acceptance criterion (problem, solution, outcome, safety mechanism understood); include the four-question hallway script (Req 20.4)
  - Run a better-interface review of every guided screen against `.kiro/steering/design-quality.md` (checklist, keyboard-only then screen-reader walk, severity escalation); fix every Critical/High finding before closing and record the findings in the walkthrough note
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 9.6, 18.7, 20.1, 20.2, 20.4, OA_

## Notes

- Tasks marked `*` are optional. Required tests: Properties 1-5 (tasks 3.2, 3.3, 3.4, 2.2, 6.2, fast-check, ≥100 runs, tagged `// Feature: guided-experience, Property N: <text>`) and the Expert_Mode reachability test (4.2).
- A failing property is fixed in UI code. Never weaken a property, generator or range.
- Never "false alarm" in a Banshee verdict, reason, annotation or fault explanation; never "safe" or "proven".
- Hallway test runs (Req 20.5) are manual and not tasks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3", "3.4", "3.5", "4.1"] },
    { "id": 4, "tasks": ["4.2", "5.1"] },
    { "id": 5, "tasks": ["5.2", "6.1"] },
    { "id": 6, "tasks": ["6.2", "6.3", "7.1"] },
    { "id": 7, "tasks": ["7.2", "8.1"] },
    { "id": 8, "tasks": ["8.2"] },
    { "id": 9, "tasks": ["9"] }
  ]
}
```
