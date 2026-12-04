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

- [x] 2. Alibi selection and runtime case verification
  - [x] 2.1 Implement `src/guided/alibiChannel.ts` and `src/guided/caseVerifier.ts`
    - `selectAlibi(explanation)`, `faultTarget(explanation, record)` with `gridTargetChannel` fallback
    - `PREFERRED_DEFAULT_ID = "a279l"`, `defaultCheck`, `arrestCheck`, `verifyDefault` and `verifyArrest` with injected `load`/`analyse`, manifest-order fallback, records loaded one at a time, one `console.warn` on fallback, Expert_Label never displayed
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 2.10, 14.2, 14.4, 21.2_
  - [x] 2.2 Write property test: default case only if verified at runtime
    - **Property 2 (P-G2): Default case is verified at runtime**
    - `src/guided/__tests__/caseVerifier.property.test.ts`, fast-check ≥100 runs, generated manifests with stubbed engine results per record
    - **Validates: Requirements 2.2, 2.6, 2.7**

- [x] 3. Plain-English templates and annotation model
  - [x] 3.1 Implement `src/guided/plainText.ts` and `src/guided/annotationModel.ts`
    - `verdictHeadline`, `secondaryLabel`, `reasonLine` (≤20 words, unknown rule id → `rule.text` with "technical detail" marker), `sensorStatus`, `summaryAnnotation`, `failedCheckPhrase`, `faultExplanation` (≤40 words), `expertReveal`, `problemStatistic(manifest)`
    - Annotation model from `detectBeats` beat times, Channel_Reports, samples and `EVIDENCE_WINDOW`/`GAP_LIMIT_SEC`/`ONSET_SEC`: "Signal lost here" (longest NaN run ≥0.5 s), "No heartbeat for X s", "Alarm fired here", "Proof of heartbeat"; max 3 at once, ≤10 words each
    - Keyed only by engine values, filled only from engine, manifest or sample values
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.10, 8.4, 9.3, 11.1-11.7, 11.9, 12.3, 12.4_
  - [x] 3.2 Write property test: no hardcoded results text
    - **Property 1 (P-G1): Everything displayed is derived, nothing stored**
    - Real records from `public/data/` plus generated Explanations; every number and verdict phrase equals the engine value as rounded; static scan that `src/guided/**` imports engine values only from `src/engine/index.ts` and defines no detector, trust check, rule, possession or metric formula
    - **Validates: Requirements 2.8, 7.8, 8.5, 9.1, 9.3, 9.6**
  - [x] 3.3 Write property test: fault explanations match the engine
    - **Property 3 (P-G3): Fault explanations match the engine**
    - "changed" exactly when verdicts differ; only checks present in the faulted target report; remaining proof only a channel trusted in the faulted Explanation
    - **Validates: Requirements 11.1, 11.8**
  - [x] 3.4 Write property test: "false alarm" never in a Banshee verdict
    - **Property 4 (P-G4): No "false alarm" in Banshee text, no claim words anywhere**
    - All templates × arbitrary engine-valued slots, plus every `strings.ts` entry by tag
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.5**
  - [ ]* 3.5 Write property tests for verdict naming/invariance and reasoning rows
    - **Property 6: Verdict naming and label/split invariance** (Validates: Requirements 4.7, 9.5)
    - **Property 8: One reasoning row per channel report** (Validates: Requirements 8.5)

- [x] 4. Guided view, Problem_Step and Expert_Mode wiring
  - [x] 4.1 Add guided state, Problem_Step and Expert_Mode
    - `src/state.ts`: `"guided"` view as initial view, `GuidedState`, `guidedReturn`, the guided actions, `openExpert`/`closeExpert` restoring step, case and fault
    - `src/guided/GuidedStory.tsx` (reducer-driven step switch) and `src/guided/steps/ProblemStep.tsx`: wordmark, problem sentence with runtime Problem_Statistic, "Play the alarm" (disabled with text reason while verifying; unlocks audio in the gesture), unavailable and load-error messages
    - `src/guided/ExpertMode.tsx`: renders the existing TopBar and views unchanged; `src/App.tsx` branches on `view === "guided"`; Expert_Mode_Control (`aria-expanded`) and `Footer` on every step; hotkeys `1`-`4` open Expert_Mode at the matching scene, ignored in text inputs; `M` mute with text state
    - _Requirements: 1.1-1.6, 2.5, 15.1, 15.2, 15.4, 15.5, 15.6, 15.7, 16.6, 16.7, 19.4, 19.5, 21.1, 21.5_
  - [x] 4.2 Write Expert_Mode reachability test
    - **Expert Mode keeps every haunted-ward capability reachable** (design reachability walk)
    - jsdom from initial state: through the Expert_Mode_Control reach Ward (record picker, replay speeds), Possession Lab (naive comparison, full parameters), Verification Grid, Horde, and close back to the same story state
    - **Validates: Requirements 15.2, 15.3, 15.4, 15.8**

