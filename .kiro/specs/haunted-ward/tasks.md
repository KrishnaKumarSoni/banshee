# Implementation Plan: haunted-ward

## Overview

Build the Banshee UI in TypeScript (Vite + React, strict) along the demo's critical path. Every step leaves a working app: shell and Ward (scenes 1-2), then Possession Lab (scene 3), Verification Grid (scene 4a), Horde (scene 4b), polish, hotkeys and scene presets, then deploy.

The UI is a presentation layer. It imports everything it shows from `src/engine/index.ts` (`decode`, `decide`, `naiveFilter`, `detectBeats`, `DISPLAY_LABELS`, `disconnect`, `noise`, `freeze`, `ghostPulse`, `GRID_POSSESSIONS`, `ATTACK_FAMILIES`, `computeMetrics`, `runHorde` and the types in design A2) or from `public/results/benchmark.json`. **Engine dependency rule for every task:** if a needed alibi-engine export is missing or has a different shape, stop and report the missing export and the task that needs it. Never re-implement beat detection, trust checks, decision rules, possessions or metric formulas in the UI. If the engine uses a different name for an export, follow the engine (requirements Assumption 1, design A1).

All user-visible copy lives in `src/strings.ts`. Task 1.1 creates every copy key listed in the requirements and design up front, so later tasks only read keys. Only tasks 13.1 and 13.5 add keys (scene captions).

## Tasks

- [x] 1. App shell, strings, start screen and minimal audio
  - [x] 1.1 Create the strings module and theme tokens
    - `src/strings.ts`: `STRINGS: Record<StringKey, { text; tag: "ui" | "metric" | "legend" }>` and `t(key, vars?)` with template substitution
    - Include all copy for every view: start screen, disclaimer, PhysioNet attribution with ODC-By link text, Expert_Label phrases, witness classes, the six plain-language check phrases, "X of N true alarms missed", "No counterexample found in X attacks", "No benchmark results yet. Run `npm run bench`.", Lab headline, mute indicator states ("SOUND ON", "MUTED", "SOUND UNAVAILABLE"), grid legends, error messages
    - "false alarm" only in entries tagged `metric` or `legend`; no "safe" or "proven" anywhere
    - `src/theme.css`: CSS custom properties from the design token table
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 13.1, 13.2_

  - [x] 1.2 Write property test for honest wording
    - **Property 4: Honest wording**
    - `src/__tests__/strings.property.test.ts`, fast-check, `numRuns ≥ 100`, numeric substitutions arbitrary
    - Also scans `DISPLAY_LABELS` values. Engine dependency: `DISPLAY_LABELS`
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.5**

  - [x] 1.3 Build the app shell
    - `src/App.tsx`: one `useReducer` with the `AppState` from the design (views `start | ward | lab | grid | horde`), view switch, TopBar with wordmark and view tabs
    - `src/components/Footer.tsx`: disclaimer and attribution on every view after the start screen
    - `src/main.tsx` imports `theme.css` and `styles.css`; `src/styles.css` holds the CSS grid shell layout
    - _Requirements: 1.4, 13.4_

  - [x] 1.4 Implement the minimal Audio_Engine
    - `src/audio/AudioEngine.ts`: one `AudioContext`, `unlock()`, `setMuted()`, `muted`, `stopAll()`, graph `voiceGain → masterGain → destination`
    - `playAlarmTone()` and `playWail()` as short placeholder synthesized beeps (full synthesis in task 11.1)
    - If `AudioContext` is unavailable, every call is a no-op and the state reports "unavailable"
    - _Requirements: 1.2, 10.1, 10.5, 10.6_

  - [x] 1.5 Build the "Enter the ward" screen and wire audio
    - `src/views/StartScreen.tsx`: wordmark, tagline line, disclaimer, attribution with ODC-By link, one keyboard-operable "Enter the ward" button
    - Click handler calls `unlock()` then switches to the Ward_View
    - `App.tsx`: one `keydown` listener that ignores events from `input`, `textarea`, `select` or contenteditable targets; `M` toggles mute; TopBar mute indicator with text
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 10.5, 12.7_

  - [ ]* 1.6 Write unit tests for start screen and shell
    - jsdom + `react-dom/client` + `act`; mocked `AudioContext`
    - Start screen content, Enter unlocks audio and opens Ward_View, disclaimer and attribution present on every view, `M` toggles indicator
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 10.5_

