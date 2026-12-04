# Requirements Document

## Introduction

`haunted-ward` is the Banshee user interface: everything the judges and the demo video see. It is a static Vite + React + TypeScript app styled as an ICU bedside monitor in a haunted ward. It has five parts: the "Enter the ward" start screen, the Ward (alarm replay, verdict and alibi report, demo scenes 1-2), the Possession Lab (scene 3), the Verification Grid (scene 4a) and Unleash the Horde (scene 4b).

The UI is a presentation layer over the `alibi-engine` spec. It calls the engine API defined in `.kiro/specs/alibi-engine/design.md` (`decode`, `decide`, `naiveFilter`, the Decision_Engine display labels, the Possession functions with `GRID_POSSESSIONS` and `ATTACK_FAMILIES`, `computeMetrics`, `runHorde`) and reads `public/results/benchmark.json` written by `npm run bench`. The UI does not re-implement any beat detection, trust check, decision rule, possession or metric.

Research prototype, not a medical device. Results describe performance on this dataset only.

### Assumptions

1. **Engine API names.** The UI uses the names and types in `alibi-engine/design.md`: `ProcessedRecord`, `Channel`, `EngineInput`, `Verdict` (`"RETAIN" | "SUPPRESS"`), `ChannelReport` (`name`, `role`, `trusted`, `silentWitness`, `failedCheck`, `failedCheckName`, `beatsFound`, `heartRateBpm`, `longestGapSec`), `DecisionRule` (`id`, `text`), `Explanation`, `HordeProgress`, `HordeResult`. Decision_Rule ids are `no-evidence`, `silent-witness-veto`, `alibi-confirmed`, `no-trustworthy-alibi`. If the engine renames an export, the UI follows the engine.
2. **Beat ticks.** Beat times shown on traces come from the engine's `detectBeats` export. The UI computes no beats of its own.
3. **Witness classification for display.** A Channel_Report is shown as "Alibi witness" when `trusted` is true, "Silent witness" when `silentWitness` is true, and "No evidence" otherwise. This mapping reads engine fields only. A channel that is trusted but does not cover the window is still shown as "Alibi witness", and the decisive rule text explains why it did not suffice.
4. **Plain-words check names.** The UI maps each `failedCheck` number 1-6 to a fixed plain-language phrase (for example 1 → "flat or disconnected", 5 → "too regular to be a real heart (ghost pulse)"). The mapping is display text only and changes no logic.
5. **Expert label wording.** The dataset label is shown as "Expert label: true asystole" or "Expert label: not asystole". The phrase "false alarm" appears in no verdict, witness card, alibi report, scene preset caption or headline. It appears only in metric names and grid legends that name the dataset category ("false alarms caught", "retained false alarm"), as the steering Metrics section uses.
6. **Expert label is shown, never used.** The UI reads the record's Label and Split from the manifest for display, filtering and metrics. The UI passes only an `EngineInput` (`recordId`, `channels`) to `decide`.
7. **Replay timing.** Default replay speed is 3× (30 s of signal in 10 s). Offered speeds are 1×, 2×, 3× and 6×.
8. **Possession Lab parameters.** Start time is selectable from Onset-30 s to Onset in 0.5 s steps; strength from 0 to 1; Ghost_Pulse rate from 30 to 200 bpm and jitter from 0% to 20%. Seed is fixed per Lab session and shown, with a "reroll" control. The Lab offers only the four `GRID_POSSESSIONS`; pulse-shaped noise is used only by the Horde.
9. **Horde budget.** Default Horde budget is 10,000 attacks over all 122 records. The user can pick 1,000, 10,000 or 50,000. The seed is shown so a run can be reproduced.
10. **Responsiveness mechanism.** Whether the Horde runs on the main thread with yielding between batches or in a Web Worker is a design decision. The requirement is only the measurable responsiveness in Requirement 11.
11. **Scene presets.** Presets live in `src/scenes.ts`. Real record ids are chosen in a late task from `benchmark.json` results. Until then, presets may hold placeholder ids, and the UI handles a missing preset record per Requirement 12.
12. **Target display.** The primary target is a 1920×1080 browser viewport (demo recording). The minimum supported viewport is 1280×720. Phone layouts are out of scope.
13. **Fonts.** One display face for the BANSHEE wordmark and one monospace face for numerics, loaded from Google Fonts, with system fallbacks so the app still renders offline.
14. **Benchmark file.** The UI reads the `benchmark.json` structure defined by alibi-engine Requirement 13 (per record and condition: both verdicts and Banshee's Decision_Rule; per Split and condition: Requirement 11 metrics for Banshee and the Naive_Filter; FN sweep count; Silent_Witness_Veto dev cost; `generatedAt`).

## Glossary

- **Ward_App**: the whole static browser application defined by this spec.
- **Start_Screen**: the "Enter the ward" screen shown first on load.
- **Ward_View**: the bedside-monitor view that replays one record and shows its verdict (demo scenes 1 and 2).
- **Monitor**: the stacked-trace canvas area in the Ward_View and the Possession Lab.
- **Trace**: one channel's waveform drawn on the Monitor.
- **Sweep**: the animated replay cursor that draws Traces from Onset-30 s to Onset.
- **Onset**: the alarm onset, the end of the 30 s Processed_Record (t = 30.0 s).
- **Evidence_Window**: the last 16.0 s before Onset, [14.0 s, 30.0 s).
- **Reference_Segment**: the first 10 s of the record, [0.0 s, 10.0 s).
- **Long_Gap**: an interval of 4.0 s or more between consecutive beats, or between the Evidence_Window start and the first beat, or between the last beat and Onset.
- **Witness_Card**: the per-channel card that shows one Channel_Report.
- **Alibi_Report**: the case-file panel holding the Witness_Cards, the Decision_Rule, the verdict and the Expert_Label.
- **Expert_Label**: the PhysioNet expert annotation of a record (true asystole or not asystole).
- **Verdict_Banner**: the large verdict text shown after the alibi check.
- **Display_Label**: the verdict text exposed by the Decision_Engine: "BANSHEE SCREAMS: no trustworthy alibi" for RETAIN, "ALIBI CONFIRMED: trusted evidence of pulse" for SUPPRESS.
- **Record_Picker**: the control for choosing a record by id, Expert_Label and Split.
- **Possession_Lab**: the view for applying one Grid_Possession and comparing the Naive_Filter with Banshee.
- **Verification_Grid**: the view showing `benchmark.json` results.
- **Record_Strip**: one row of cells in the Verification_Grid, one cell per record, for one condition.
- **Horde_View**: the view that runs `runHorde` live.
- **Swarm**: the Horde_View animation of ghosts flung at the Monitor.
- **Audio_Engine**: the Web Audio module that synthesizes the monitor alarm tone and the Banshee_Wail.
- **Banshee_Wail**: the synthesized wail played only on RETAIN.
- **Scene_Preset**: an entry in `src/scenes.ts` that sets view, record, possession and parameters for a demo scene.
- **Engine**: the `alibi-engine` modules in `src/engine/`, used through their exported API.
- **Decision_Engine, Naive_Filter, Channel_Report, Decision_Rule, Verdict, Explanation, Possession, Grid_Possession, Attack_Family, Ghost_Pulse, Horde_Runner, Processed_Record, Label, Split, Trusted_Witness, Silent_Witness, Silent_Witness_Veto**: as defined in `.kiro/specs/alibi-engine/requirements.md`.
- **Reduced_Motion**: the state where the browser reports `prefers-reduced-motion: reduce`.
- **Forbidden_Claim_Words**: the words "safe" and "proven", case-insensitive, as whole words.

## Requirements

### Requirement 1: Enter the ward

**User Story:** As a judge, I want a clear start screen, so that I know what Banshee is and its limits before I see any verdict.

#### Acceptance Criteria

1. WHEN the Ward_App loads, THE Ward_App SHALL show the Start_Screen with the BANSHEE wordmark, the line "the alarm that checks for an alibi before it screams", the disclaimer "Research prototype, not a medical device", the PhysioNet/Computing in Cardiology Challenge 2015 attribution with a link to the Open Data Commons Attribution License, and one button labelled "Enter the ward".
2. WHEN the user activates "Enter the ward", THE Audio_Engine SHALL create or resume its Web Audio context.
3. WHEN the user activates "Enter the ward", THE Ward_App SHALL show the Ward_View.
4. THE Ward_App SHALL show the research-prototype disclaimer and the PhysioNet attribution on every view after the Start_Screen.
5. THE "Enter the ward" button SHALL be reachable and activatable with the keyboard (Tab, Enter and Space).

### Requirement 2: Record loading and picking

**User Story:** As a biomedical engineer, I want to find any of the 122 alarms quickly, so that I can inspect the one I care about.

#### Acceptance Criteria

1. WHEN the Ward_View first opens, THE Ward_App SHALL load `manifest.json` and only the Processed_Record files needed for the selected record.
2. WHEN the user selects a record, THE Ward_App SHALL fetch that record's JSON file, decode it with the Engine `decode` function, and cache the decoded record for the session.
3. THE Record_Picker SHALL filter records by id substring, by Expert_Label (all, true asystole, not asystole) and by Split (all, dev, test).
4. THE Record_Picker SHALL show, for each listed record, its id, Expert_Label, Split and available channel roles.
5. IF fetching or decoding a record fails, THEN THE Ward_App SHALL show an error naming the record id and the failure, and SHALL keep the previously shown record usable.
6. THE Ward_App SHALL fetch every data and results file by a relative path, so the build works under a GitHub Pages sub-path.

### Requirement 3: Bedside monitor replay

**User Story:** As a judge, I want to watch the 30 s before the alarm on a real-looking monitor, so that I can see what each sensor saw.

#### Acceptance Criteria

1. THE Monitor SHALL draw one Trace per channel, stacked, with each ECG lead in green, ABP in red and PLETH in cyan, each labelled with its channel name and role.
2. WHEN the user starts a replay, THE Sweep SHALL draw the Traces from Onset-30 s to Onset at the selected speed, 3× by default, so that one replay at default speed takes 10 s ± 0.5 s.
3. THE Ward_View SHALL offer replay speeds of 1×, 2×, 3× and 6×, and play, pause and restart controls.
4. WHILE the Sweep is running, THE Monitor SHALL show live numerics per channel: heart rate from beats detected up to the Sweep position, in a monospace face.
5. THE Monitor SHALL shade the Evidence_Window and the Reference_Segment with distinct low-contrast fills, each labelled.
6. THE Monitor SHALL mark every beat returned by the Engine `detectBeats` function with a tick on its Trace once the Sweep has passed that beat.
7. THE Monitor SHALL highlight every Long_Gap inside the Evidence_Window on its Trace, using the beat times returned by the Engine.
8. THE Monitor SHALL show samples decoded as NaN as breaks in the Trace.
9. WHILE the Sweep is running and Reduced_Motion is not set, THE Monitor SHALL render at 60 fps on the target display, with no more than 5% of frames over 20 ms in a 10 s replay.

### Requirement 4: The alibi check and verdict

**User Story:** As a judge, I want to see the alarm fire and Banshee question each witness, so that the verdict feels earned and understandable.

#### Acceptance Criteria

1. WHEN the Sweep reaches Onset, THE Ward_View SHALL show an "ASYSTOLE" alarm indicator and the Audio_Engine SHALL play the monitor alarm tone.
2. WHEN the ASYSTOLE alarm has been shown, THE Alibi_Report SHALL reveal one Witness_Card per Channel_Report in Explanation order, at least 300 ms apart.
3. THE Witness_Card SHALL show the channel name, role, witness class ("Alibi witness", "Silent witness" or "No evidence") per Assumption 3, the failed check in plain words when `failedCheck` is not null, beats found, heart rate (or "—" when null) and longest gap in seconds to one decimal place.
4. WHEN all Witness_Cards are shown, THE Alibi_Report SHALL show the Decision_Rule text and id, then the Verdict_Banner.
5. WHEN the Verdict is SUPPRESS, THE Verdict_Banner SHALL show the SUPPRESS Display_Label, and THE Ward_View SHALL show the calm state in which the banshee figure recedes.
6. WHEN the Verdict is RETAIN, THE Verdict_Banner SHALL show the RETAIN Display_Label, THE Audio_Engine SHALL play the Banshee_Wail, and THE Ward_View SHALL pulse the screen edge red and raise the banshee figure.
7. THE Alibi_Report SHALL be laid out as a case file: case number (record id), witness statements (Witness_Cards), the deciding rule, the verdict, and the Expert_Label shown as "Expert label: true asystole" or "Expert label: not asystole".
8. WHEN the user activates "Skip", THE Ward_View SHALL jump to the end state of the alibi check with the same verdict, report and audio as an unskipped run.
9. WHILE Reduced_Motion is set, THE Ward_View SHALL show the verdict states without screen pulse, shake or figure motion, using a static colour change instead.

### Requirement 5: Verdict text comes only from the Engine

**User Story:** As a safety assurance engineer, I want every verdict on screen to be the engine's verdict, so that the UI can never misstate what Banshee decided.

#### Acceptance Criteria

1. THE Ward_App SHALL obtain every Banshee Verdict, Decision_Rule and Channel_Report it displays from the Engine `decide` function or from `benchmark.json`.
2. THE Ward_App SHALL obtain every Naive_Filter verdict it displays from the Engine `naiveFilter` function or from `benchmark.json`.
3. THE Ward_App SHALL take the Verdict_Banner text from the Engine Display_Labels, selected by the Verdict value.
4. THE Ward_App SHALL pass `decide` an `EngineInput` containing only `recordId` and `channels`.
5. FOR ALL records and Verdicts, the Verdict_Banner text SHALL equal the Display_Label for that Verdict (property test).
6. FOR ALL records, changing a record's Label or Split SHALL leave the displayed Verdict_Banner, Decision_Rule and Witness_Cards unchanged (property test).
7. THE Ward_App source in `src/` outside `src/engine/` SHALL contain no beat detection, trust check, decision rule, possession or metric formula, enforced by a unit test that checks the UI imports these from `src/engine/` (for example, no UI module computes `TN / (TN + FP)`).

### Requirement 6: Honest wording

**User Story:** As a judge, I want claims that match the evidence, so that I can trust the presentation.

#### Acceptance Criteria

1. THE Ward_App SHALL show the phrase "false alarm" in no Verdict_Banner, Witness_Card, Decision_Rule display, Scene_Preset caption or Possession_Lab headline.
2. THE Ward_App SHALL show none of the Forbidden_Claim_Words in any user-visible string.
3. THE Ward_App SHALL phrase missed true alarms as "X of N true alarms missed" and clean Horde runs as "No counterexample found in X attacks".
4. THE Ward_App SHALL keep all user-visible strings in one module so a unit test can scan them.
5. FOR ALL user-visible strings in that module, a unit test SHALL confirm the absence of Forbidden_Claim_Words and confirm "false alarm" appears only in strings tagged as metric or grid-legend text.

### Requirement 7: Possession Lab

**User Story:** As a medical monitoring software developer, I want to corrupt one sensor and compare Banshee with a naive filter, so that I can see why trust checks matter.

#### Acceptance Criteria

1. THE Possession_Lab SHALL let the user choose a channel of the current record, a Grid_Possession (disconnect, noise, freeze, ghost pulse), a start time, a strength and, for ghost pulse, a rate and a jitter, within the ranges in Assumption 8.
2. WHEN the user applies a possession, THE Possession_Lab SHALL create the possessed record with the Engine Possession function for that Grid_Possession, using the shown seed.
3. THE Possession_Lab SHALL show a 2×2 comparison of the Naive_Filter and Banshee verdicts on the clean record and on the possessed record.
4. THE Possession_Lab SHALL draw the possessed Trace in violet from the start time to Onset, with a glitch effect WHILE Reduced_Motion is not set.
5. THE Possession_Lab SHALL show the possessed channel's Witness_Card from the possessed-record Explanation, including the failed check in plain words.
6. WHEN the record's Expert_Label is true asystole and the Naive_Filter verdict on the possessed record is SUPPRESS while Banshee's is RETAIN, THE Possession_Lab SHALL show a full-width headline stating that the naive filter silenced a real cardiac arrest and Banshee kept screaming, and THE Audio_Engine SHALL play the Banshee_Wail.
7. WHEN the user changes any possession parameter, THE Possession_Lab SHALL update all four verdicts within 500 ms on the target display.
8. THE Possession_Lab SHALL leave the clean record and its cached decode unchanged after any possession.

### Requirement 8: Verification grid

**User Story:** As a safety assurance engineer, I want the full benchmark at a glance, so that I can check Banshee on every alarm under every condition.

#### Acceptance Criteria

1. WHEN the Verification_Grid opens, THE Ward_App SHALL load `results/benchmark.json` by relative path.
2. THE Verification_Grid SHALL show one row per condition (clean, disconnect, noise, freeze, ghost pulse) and, for Banshee and the Naive_Filter, false alarms caught on dev and on test, true alarms missed as "X of N", and PhysioNet score, each for dev and test separately.
3. THE Verification_Grid SHALL show one Record_Strip per condition with one cell per record, coloured as correct, retained false alarm, or MISSED TRUE ALARM, with MISSED TRUE ALARM in alarm red and labelled in text.
4. WHEN the user hovers or focuses a Record_Strip cell, THE Verification_Grid SHALL show the record id, Split, Expert_Label, both verdicts and Banshee's Decision_Rule, and activating the cell SHALL open that record in the Ward_View.
5. THE Verification_Grid SHALL show the Silent_Witness_Veto dev cost, the FN sweep attack count and missed count, and the `generatedAt` timestamp from `benchmark.json`.
6. FOR ALL `benchmark.json` inputs, every number shown in the Verification_Grid SHALL equal the corresponding value in `benchmark.json` (property test over generated benchmark objects).
7. IF `benchmark.json` is missing or fails to parse, THEN THE Verification_Grid SHALL show "No benchmark results yet. Run `npm run bench`." and keep the rest of the Ward_App usable.
8. IF `benchmark.json` reports any true alarm SUPPRESS, THEN THE Verification_Grid SHALL show a red banner listing each such record and condition.

### Requirement 9: Unleash the Horde

**User Story:** As a judge, I want to watch thousands of random attacks thrown at every alarm live, so that I can see the safety claim tested in front of me.

#### Acceptance Criteria

1. WHEN the user activates "Unleash the Horde", THE Horde_View SHALL call the Engine `runHorde` over all records in the manifest with their Labels, all 5 Attack_Families, and the selected budget and shown seed.
2. WHEN `runHorde` calls `onBatch`, THE Horde_View SHALL update counters for attacks thrown, true alarms silenced, alibis created by corruption (P2 violations) and attacks per Attack_Family, from the values in that `HordeProgress`.
3. THE Horde_View SHALL show the true-alarms-silenced counter as the largest number on screen.
4. THE Swarm SHALL spawn ghosts in proportion to attacks reported by `onBatch`, and SHALL spawn no ghost without a reported attack.
5. WHILE Reduced_Motion is set, THE Swarm SHALL show progress as a static bar and counters instead of moving ghosts.
6. WHEN `runHorde` finishes with no counterexample, THE Horde_View SHALL show "No counterexample found in X attacks" with X equal to the final `attacksTried`.
7. WHEN `runHorde` reports a counterexample, THE Horde_View SHALL show it in full: record id, Expert_Label, Attack_Family, channel, start time, strength, rate and jitter when present, seed, the property violated (P1 or P2), and a control that opens it in the Possession_Lab.
8. WHEN the user activates "Stop", THE Horde_View SHALL request cancellation through `shouldCancel` and show the counts reached as a partial run.
9. THE Horde_View SHALL show the budget, seed and elapsed time.
10. THE Horde_View SHALL load all 122 Processed_Records before the first batch and show load progress.

### Requirement 10: Audio

**User Story:** As a judge watching the video, I want sound that means something, so that the scream is memorable and tied to the verdict.

#### Acceptance Criteria

1. THE Audio_Engine SHALL synthesize all sound with the Web Audio API, using no recorded or third-party audio files.
2. THE Audio_Engine SHALL synthesize the monitor alarm tone as a repeating tone pattern.
3. THE Audio_Engine SHALL synthesize the Banshee_Wail from oscillators with pitch glide, formant filtering and reverb.
4. THE Audio_Engine SHALL play the Banshee_Wail only when the displayed Banshee Verdict is RETAIN.
5. WHEN the user presses `M` on any view, THE Audio_Engine SHALL toggle mute, and THE Ward_App SHALL show the mute state with a visible indicator.
6. WHEN a new verdict sequence or view starts, THE Audio_Engine SHALL stop any sound still playing from the previous one.

### Requirement 11: Responsiveness

**User Story:** As a presenter, I want the app to stay smooth while the Horde runs, so that the video shows a live, credible test.

#### Acceptance Criteria

1. WHILE the Horde_Runner is running, THE Ward_App SHALL respond to clicks and key presses within 100 ms.
2. WHILE the Horde_Runner is running, THE Horde_View SHALL update its counters at least every 250 ms.
3. WHILE the Horde_Runner is running and Reduced_Motion is not set, THE Swarm SHALL render at 30 fps or more on the target display.

### Requirement 12: Scene presets and hotkeys

**User Story:** As a presenter recording the demo, I want one key per scene, so that each scene appears instantly in the right state.

#### Acceptance Criteria

1. THE Ward_App SHALL read all Scene_Presets from `src/scenes.ts`.
2. WHEN the user presses `1`, THE Ward_App SHALL open the Ward_View on the scene 1 Scene_Preset record (ECG lead-off with pulsing ABP, expected SUPPRESS) and start the replay.
3. WHEN the user presses `2`, THE Ward_App SHALL open the Ward_View on the scene 2 Scene_Preset record (true asystole, all witnesses silent) and start the replay.
4. WHEN the user presses `3`, THE Ward_App SHALL open the Possession_Lab on the scene 3 Scene_Preset (true arrest with noise on ABP), with a second preset step for ghost pulse reachable by pressing `3` again.
5. WHEN the user presses `4`, THE Ward_App SHALL open the Verification_Grid, and WHEN the user presses `4` again, THE Ward_App SHALL open the Horde_View.
6. WHEN the user presses Space in the Ward_View, THE Ward_View SHALL toggle play and pause of the Sweep.
7. WHILE focus is in a text input, THE Ward_App SHALL ignore the hotkeys `1`-`4`, `M` and Space.
8. IF a Scene_Preset names a record id absent from the manifest, THEN THE Ward_App SHALL show an error naming the preset and the id.
9. IF a scene 1-3 Scene_Preset's expected verdict differs from the Engine verdict, THEN THE Ward_App SHALL show the Engine verdict and log a console warning naming the preset.
10. THE Ward_App SHALL show a hotkey legend that the user can hide.

### Requirement 13: Look and feel

**User Story:** As a judge scoring design, I want a polished haunted ICU monitor, so that the product feels complete and the spooky touches mean something.

#### Acceptance Criteria

1. THE Ward_App SHALL use a black background, a phosphor glow on Traces, a monospace face for all numerics and one display face only for the BANSHEE wordmark.
2. THE Ward_App SHALL use violet only for possessed channels and red only for alarms, the RETAIN state, MISSED TRUE ALARM cells and ABP Traces.
3. THE Ward_App SHALL lay out every view without overlap, clipping or scrollbars at 1920×1080, and without overlap or clipping at 1280×720.
4. THE Ward_App SHALL use hand-written CSS and no UI component library.
5. WHILE Reduced_Motion is set, THE Ward_App SHALL show no glitch, shake, pulse or flying-ghost animation.
6. THE Ward_App SHALL give text a contrast ratio of at least 4.5:1 against its background, and every interactive control a visible focus indicator.
7. THE Ward_App SHALL convey every verdict and cell state by text as well as colour.

### Requirement 14: Build and deploy

**User Story:** As the team, I want a one-push static deploy, so that judges can open the app from a link.

#### Acceptance Criteria

1. THE Ward_App SHALL build with `npm run build` into a static `dist/` directory using Vite `base: "./"`.
2. THE repository SHALL contain a GitHub Actions workflow that, on push to the default branch, installs dependencies, runs `npm test`, builds, and publishes `dist/` to GitHub Pages.
3. THE README SHALL contain a deploy section describing the human steps (create the repository, push, enable Pages from Actions), the PhysioNet attribution with the Open Data Commons Attribution License, and the research-prototype disclaimer.
4. WHEN the built app is served from a sub-path, THE Ward_App SHALL load all data, results and fonts without a 404.