- [ ] 5. Replay, alarm and investigation
  - [x] 5.1 Build `ReplayStep`, `InvestigationStep`, `Annotations.tsx`, `LiveRegion.tsx`
    - Compose `MonitorCanvas` at 6× (30 s in 5.0 s), alarm "Heart stopped" / ASYSTOLE with tone at Onset, per-sensor results paced by `STORY_TIMELINE`, HTML annotation overlay with text plus shape, canvas text alternative, "Skip to verdict" reaching the same end state and audio
    - Live_Region: "Alarm: heart stopped" once, verdict and fault announcements
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.9, 7.2-7.7, 7.9, 16.2, 16.4, 16.8_
  - [ ]* 5.2 Write unit tests for phase order, Skip and the Live_Region
    - Fake timers; alarm announced once; Skip end state equals unskipped
    - _Requirements: 3.1, 3.9, 16.3, 16.4_
  - [ ] 5.3 Amendment A rework of built screens
    - Reword guided copy in `src/strings.ts` to drop Staging_Words ("story", "guided", "demo", "scene", "walkthrough", "let's", "imagine", "step N of M"); internal identifiers stay out of visible text, accessible names and titles
    - Reword `hotkeys.scene1`-`hotkeys.scene4` by content (e.g. "1 Pulse on another sensor", "2 Every sensor silent", "3 Fault on a true alarm", "4 Results and stress test")
    - Landing primary control "Play the alarm" becomes "Check this alarm" (still unlocks Web Audio in the same gesture and starts the replay); "Skip to verdict" kept
    - Provenance line on the landing view: Selected_Record id, its sensors by Plain_Term, "Real ICU recording, PhysioNet/Computing in Cardiology Challenge 2015"; Default_Case gets no badge or highlight
    - Replay label "Replaying the real 30 seconds before the alarm, at 6× speed" while the replay runs
    - Scrub rendered copy in `ProblemStep`, `ReplayStep`, `InvestigationStep`, `Annotations`, `LiveRegion` and `ExpertMode` for Staging_Words
    - _Requirements: A1, A2.1, A2.5, A4, A6_
  - [ ] 5.4 Write property test: no staging words
    - **Property 9: No staging words** (required)
    - `src/guided/__tests__/stagingWords.property.test.ts`, fast-check ≥100 runs: every UI_String in `src/strings.ts` (every tag) and the rendered DOM text, accessible names and titles of the default view contain no Staging_Words (case-insensitive whole words) and no "step N of M"
    - **Validates: Requirements A1.1, A1.3, A1.4**

- [ ] 6. Verdict, reasoning, terms and Expert_Reveal
  - [-] 6.1 Build `VerdictStep`, `ReasoningStep`, `TermChip.tsx`, `Toggletip.tsx`, `ExpertReveal`
    - Verdict_Headline as largest text, Reason_Line, Display_Label secondary, icon plus colour, wail only on RETAIN; reasoning rows in Explanation order with alibi row marked; toggletips by click/tap/Enter/Space, Escape and outside click close and return focus, `aria-describedby`, kept in viewport; "What did the experts say?" as a separate panel; "Replay" control (superseded copy: see 6.4)
    - _Requirements: 3.6, 3.10, 4.1-4.9, 5.2, 5.6, 5.7, 6.1-6.6, 8.1-8.4, 12.1-12.5, 16.3_
  - [~] 6.2 Write property test: expert label never visible before the verdict
    - **Property 5 (P-G5): Expert label is invisible before the verdict**
    - Render every pre-verdict state for generated cases and labels; scan text, accessible names, titles and toggletip content
    - **Validates: Requirements 12.1, 12.6**
  - [ ]* 6.3 Write unit tests for Term_Definition toggletips
    - _Requirements: 6.1, 6.2, 6.3, 6.4_
  - [ ] 6.4 Add "Check again" and live timing
    - Restart control labelled "Check again" (replaces "Replay"); restarts the check for the Selected_Record and stops sound
    - `src/guided/liveTiming.ts`: `timedAnalyse(key, run)` measures `performance.now()` around the first un-memoised `analyse`/`analysePossessed` call per key (`recordId` + fault config or `clean`); repeat calls return the first measurement
    - Verdict view shows "Analysed in your browser in N ms · S samples"; S is the sum of channel `samples.length` (faulted record when a fault is applied); no constant or stored value
    - _Requirements: A4.4, A5.1, A5.2, A5.3_
  - [ ] 6.5 Write unit test for live timing
    - Stubbed `performance.now()` and two records of different length: N equals the stubbed elapsed time of the first call, repeat calls keep it, S differs per record and equals the summed sample count
    - _Requirements: A5.3_