- [x] 2. Ward data layer and engine adapters
  - [x] 2.1 Implement relative paths and the record store
    - `src/data/paths.ts`: URLs built relative to `document.baseURI` / `import.meta.env.BASE_URL`, never a leading `/`
    - `src/data/dataStore.ts`: `loadManifest()`, `loadRecord(id)` fetch → engine `decode` → session cache; rejects with `RecordLoadError { id, reason }` and does not cache failures
    - Engine dependency: `decode`, `ProcessedRecord`
    - _Requirements: 2.1, 2.2, 2.5, 2.6_

  - [x] 2.2 Implement the engine adapter `analysis.ts`
    - `src/data/analysis.ts`: `toEngineInput(rec)` returns only `{ recordId, channels }`; `analyse(rec)` memoized by `recordId|possessionKey` calls `decide`, `naiveFilter`, `detectBeats` per channel; `bannerText(v)` returns `DISPLAY_LABELS[v]`
    - If `decide` throws, return an error result that renders "Engine error" and no verdict banner
    - Engine dependency: `decide`, `naiveFilter`, `detectBeats`, `DISPLAY_LABELS`, `EngineInput`, `Verdict`, `Explanation`
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [x] 2.3 Write property test for the verdict banner
    - **Property 1: Verdict banner equals the engine display label**
    - `src/data/__tests__/analysis.property.test.ts`; seeded synthetic records (engine generators if exported) plus records from `public/data/` when present, clean and possessed
    - **Validates: Requirements 4.5, 4.6, 5.3, 5.5**

  - [x] 2.4 Write property test for label and split invariance
    - **Property 2: The UI never shows the engine the answer**
    - `src/data/__tests__/answerBlind.property.test.ts`; asserts `toEngineInput` keys are exactly `recordId` and `channels`, and banner text, rule id/text and Witness_Card view models are identical after changing Label or Split
    - **Validates: Requirements 5.4, 5.6**

  - [x] 2.5 Implement witness classification and the Witness_Card view model
    - `src/ui/witness.ts`: `witnessClass(report)` (trusted → "Alibi witness", else silentWitness → "Silent witness", else "No evidence"), `checkPhrase(n)` from `strings.ts`, `witnessCardModel(report)` with HR "—" when null and longest gap to one decimal
    - Reads engine `ChannelReport` fields only
    - _Requirements: 4.3_

  - [x] 2.6 Write property test for witness class mapping
    - **Property 3: Witness class mapping is total and faithful**
    - `src/ui/__tests__/witness.property.test.ts` over arbitrary `ChannelReport` values
    - **Validates: Requirements 4.3**

  - [ ]* 2.7 Write unit tests for the record store
    - Mocked `fetch`: manifest plus one record loaded lazily, cache hit, failed load names the id and leaves the previous record usable
    - _Requirements: 2.1, 2.2, 2.5_

- [x] 3. Ward view: monitor replay, alibi check and verdict (scenes 1-2)
  - [x] 3.1 Build the Record_Picker
    - `src/components/RecordPicker.tsx`: filter by id substring, Expert_Label (all / true asystole / not asystole) and Split (all / dev / test); list id, Expert_Label, Split and channel roles from the manifest
    - _Requirements: 2.3, 2.4_

  - [x] 3.2 Implement pure Monitor geometry helpers
    - `src/ui/monitorGeometry.ts`: min/max decimation per pixel column with NaN runs as path breaks, `visibleTicks(beats, cursor)`, `longGaps(beats)` over the Evidence_Window [14.0, 30.0) including window-start and onset edges, `displayHr(beats, cursor)` over the last 10 s
    - Display geometry over engine beat times only; decides nothing
    - _Requirements: 3.4, 3.6, 3.7, 3.8_

  - [ ]* 3.3 Write property test for Monitor geometry
    - **Property 10: Monitor geometry is faithful to engine output**
    - **Validates: Requirements 3.6, 3.7, 3.8**

  - [x] 3.4 Build `MonitorCanvas`
    - `src/components/MonitorCanvas.tsx`: one canvas, one rAF loop stopped on unmount and pause, DPR-aware via `ResizeObserver`
    - Cached static layer: grid, labelled Evidence_Window and Reference_Segment fills, `Path2D` per channel; per frame clip to cursor, glow pass then crisp pass; ECG green, ABP coral, PLETH cyan; channel name and role labels
    - Beat ticks and Long_Gap highlights for times ≤ cursor; live "HR (display)" numerics in monospace
    - Accept an optional possessed channel and start time prop (violet stroke added in task 5.4)
    - Commit cursor to React state at most every 100 ms
    - _Requirements: 3.1, 3.2, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [x] 3.5 Build the case-file report components
    - `src/components/WitnessCard.tsx` from `witnessCardModel`
    - `src/components/VerdictBanner.tsx` showing `bannerText(verdict)`; RETAIN in alarm red, SUPPRESS in `--calm`; verdict always as text
    - `src/components/AlibiReport.tsx`: case number (record id), witness statements in Explanation order with progressive reveal count, Decision_Rule text and id, verdict, "Expert label: true asystole" / "Expert label: not asystole"
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 5.3, 13.7_

  - [x] 3.6 Build the Ward_View and the alibi check sequence
    - `src/views/WardView.tsx`: Record_Picker, MonitorCanvas, replay controls (play/pause/restart, 1×/2×/3×/6×, default 3×), Skip, "ASYSTOLE" indicator, AlibiReport
    - State machine `idle → sweeping → alarm → witnesses(i) → rule → verdict`: alarm tone at onset, first card after 600 ms, cards 400 ms apart, then rule, then banner
    - RETAIN: `playWail()` once, red edge pulse; SUPPRESS: calm state. Skip reaches the same end state and runs end effects once
    - `stopAll()` on every view change and new sequence; load errors and engine errors shown without a verdict banner
    - Wire into `App.tsx`; Space toggles play/pause in the Ward_View
    - _Requirements: 2.5, 3.2, 3.3, 4.1, 4.2, 4.4, 4.5, 4.6, 4.8, 10.4, 10.6, 12.6_

  - [ ]* 3.7 Write unit tests for the alibi sequence
    - Fake timers: alarm at onset, cards ≥ 300 ms apart, rule then banner, Skip end state equals unskipped end state, wail only on RETAIN
    - _Requirements: 4.1, 4.2, 4.4, 4.8, 10.4_

  - [ ]* 3.8 Write the UI-logic guard test
    - Scans `src/` outside `src/engine/` for engine-only logic (metric formulas such as `tn / (tn + fp)`, beat detection, trust checks, possessions) and checks those come from `src/engine/` imports
    - _Requirements: 5.7_