- [ ] 7. Challenge_Step, recording picker and any-record flow
  - [ ] 7.1 Build `ChallengeStep` and `RecordPicker`
    - `ChallengeStep`: "Try to fool Banshee" with the four Guided_Faults and technical labels, Fault_Target preselected by `faultTarget`, channel picker by Plain_Term, `PossessionConfig` from `GRID_CONDITION` through `analysePossessed`, result within 1.0 s, violet trace with "Faulted: <name>" text, "Reset", wail on RETAIN, lay safety sentence within 1.0 s of the verdict
    - No `RealArrestControl` and no "Now watch a real cardiac arrest" control (Req 14 withdrawn); `verifyArrest` stays as a pure tested function with no UI caller
    - `src/guided/RecordPicker.tsx`: native `<select>` labelled "Choose a recording", every manifest record in manifest order with its id and one chip per sensor by Plain_Term; never reads or shows label or split; "Random recording" picks `manifest[seed % n]` with a seed hashed from the click (`event.timeStamp` mixed with `performance.now()`)
    - `src/state.ts`: replace `storyCase` with `caseId` and `guided/switchCase` with `guided/selectRecord(id)`, which resets to the landing state (`problem`, phase 0, no fault, reveal closed, `verifying`) and loads the record lazily; `verifyDefault` supplies only the initial `caseId`
    - Any manifest record runs end to end: replay, alarm, per-sensor checks with Annotations, verdict, reasons, Challenge_Step and Expert_Reveal, showing the engine's verdict as returned (including RETAIN on non-asystole labels)
    - Expert Mode hotkey `2`: pick the first record in manifest order whose manifest label is true, with no `verifyArrest` call
    - _Requirements: 3.7, 10.1-10.10, 11.10, 20.2, A2.2, A2.3, A2.4, A2.5, A3.1, A3.2, A7.1, A7.2, A7.3, A8.1, A8.2_
  - [ ]* 7.2 Write unit tests for faults, record selection and hotkey 2
    - Clean record unchanged after a fault; Reset restores clean verdict; `guided/selectRecord` resets state; picker shows no label or split; hotkey `2` picks the first label-true record and never calls `verifyArrest`
    - _Requirements: 10.7, 10.8, A2.2, A7.3_
  - [ ] 7.3 Write property test: templates complete for every manifest record
    - **Property 10: Templates complete for every manifest record** (required)
    - `src/guided/__tests__/templates.property.test.ts`, fast-check ≥100 runs over the manifest's channel combinations (1-4 channels, any ECG/ABP/PLETH mix), all Verdicts and all Decision_Rule ids, generated Channel_Report fields including null heart rate and missing alibi; every filled Reason_Line, summary Annotation, Reasoning_Step sentence, Fault_Explanation and Expert_Reveal has every slot filled and no empty slot, "undefined", "null" or "NaN"
    - **Validates: Requirements A3.1, A3.2, A3.3**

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
  - Write `notes/guided-walkthrough.md`: what a first-time viewer sees and reads at 5, 10, 20 and 30 seconds, on the default recording and on one other real recording chosen with the Recording_Picker, judged against the acceptance criterion (problem, solution, outcome, safety mechanism understood); include the four-question hallway script (Req 20.4)
  - Run a better-interface review of every guided screen against `.kiro/steering/design-quality.md` (checklist, keyboard-only then screen-reader walk, severity escalation); fix every Critical/High finding before closing and record the findings in the walkthrough note
  - Final report includes one real engine output (verdict, Reason_Line, timing line) for a non-default recording
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 9.6, 18.7, 20.1, 20.2, 20.4, OA, A3.1, A9.1_

## Notes

- Tasks marked `*` are optional. Required tests: Properties 1-5, 9 and 10 (tasks 3.2, 3.3, 3.4, 2.2, 6.2, 5.4, 7.3, fast-check, ≥100 runs, tagged `// Feature: guided-experience, Property N: <text>`), the Expert_Mode reachability test (4.2) and the live-timing unit test (6.5).
- Amendment A (product owner, 19:50 IST) wins over earlier copy: "Check this alarm", "Check again", no Staging_Words, no real-arrest control.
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
    { "id": 5, "tasks": ["5.2", "5.3"] },
    { "id": 6, "tasks": ["5.4", "6.1"] },
    { "id": 7, "tasks": ["6.2", "6.3", "6.4"] },
    { "id": 8, "tasks": ["6.5", "7.1"] },
    { "id": 9, "tasks": ["7.2", "7.3", "8.1"] },
    { "id": 10, "tasks": ["8.2"] },
    { "id": 11, "tasks": ["9"] }
  ]
}
```