- [x] 4. Checkpoint: Ward works for scenes 1-2
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Possession Lab (scene 3)
  - [x] 5.1 Add possession state and controls
    - `App.tsx` reducer: possession config clamped to Assumption 8 ranges (start 0-30 s on a 0.5 s grid, strength 0-1, rate 30-200 bpm, jitter 0-0.20), fixed seed per session with reroll
    - `src/components/PossessionControls.tsx`: channel of current record, the four `GRID_POSSESSIONS`, start, strength, rate and jitter for ghost pulse, seed display and reroll
    - Engine dependency: `GRID_POSSESSIONS`, `GhostParams`
    - _Requirements: 7.1_

  - [x] 5.2 Extend `analysis.ts` with possession
    - `analysePossessed(clean, config)` calls the chosen `GRID_POSSESSIONS` function with the shown seed, then `decide` and `naiveFilter`; memo key includes the full config; the cached clean record is never mutated
    - Engine dependency: `disconnect`, `noise`, `freeze`, `ghostPulse`, `GRID_POSSESSIONS`
    - _Requirements: 7.2, 7.7, 7.8_

  - [ ]* 5.3 Write property test for Lab ranges and purity
    - **Property 11: Possession Lab stays in range and never mutates the clean record**
    - **Validates: Requirements 7.1, 7.8**

  - [x] 5.4 Build the Possession_Lab view
    - `src/views/PossessionLab.tsx`: controls, MonitorCanvas on the possessed record with the possessed segment stroked in violet from start time to onset, `src/components/VerdictMatrix.tsx` (naive / Banshee × clean / possessed), possessed channel's Witness_Card from the possessed Explanation
    - Full-width headline and `playWail()` only when Expert_Label is true asystole, naive possessed verdict is SUPPRESS and Banshee possessed verdict is RETAIN
    - Wire into `App.tsx` view tabs
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.7, 10.4_

  - [ ]* 5.5 Write property test for wail and headline gating
    - **Property 9: Wail and headline gating**
    - **Validates: Requirements 4.6, 7.6, 10.4**

  - [ ]* 5.6 Write unit tests for the Lab
    - Engine possession called with the shown seed, 2×2 matrix values come from engine calls, possessed card shows the failed check phrase
    - _Requirements: 7.2, 7.3, 7.5_

- [x] 6. Checkpoint: Possession Lab works for scene 3
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Verification Grid (scene 4a)
  - [x] 7.1 Implement benchmark loading and validation
    - `src/data/benchmark.ts`: fetch `results/benchmark.json` by relative path; hand-written `parseBenchmark(json)` returning success or failure without throwing; any mismatch counts as missing
    - Shape follows alibi-engine Requirement 13 (design `Benchmark` type). If the real file differs, follow the engine and report
    - _Requirements: 8.1, 8.7_

  - [ ]* 7.2 Write property test for malformed benchmark input
    - **Property 7: Malformed benchmark fails closed**
    - **Validates: Requirements 8.7**

  - [x] 7.3 Implement the grid view model
    - `src/ui/gridModel.ts`: `buildGrid(benchmark, manifest)` copies metrics per split, condition and filter, "X of N" with N = stored `tp + fn`, FN sweep attacks and missed count, veto dev cost, `generatedAt`; no arithmetic on metrics and no call to `computeMetrics`
    - Cell state lookup (Label + stored Banshee verdict) and the missed-true-alarm list including FN sweep suppressions
    - _Requirements: 8.2, 8.3, 8.5, 8.8_

  - [x] 7.4 Write property test for grid numbers
    - **Property 5: Grid numbers equal benchmark.json**
    - `src/ui/__tests__/gridModel.property.test.ts` with a fast-check `Benchmark` arbitrary
    - **Validates: Requirements 8.2, 8.5, 8.6**

  - [ ]* 7.5 Write property test for cell states and the missed banner
    - **Property 6: Grid cell states and missed-true-alarm banner**
    - **Validates: Requirements 8.3, 8.8, 13.7**

  - [x] 7.6 Build the Verification_Grid view
    - `src/views/VerificationGrid.tsx` and `src/components/RecordStrip.tsx`: metrics table for Banshee and the naive filter, dev and test separately, one Record_Strip per condition with text-labelled cells, MISSED TRUE ALARM in alarm red
    - Hover/focus tooltip with id, Split, Expert_Label, both verdicts and Banshee's rule; activating a cell opens that record in the Ward_View
    - Veto dev cost, FN sweep counts, `generatedAt`; red banner when any true alarm is SUPPRESS; "No benchmark results yet" state when missing
    - Wire into `App.tsx`
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 13.7_

  - [ ]* 7.7 Write unit tests for the grid view
    - Tooltip on hover and focus, click opens Ward_View, missing-file message, rest of app still usable
    - _Requirements: 8.4, 8.7_

- [x] 8. Checkpoint: Verification Grid works for scene 4a
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Unleash the Horde (scene 4b)
  - [ ] 9.1 Implement the Horde worker and client
    - `src/horde/hordeWorker.ts`: on `start`, fetch manifest and all 122 records relative to `baseUrl`, `decode` each, post `loading` progress, then `runHorde({ records, budget, batchSize: 200, seed, onBatch, shouldCancel })` over all 5 `ATTACK_FAMILIES`; post `progress`, `done` (with `partial`) or `error`
    - `src/horde/hordeClient.ts`: `startHorde(budget, seed, onProgress, onDone)` returning `{ stop() }`; stop sets the cancel flag and terminates the worker if no `done` arrives within 2 s
    - Per-family counts only if the engine reports them; never re-derived
    - Engine dependency: `runHorde`, `decode`, `ATTACK_FAMILIES`, `HordeProgress`, `HordeResult`
    - _Requirements: 9.1, 9.8, 9.10, 11.1_

  - [ ] 9.2 Implement the pure Horde display model
    - `src/horde/hordeModel.ts`: folds progress events into display counters (last event wins), final "No counterexample found in X attacks" text with X = last `attacksTried`, Swarm spawn count `ceil(delta / attacksPerGhost)` with `attacksPerGhost = max(1, budget / 2000)` and 300 live ghost cap
    - _Requirements: 9.2, 9.4, 9.6_

  - [ ] 9.3 Write property test for Horde counters
    - **Property 8: Horde display mirrors HordeProgress**
    - `src/horde/__tests__/hordeModel.property.test.ts`
    - **Validates: Requirements 9.2, 9.4, 9.6**

  - [ ] 9.4 Build the Horde_View and Swarm
    - `src/views/HordeView.tsx`: budget picker (1k / 10k / 50k, default 10k), shown seed, Unleash and Stop, load progress, counters with true alarms silenced as the largest number, per-family and P2 counts, budget, seed and elapsed time, partial-run label
    - `src/components/Swarm.tsx`: canvas ghosts spawned only from reported progress, red flash for batches with a counterexample; static progress bar under Reduced_Motion
    - Counterexample cards with record id, Expert_Label, family, channel, start, strength, rate and jitter when present, seed, violated property, and a control that opens it in the Possession_Lab
    - Wire into `App.tsx`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 11.2, 11.3_

  - [ ]* 9.5 Write unit tests for the Horde view
    - Mocked worker: stop triggers `shouldCancel`, counterexample card fields and Lab hand-off, load progress shown
    - _Requirements: 9.7, 9.8, 9.10_

- [ ] 10. Checkpoint: Horde works for scene 4b
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 11. Polish: audio, banshee figure, glitch, reduced motion, layout
  - [ ] 11.1 Implement full alarm tone and Banshee_Wail synthesis
    - `src/audio/AudioEngine.ts`: high-priority alarm burst (10 pulses in a 3 + 2 pattern, 150 ms pulses, 523 Hz with harmonics 2×-4×, repeats every 2.5 s during the alarm phase)
    - Wail: 3 detuned sawtooths, glide 220 → 880 → 330 Hz with vibrato, formant bandpasses shifting "ah" → "ee", reverb from a seeded noise impulse response generated at unlock; no audio files
    - _Requirements: 10.1, 10.2, 10.3, 10.6_

  - [ ]* 11.2 Write unit tests for audio scheduling
    - Mocked `AudioContext`: 3 + 2 pulse schedule, `stopAll()` on view change, muted gain is 0
    - _Requirements: 10.2, 10.5, 10.6_

  - [ ] 11.3 Build the BansheeFigure
    - `src/components/BansheeFigure.tsx`: SVG veiled wraith rising from the ECG-green flatline hem; RETAIN rises with red eyes, SUPPRESS sinks and fades; overlay in WardView
    - _Requirements: 4.5, 4.6_

  - [ ] 11.4 Add glitch and Reduced_Motion handling
    - `src/ui/useReducedMotion.ts` reading `prefers-reduced-motion`
    - MonitorCanvas violet glitch (UI-only `Math.random`, outside `src/engine/`), disabled under Reduced_Motion; no edge pulse, shake or figure motion in WardView (static colour change and static poses); Swarm static bar
    - _Requirements: 4.9, 7.4, 9.5, 13.5_

  - [ ] 11.5 Finish typography and layout
    - `index.html`: Google Fonts links (Cinzel for the wordmark only, JetBrains Mono for numerics, Inter for UI) with `display=swap` and system fallbacks
    - `src/styles.css`: no page scroll and no overlap at 1920×1080; report column 380 px with internal scroll at 1280×720; 2 px focus ring on every control; violet only for possessed channels, alarm red only for alarms, RETAIN and MISSED TRUE ALARM
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.6_

  - [ ]* 11.6 Write contrast and reduced-motion tests
    - Every text/background token pair ≥ 4.5:1; mocked `matchMedia` shows no glitch, pulse or ghost animation classes
    - _Requirements: 13.5, 13.6_

- [ ] 12. Checkpoint: polish complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. Hotkeys and scene presets
  - [ ] 13.1 Create scene presets with placeholder ids
    - `src/scenes.ts`: `ScenePreset` entries `alibi`, `trueAsystole`, `possessionNoise`, `possessionGhost` with placeholder record ids, expected verdicts and possession parameters; captions added to `strings.ts` (no "false alarm")
    - `resolvePreset(preset, manifest)`: missing id → error naming preset and id; after `decide`, verdict different from `expectedVerdict` → show engine verdict and `console.warn` naming the preset
    - _Requirements: 12.1, 12.8, 12.9_

  - [ ] 13.2 Wire hotkeys and the legend
    - `App.tsx`: `1` and `2` open the Ward_View on their presets and start replay; `3` opens the Lab on noise, again on ghost pulse; `4` opens the Grid, again opens the Horde; all hotkeys ignored in editable targets
    - `src/components/HotkeyLegend.tsx`, toggled with `?` and a hide control
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.10_

  - [ ]* 13.3 Write property test for hotkeys while typing
    - **Property 12: Hotkeys are inert while typing**
    - **Validates: Requirements 12.7**

  - [ ]* 13.4 Write unit tests for hotkeys and presets
    - `1`-`4` including second presses, Space, `M`, legend toggle, missing-preset error, expected-verdict mismatch warning
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.8, 12.9_

  - [ ] 13.5 Pick real preset record ids from benchmark results
    - Prerequisite: `public/results/benchmark.json` exists from `npm run bench` (alibi-engine). If it is missing or no record fits a scene, stop and report; do not invent ids
    - Scene 1: not-asystole record, clean condition, Banshee SUPPRESS with rule `alibi-confirmed`, an ECG channel that is no evidence (lead-off) and ABP an Alibi witness
    - Scene 2: true asystole record, clean condition, Banshee RETAIN, every channel silent or no evidence
    - Scene 3: true asystole record where the noise possession on ABP makes the naive filter SUPPRESS while Banshee RETAINs; confirm the same for the ghost-pulse step with the chosen parameters by calling engine `decide` and `naiveFilter`
    - Update ids, parameters and captions in `src/scenes.ts` and `strings.ts`; add a test `src/__tests__/scenes.test.ts` asserting each preset's engine verdict equals `expectedVerdict` and the scene 3 naive verdicts are SUPPRESS
    - _Requirements: 12.2, 12.3, 12.4, 12.9_

- [ ] 14. Deploy
  - [ ] 14.1 Configure the static build and Pages workflow
    - `vite.config.ts`: `base: "./"`; confirm worker and data URLs resolve relative to the base
    - `.github/workflows/pages.yml`: on push to the default branch, checkout, setup-node 20 with npm cache, `npm ci`, `npm test`, `npm run build`, upload `dist/`, deploy-pages; permissions `pages: write`, `id-token: write`, `contents: read`
    - _Requirements: 2.6, 14.1, 14.2, 14.4_

  - [ ] 14.2 Write the README deploy section
    - Steps: create repository, push, Settings → Pages → Source: GitHub Actions
    - PhysioNet/Computing in Cardiology Challenge 2015 attribution with Open Data Commons Attribution License link; "Research prototype, not a medical device"; no "safe" or "proven"
    - _Requirements: 14.3_

  - [ ]* 14.3 Write static checks
    - No leading-`/` fetch paths, no audio files in `src/` or `public/`, no UI component library in `package.json`, `base: "./"` in `vite.config.ts`, workflow and README sections exist
    - _Requirements: 2.6, 10.1, 13.4, 14.1, 14.2, 14.3_

- [ ] 15. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional. Unstarred tests protect correctness and are required: Property 1 (verdict banner equals engine label), Property 2 (label/split invariance), Property 3 (witness class mapping), Property 4 (honest wording), Property 5 (grid numbers equal benchmark.json) and Property 8 (Horde counters equal last progress), plus the preset verification test in 13.5.
- Property tests use fast-check with `numRuns ≥ 100` and carry the comment `// Feature: haunted-ward, Property {n}: {property text}`.
- A failing property is fixed in UI code. Never weaken a property, its generator or its range.
- UI tests use jsdom and `react-dom/client` with `act`; no testing-library.
- Frame-rate, Lab latency and layout checks (Req 3.9, 7.7, 11, 13.3) are manual and are not tasks.
- Never call a verdict a "false alarm" on screen, and never claim clinical safety.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.3", "1.4"] },
    { "id": 2, "tasks": ["1.5"] },
    { "id": 3, "tasks": ["1.2", "1.6", "2.1", "2.5"] },
    { "id": 4, "tasks": ["2.2", "2.6", "2.7", "3.2"] },
    { "id": 5, "tasks": ["2.3", "2.4", "3.3", "3.1"] },
    { "id": 6, "tasks": ["3.4"] },
    { "id": 7, "tasks": ["3.5"] },
    { "id": 8, "tasks": ["3.6"] },
    { "id": 9, "tasks": ["3.7", "3.8"] },
    { "id": 10, "tasks": ["4"] },
    { "id": 11, "tasks": ["5.1", "5.2"] },
    { "id": 12, "tasks": ["5.3", "5.4"] },
    { "id": 13, "tasks": ["5.5", "5.6"] },
    { "id": 14, "tasks": ["6"] },
    { "id": 15, "tasks": ["7.1"] },
    { "id": 16, "tasks": ["7.2", "7.3"] },
    { "id": 17, "tasks": ["7.4", "7.5", "7.6"] },
    { "id": 18, "tasks": ["7.7"] },
    { "id": 19, "tasks": ["8"] },
    { "id": 20, "tasks": ["9.1", "9.2"] },
    { "id": 21, "tasks": ["9.3", "9.4"] },
    { "id": 22, "tasks": ["9.5"] },
    { "id": 23, "tasks": ["10"] },
    { "id": 24, "tasks": ["11.1", "11.3"] },
    { "id": 25, "tasks": ["11.2", "11.4"] },
    { "id": 26, "tasks": ["11.5"] },
    { "id": 27, "tasks": ["11.6"] },
    { "id": 28, "tasks": ["12"] },
    { "id": 29, "tasks": ["13.1"] },
    { "id": 30, "tasks": ["13.2"] },
    { "id": 31, "tasks": ["13.3", "13.4"] },
    { "id": 32, "tasks": ["13.5"] },
    { "id": 33, "tasks": ["14.1", "14.2"] },
    { "id": 34, "tasks": ["14.3"] },
    { "id": 35, "tasks": ["15"] }
  ]
}
```
