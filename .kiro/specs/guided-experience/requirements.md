# Requirements Document

## Introduction

`guided-experience` redesigns Banshee's first-time experience for a viewer with no medical or engineering background. The current app opens on "Enter the ward" and drops the viewer into a bedside monitor, witness cards and decision-rule ids. This spec replaces that start with a Guided_Story, the new default landing screen. The story tells one real alarm in a fixed order: the problem, the original monitor alarm, Banshee's investigation, the verdict and the reasoning. The viewer can then try to fool Banshee by breaking a sensor and, as a separate deliberate step, see what the experts said.

The existing haunted-ward views (Ward, Possession Lab, Verification Grid, Unleash the Horde) are kept, unchanged in capability, behind one Expert_Mode control.

The redesign is a presentation layer only. The classification engine (`src/engine/`), the benchmark (`scripts/bench.ts`) and `public/results/benchmark.json` are not modified. Every verdict, rule, reason, statistic and annotation shown is derived at runtime from engine output, the manifest or `benchmark.json`.

Research prototype, not a medical device. Results describe performance on this dataset only.

**Acceptance criterion (owner):** a person with no medical or engineering background understands the problem, the solution, the classification outcome and the safety mechanism within 30 seconds, without external explanation.

### Trace keys

- **O1-O12**: the product owner's numbered requirements 1-12. **OA**: the owner's acceptance criterion. **ON**: the owner's rule "do not modify the classification engine or evaluation logic".
- **D1-D8**: the orchestrator decisions (D1 default case, D2 fault outcomes and explanations, D3 faults in plain English, D4 vocabulary, D5 storyboard, D6 Expert Mode, D7 motion library, D8 visual identity).
- **S**: `.kiro/steering/safety.md`. **P**: `.kiro/steering/product.md`. **T**: `.kiro/steering/tech.md`.

### Assumptions

These were made without asking the user, as instructed. The design phase may refine them but must record any change.

1. **Engine surface.** The Guided_Story uses only the public API in `src/engine/index.ts` as listed in alibi-engine design "Public API": `decode`, `decide`, `detectBeats`, `DISPLAY_LABELS`, `GRID_POSSESSIONS`, `GRID_CONDITION`, `gridTargetChannel`, `GAP_LIMIT_SEC`, `EVIDENCE_WINDOW`, `ONSET_SEC` and the types `ProcessedRecord`, `Channel`, `ChannelReport`, `Explanation`, `DecisionRule`, `Verdict`, `Role`. It reaches the engine through the existing adapter `src/data/analysis.ts` (`analyse`, `analysePossessed`, `toEngineInput`). If an export is missing or renamed, the UI follows the engine and the gap is reported. The engine is not changed.
2. **Rule ids.** The Decision_Rule ids are `no-evidence`, `silent-witness-veto`, `alibi-confirmed` and `no-trustworthy-alibi` (`DecisionRuleId` in `src/engine/decision.ts`). Plain-English templates are keyed by these ids. An unknown id renders the engine's own `rule.text` with a "technical detail" marker instead of a plain sentence.
3. **Alibi_Channel for display.** The Alibi_Channel is the first Channel_Report in Explanation order with `trusted` true and `longestGapSec` below `GAP_LIMIT_SEC`. This selection reads engine fields only and decides nothing. It is used to name "the proof" and to pick the default fault target.
4. **Default fault target when there is no Alibi_Channel** (for example on the Real_Arrest_Case): the engine `gridTargetChannel` result.
5. **Fault parameters.** Every Guided_Fault uses `GRID_CONDITION`: start Onset-16.0 s, strength 1.0, seed 2015, ghost pulse 80 bpm with jitter 0. The Guided_Story offers no parameter controls. Expert_Mode's Possession Lab keeps the full controls.
6. **No naive filter in the story.** The Guided_Story does not show the naive filter. The naive-filter comparison (demo scene 3) stays in Expert_Mode's Possession Lab.
7. **Expert label scope.** The rule "the Expert_Label is never visible before the verdict" covers the Guided_Story. Expert_Mode views keep their haunted-ward behaviour, because entering Expert_Mode is itself a deliberate action.
8. **Problem_Statistic.** The problem sentence uses only figures computed at runtime from `manifest.json` (records with `label` false versus all records). Literature figures from product.md (187 alarms per bed per day, 88.8%) are not shown in the Guided_Story, because no runtime source exists for them. The README and Expert_Mode may cite them with sources.
9. **"False alarm" wording.** The phrase may appear only in Expert_Reveal copy (the experts' finding), in the Problem_Statistic sentence (the dataset's category) and in the existing haunted-ward metric and legend strings. It never appears in any Banshee verdict, reason, Fault_Explanation or annotation. This amends haunted-ward Requirement 6.1 and 6.5 by adding two string tags; the existing tags and rules stay.
10. **Default replay speed in the story** is 6× (30 s of signal in 5 s), one of the speeds haunted-ward already offers.
11. **Target displays.** Video target: 1920×1080 viewport. Laptop target: 1440×900. Minimum supported: 1280×720. Phones are out of scope, but touch input on a laptop or tablet-sized viewport works for Term_Definitions.
12. **Motion library.** `motion` (Motion for React) may be added for springs and layout transitions. The design phase states its gzipped bundle cost and the reason it is needed. Canvas traces keep their own `requestAnimationFrame` loop.
13. **Design-quality steering.** `.kiro/steering/design-quality.md`, written in the design phase, holds the type scale, colour tokens and contrast pairs. Requirements below give the minimums that file must satisfy.
14. **Comprehension check.** The 30-second acceptance criterion is checked by a scripted hallway test (Requirement 20) plus the automated timing, order and wording properties. A hallway test cannot be automated, so it is a manual validation step.

### Haunted-ward requirements and tasks affected

Detail is left to the design, but the scope is fixed here:

- **Superseded:** haunted-ward Requirement 1.1, 1.3 and 1.5 (the "Enter the ward" Start_Screen) and task 1.5's `StartScreen` as the landing screen. The Guided_Story's "Play the alarm" control takes over the audio-unlock role of haunted-ward Requirement 1.2.
- **Kept:** haunted-ward Requirement 1.4 (disclaimer and attribution on every view) now also covers the Guided_Story.
- **Amended:** haunted-ward Requirement 6 and task 1.2 (two new string tags, see Assumption 9). Haunted-ward Requirement 12 and task 13 (hotkeys `1`-`4` open Expert_Mode at the matching scene; scene presets may reuse the Case_Verifier). Haunted-ward Requirement 13 and task 11 (polish: type scale, contrast pairs, reduced-transparency and more-contrast paths, from design-quality.md).
- **Unchanged in capability:** haunted-ward Requirements 2-5 and 7-11 and 14, served inside Expert_Mode. Another session is building haunted-ward tasks 5-8 now. This spec must not break their work, and the design must wrap the existing views rather than rewrite them.

## Glossary

- **Guided_App**: the whole static browser application after this redesign, consisting of the Guided_Story and Expert_Mode.
- **Guided_Story**: the default landing experience defined by this spec.
- **Story_Step**: one stage of the Guided_Story. In order: Problem_Step, Replay_Step, Investigation_Step, Verdict_Step, Reasoning_Step, then the Challenge_Step and the Expert_Reveal, then the optional Real_Arrest_Step.
- **Problem_Step**: the first screen. It shows one plain sentence about the problem, the Problem_Statistic and the Play_Control.
- **Play_Control**: the single button on the Problem_Step that starts the story and unlocks Web Audio.
- **Replay_Step**: the monitor replay of the Story_Case up to Onset, ending with the original monitor alarm.
- **Investigation_Step**: the step where Banshee questions each sensor in turn, with Annotations.
- **Verdict_Step**: the step showing the Verdict_Headline and the Reason_Line.
- **Reasoning_Step**: the per-sensor plain-English account of why Banshee decided as it did.
- **Challenge_Step**: the "Try to fool Banshee" step offering the Guided_Faults.
- **Expert_Reveal**: the separately activated panel that shows the Expert_Label and whether Banshee's verdict agrees with it.
- **Real_Arrest_Step**: the optional step "Now watch a real cardiac arrest", which plays the Real_Arrest_Case through the same story.
- **Story_Case**: the record currently told by the Guided_Story: the Default_Case or, in the Real_Arrest_Step, the Real_Arrest_Case.
- **Default_Case**: the record chosen by the Case_Verifier for the first story.
- **Preferred_Default_Id**: the one configuration constant naming the preferred Default_Case, initially `a279l`.
- **Real_Arrest_Case**: the record chosen by the Case_Verifier for the Real_Arrest_Step.
- **Case_Verifier**: the UI module that confirms at runtime, with the engine, that a record is fit to be a Default_Case or a Real_Arrest_Case.
- **Default_Check**: the condition a Default_Case must meet: manifest `label` is false (not asystole) AND the engine verdict on the clean record is SUPPRESS.
- **Arrest_Check**: the condition a Real_Arrest_Case must meet: manifest `label` is true (asystole) AND the engine verdict on the clean record is RETAIN.
- **Engine**: the `alibi-engine` modules in `src/engine/`, used only through `src/engine/index.ts`.
- **Analysis_Adapter**: the existing `src/data/analysis.ts`, which builds the answer-blind engine input and memoizes engine results.
- **Verdict, Explanation, Channel_Report, Decision_Rule, Display_Label, Trusted_Witness, Silent_Witness, Grid_Possession, Ghost_Pulse, Onset, Evidence_Window, Long_Gap, Expert_Label, Label, Split, Witness_Card**: as defined in `.kiro/specs/alibi-engine/requirements.md` and `.kiro/specs/haunted-ward/requirements.md`.
- **Alibi_Channel**: the channel named as Banshee's proof of heartbeat, selected per Assumption 3.
- **Sensor_Status**: the plain-English class of a Channel_Report: "proof of heartbeat" when `trusted` is true, "a working sensor that sees no heartbeat" when `silentWitness` is true, otherwise "can't be trusted". It mirrors haunted-ward Assumption 3.
- **Verdict_Headline**: the plain-English verdict: "Alarm stays on" for RETAIN, "Alarm can wait" for SUPPRESS.
- **Reason_Line**: the one-line plain-English reason under the Verdict_Headline, generated from the Decision_Rule id and the Explanation.
- **Plain_Term**: the primary plain-English name of a concept (for example "heart stopped").
- **Technical_Term**: the scientific or engine name of a concept (for example "asystole"), shown as a secondary label.
- **Term_Definition**: a short definition of a Technical_Term, opened from a control next to the term, operable by pointer, keyboard and touch.
- **Vocabulary**: the fixed table mapping each Technical_Term to its Plain_Term and Term_Definition (Requirement 5).
- **Annotation**: a short text callout or marker drawn on or beside a waveform, telling the viewer what to observe.
- **Guided_Fault**: one of the four plain-English faults: "Unplug a sensor" (disconnect), "Add interference" (noise), "Freeze a sensor" (freeze), "Fake a heartbeat" (ghost pulse).
- **Fault_Target**: the channel a Guided_Fault is applied to.
- **Fault_Explanation**: the plain-English text explaining why the verdict changed or stayed the same after a Guided_Fault, generated from the before and after Explanations.
- **Explanation_Template**: a fixed plain-English sentence pattern with slots, selected by engine values and filled from engine values.
- **Problem_Statistic**: the count of not-asystole records and the count of all records in the manifest, computed at runtime.
- **Story_Timeline**: the configuration object holding the duration of every timed Story_Step phase.
- **Expert_Mode**: the expandable area holding the existing haunted-ward Ward, Possession Lab, Verification Grid and Horde views.
- **Expert_Mode_Control**: the one clearly labelled control that opens and closes Expert_Mode.
- **Live_Region**: an ARIA live region that announces verdict and fault outcomes to assistive technology.
- **Reduced_Motion**: the browser reports `prefers-reduced-motion: reduce`.
- **Reduced_Transparency**: the browser reports `prefers-reduced-transparency: reduce`.
- **More_Contrast**: the browser reports `prefers-contrast: more`.
- **Forbidden_Claim_Words**: the words "safe" and "proven", case-insensitive, as whole words (haunted-ward glossary).
- **Strings_Module**: the module or modules holding all user-visible copy, scanned by the wording tests (haunted-ward Requirement 6.4).
- **Design_Quality_Steering**: `.kiro/steering/design-quality.md`, written in the design phase.

## Requirements

### Requirement 1: Guided story is the default landing

**User Story:** As a first-time viewer, I want the app to open on a guided story, so that I understand Banshee without knowing the product or medicine.

**Traces to:** O1, O2, D5, D6, P (start screen unlocks audio)

#### Acceptance Criteria

1. WHEN the Guided_App loads, THE Guided_App SHALL show the Problem_Step of the Guided_Story as the first screen.
2. THE Problem_Step SHALL show the BANSHEE wordmark, one problem sentence of at most 30 words containing the Problem_Statistic, and exactly one primary control, the Play_Control, labelled "Play the alarm".
3. WHEN the user activates the Play_Control, THE Guided_App SHALL create or resume the Web Audio context inside the same user gesture and start the Replay_Step.
4. THE Guided_App SHALL show the disclaimer "Research prototype, not a medical device" and the PhysioNet/Computing in Cardiology Challenge 2015 attribution with a link to the Open Data Commons Attribution License on every Story_Step and every Expert_Mode view.
5. THE Guided_App SHALL show the Expert_Mode_Control on every Story_Step, including the Problem_Step.
6. WHILE the Default_Case is being verified, THE Problem_Step SHALL show a loading state with text and SHALL keep the Play_Control disabled with a text reason.

### Requirement 2: Runtime-verified default case

**User Story:** As a safety reviewer, I want the demonstration case confirmed by the engine every time the app loads, so that the story never shows a classification the engine did not make.

**Traces to:** O6, O12, D1

#### Acceptance Criteria

1. THE Guided_App SHALL name the Preferred_Default_Id in exactly one configuration constant, initially `a279l`.
2. WHEN the Guided_App loads, THE Case_Verifier SHALL load the Preferred_Default_Id record, run the Engine through the Analysis_Adapter, and accept the record as the Default_Case only if the record passes the Default_Check.
3. IF the Preferred_Default_Id record is absent from the manifest, fails to load, makes the Engine throw, or fails the Default_Check, THEN THE Case_Verifier SHALL examine the manifest records in manifest order and select the first record that passes the Default_Check and has an ECG channel with `failedCheck` 1 and a PLETH or ABP Alibi_Channel.
4. IF no manifest record meets the preference in criterion 3, THEN THE Case_Verifier SHALL select the first record in manifest order that passes the Default_Check.
5. IF no manifest record passes the Default_Check, THEN THE Problem_Step SHALL show a plain message stating that no verified demonstration recording is available and SHALL keep the Expert_Mode_Control usable.
6. THE Case_Verifier SHALL produce the same Default_Case for the same manifest, records and Engine on every load (deterministic selection).
7. FOR ALL manifests and Engine results, the Case_Verifier SHALL select a Default_Case only when that record passes the Default_Check, and SHALL select the Preferred_Default_Id whenever that record passes the Default_Check (property test with a stubbed engine result per record).
8. THE Guided_App SHALL compute every verdict, rule, reason and annotation for every record from the Engine in each session, and SHALL ship no stored copy of them.
9. IF the Case_Verifier falls back from the Preferred_Default_Id, THEN THE Guided_App SHALL log one console warning naming the Preferred_Default_Id and the reason.
10. THE Case_Verifier SHALL apply the Default_Check without displaying the Expert_Label.

### Requirement 3: Story order and timing budget

**User Story:** As a first-time viewer, I want the alarm, the investigation, the verdict and the reasoning in that order and within a short time, so that I grasp the whole idea in 30 seconds.

**Traces to:** O2, OA, D5

#### Acceptance Criteria

1. THE Guided_Story SHALL present the Story_Steps in this order: Problem_Step, Replay_Step (ending with the original monitor alarm), Investigation_Step, Verdict_Step, Reasoning_Step.
2. THE Guided_App SHALL hold every timed phase duration in the Story_Timeline configuration object.
3. WHEN the user activates the Play_Control, THE Replay_Step SHALL replay the 30 s Story_Case to Onset in 5.0 s ± 0.5 s.
4. WHEN the replay reaches Onset, THE Guided_Story SHALL show the original monitor alarm with the text "Heart stopped" as the Plain_Term and "ASYSTOLE" as the Technical_Term, and THE Guided_App SHALL play the monitor alarm tone.
5. WHEN the monitor alarm is shown, THE Investigation_Step SHALL question each channel of the Story_Case in Explanation order, with each sensor's result shown at most 2.0 s after the previous one and at least 0.3 s after it.
6. WHEN the user activates the Play_Control, THE Guided_Story SHALL show the Verdict_Headline and the Reason_Line within 16.0 s (Story_Timeline total from Play_Control to verdict).
7. WHEN the Verdict_Headline is shown, THE Guided_Story SHALL show the Challenge_Step controls within 1.0 s.
8. FOR ALL Story_Cases with 1 to 4 channels, the Story_Timeline sum from Play_Control activation to the Verdict_Headline SHALL be at most 16.0 s, and each phase SHALL start only after the previous phase ends (property test with fake timers).
9. THE Guided_Story SHALL offer a "Skip to verdict" control during the Replay_Step and Investigation_Step that reaches the same Verdict_Step state, Reason_Line and audio as an unskipped run.
10. THE Guided_Story SHALL offer a "Replay" control after the Verdict_Step that restarts the story for the same Story_Case from the Replay_Step.
11. WHILE Reduced_Motion is set, THE Guided_Story SHALL present the same Story_Steps in the same order with the same text, using static state changes in place of animation, within the same 16.0 s budget.

### Requirement 4: The verdict wins the screen

**User Story:** As a first-time viewer, I want the verdict to be the most prominent thing on screen, so that I cannot miss what Banshee decided.

**Traces to:** O3, O11, D4, D8

#### Acceptance Criteria

1. WHILE the Verdict_Step is shown, THE Verdict_Headline SHALL have the largest rendered font size of any text in the Guided_Story view, including the BANSHEE wordmark.
2. WHEN the Engine verdict is SUPPRESS, THE Verdict_Headline SHALL read "Alarm can wait"; WHEN the Engine verdict is RETAIN, THE Verdict_Headline SHALL read "Alarm stays on".
3. THE Verdict_Step SHALL show, directly under the Verdict_Headline, the Reason_Line and, as a smaller secondary label, the Engine Display_Label for the same Verdict.
4. THE Reason_Line SHALL be generated by an Explanation_Template keyed by the Decision_Rule id and SHALL contain at most 20 words.
5. WHEN the Decision_Rule id is `alibi-confirmed`, THE Reason_Line SHALL state that Banshee found trustworthy proof the heart is beating and SHALL name the Alibi_Channel by its Plain_Term.
6. WHEN the Decision_Rule id is `no-trustworthy-alibi`, `silent-witness-veto` or `no-evidence`, THE Reason_Line SHALL state, from that rule's template, that Banshee found no trustworthy proof of heartbeat, a working sensor that sees no heartbeat, or no sensor it could trust, respectively.
7. FOR ALL Explanations and Verdicts returned by the Engine, the Verdict_Headline SHALL equal the Plain_Term for that Verdict and the secondary label SHALL equal `DISPLAY_LABELS[verdict]` (property test).
8. THE Verdict_Step SHALL show the verdict state with an icon and text in addition to colour: alarm red for RETAIN and the calm colour for SUPPRESS.
9. WHEN the Verdict is RETAIN, THE Guided_App SHALL play the Banshee_Wail; WHEN the Verdict is SUPPRESS, THE Guided_App SHALL play no wail.

### Requirement 5: Plain English first, technical terms second

**User Story:** As a non-medical viewer, I want plain words first with the scientific term available, so that I can follow the story and still learn the real vocabulary.

**Traces to:** O4, D4

#### Acceptance Criteria

1. THE Guided_App SHALL define the Vocabulary in one module with these Plain_Term / Technical_Term pairs: "heart stopped" / asystole; "heart's electrical signal" / ECG; "fingertip pulse" / PPG (PLETH); "blood pressure line" / arterial BP (ABP); "proof of heartbeat" / alibi witness; "a working sensor that sees no heartbeat" / silent witness; "can't be trusted" / no evidence; "Alarm stays on" / RETAIN; "Alarm can wait" / SUPPRESS.
2. THE Guided_Story SHALL show each concept by its Plain_Term as the primary text and its Technical_Term as a smaller secondary label beside or below it.
3. THE Guided_Story SHALL provide a Term_Definition control for each Technical_Term shown, giving a definition of at most 25 words.
4. THE Guided_Story SHALL name each sensor as its role's Plain_Term followed by the channel name when the record has more than one channel of that role (for example "heart's electrical signal, lead II").
5. THE Guided_Story SHALL show each failed trust check by a plain-language phrase keyed by `failedCheck` 1-6 (for example 1: "signal lost: flat or disconnected", 5: "too regular to be a real heart").
6. THE Guided_Story SHALL show each Decision_Rule id only as a secondary Technical_Term, with the plain Reason_Line as primary text.
7. THE Guided_Story SHALL show no Technical_Term without its Plain_Term.

### Requirement 6: Term definitions without hover

**User Story:** As a keyboard or touch user, I want definitions that open without a mouse hover, so that I can learn every term.

**Traces to:** O4, D4, accessibility (WCAG 2.2 SC 1.4.13, 2.1.1)

#### Acceptance Criteria

1. THE Term_Definition control SHALL be a focusable button with an accessible name containing the Technical_Term.
2. WHEN the user activates a Term_Definition control by click, tap, Enter or Space, THE Guided_App SHALL show the Term_Definition next to the term and keep the Term_Definition visible until dismissed.
3. WHEN a Term_Definition is visible and the user presses Escape, activates the control again, or activates outside the Term_Definition, THE Guided_App SHALL hide the Term_Definition and return focus to its control.
4. WHILE a Term_Definition is visible, THE Term_Definition SHALL be exposed to assistive technology as the description of its control.
5. WHERE a pointer hovers a Term_Definition control, THE Guided_App SHALL show the Term_Definition and keep the Term_Definition visible while the pointer is over the control or the Term_Definition.
6. THE Term_Definition SHALL stay inside the viewport and SHALL obscure neither the Verdict_Headline nor the Play_Control.

### Requirement 7: Waveform annotations

**User Story:** As a viewer who cannot read medical traces, I want the waveforms to tell me what to look at, so that I see the evidence instead of guessing.

**Traces to:** O5, O12, D5

#### Acceptance Criteria

1. THE Guided_Story SHALL generate every Annotation from engine beat times (`detectBeats`), Channel_Reports, the Explanation, the Story_Case samples, and the engine constants `EVIDENCE_WINDOW`, `GAP_LIMIT_SEC` and `ONSET_SEC`.
2. WHEN the Investigation_Step questions a channel, THE Guided_Story SHALL show one summary Annotation for that channel, chosen by its Sensor_Status and `failedCheck` and filled with its `heartRateBpm`, `beatsFound` and `longestGapSec` (for example "Steady pulse, 101 beats a minute, right up to the alarm").
3. WHEN a channel contains a run of missing samples (NaN) of 0.5 s or more before Onset, THE Guided_Story SHALL mark the start of the longest such run with the Annotation "Signal lost here".
4. WHEN a channel has a Long_Gap inside the Evidence_Window, THE Guided_Story SHALL highlight the longest Long_Gap with the Annotation "No heartbeat for X s", with X from engine beat times to one decimal place.
5. THE Guided_Story SHALL mark Onset on the waveform with the Annotation "Alarm fired here".
6. WHEN the Verdict_Step is shown and an Alibi_Channel exists, THE Guided_Story SHALL highlight the Alibi_Channel's trace with the Annotation "Proof of heartbeat" and its heartbeat ticks.
7. THE Guided_Story SHALL show at most 3 Annotations at once, each of at most 10 words.
8. FOR ALL Story_Cases and Engine results, every number in every Annotation SHALL equal the corresponding engine value or the value computed from engine beat times and samples, rounded as displayed (property test).
9. THE Guided_Story SHALL convey each Annotation by text and by a shape or pattern in addition to colour.
10. THE Guided_Story SHALL contain no Annotation text written for a specific record id.

### Requirement 8: Reasoning per sensor

**User Story:** As a curious viewer, I want each sensor's testimony in plain English, so that I can see why Banshee trusted or doubted it.

**Traces to:** O2, O4, O12, D4, S (explanations)

#### Acceptance Criteria

1. WHEN the Verdict_Step has been shown, THE Reasoning_Step SHALL list one row per Channel_Report in Explanation order.
2. THE Reasoning_Step row SHALL show the sensor's Plain_Term with its Technical_Term as secondary label, its Sensor_Status, the plain failed-check phrase when `failedCheck` is not null, beats found, heart rate (or "—" when null) and longest gap in seconds to one decimal place.
3. THE Reasoning_Step SHALL mark the Alibi_Channel row, when one exists, as "the proof Banshee relied on".
4. THE Reasoning_Step SHALL state, in one sentence from an Explanation_Template keyed by the Decision_Rule id, the rule that decided the verdict, with the rule id as a secondary Technical_Term.
5. FOR ALL Explanations, the Reasoning_Step SHALL show exactly one row per Channel_Report, and each row's Sensor_Status and numbers SHALL equal that Channel_Report's fields (property test).

### Requirement 9: No hardcoded results

**User Story:** As a safety assurance engineer, I want every result on screen to come from the engine or the data files, so that the redesign cannot show a success the engine did not produce.

**Traces to:** O12, ON, D1, D2, T, S

#### Acceptance Criteria

1. THE Guided_App SHALL obtain every Verdict, Decision_Rule, Channel_Report and beat time it displays from the Engine through the Analysis_Adapter.
2. THE Guided_App SHALL obtain every dataset count from `manifest.json` and every benchmark figure from `public/results/benchmark.json`.
3. THE Guided_App SHALL build every verdict, reason, Fault_Explanation and Annotation text from an Explanation_Template keyed only by Engine values (Verdict, Decision_Rule id, Sensor_Status, `failedCheck`, role) and filled only from Engine values, manifest values or record samples.
4. THE Guided_App SHALL pass the Engine an input containing only `recordId` and `channels` (haunted-ward Requirement 5.4).
5. FOR ALL records, changing a record's Label or Split SHALL leave every Verdict_Headline, Reason_Line, Reasoning_Step row, Annotation and Fault_Explanation unchanged (property test).
6. THE Guided_App SHALL leave `src/engine/`, `scripts/bench.ts` and the benchmark logic unmodified, enforced by a test that the Guided_Story modules import engine values only from `src/engine/index.ts` and define no beat detection, trust check, decision rule, possession or metric formula.
7. THE Strings_Module SHALL contain no record id in any Guided_Story string.

### Requirement 10: Try to fool Banshee

**User Story:** As a sceptical viewer, I want to break or fake a sensor right after the verdict, so that I can test whether Banshee is fooled.

**Traces to:** O7, D2, D3, S (possessions)

#### Acceptance Criteria

1. WHEN the Verdict_Headline is shown, THE Challenge_Step SHALL offer the four Guided_Faults labelled "Unplug a sensor", "Add interference", "Freeze a sensor" and "Fake a heartbeat", each with its Technical_Term (disconnect, noise, freeze, ghost pulse) as a secondary label.
2. THE Challenge_Step SHALL preselect the Alibi_Channel as the Fault_Target and, when no Alibi_Channel exists, the `gridTargetChannel` result.
3. THE Challenge_Step SHALL let the user choose any other channel of the Story_Case as the Fault_Target, each named by its Plain_Term.
4. WHEN the user activates a Guided_Fault, THE Guided_App SHALL create the faulted record with the matching Engine Grid_Possession and the `GRID_CONDITION` start time, strength, seed and ghost parameters, then run the Engine on the faulted record.
5. WHEN the faulted record's Engine result is ready, THE Guided_App SHALL show the new Verdict_Headline, Reason_Line and Fault_Explanation within 1.0 s of the activation.
6. THE Guided_Story SHALL draw the faulted channel's trace in violet from the fault start to Onset and SHALL label the trace "Faulted: <Guided_Fault name>" in text.
7. THE Challenge_Step SHALL offer a "Reset" control that restores the clean Story_Case, its clean Verdict and its clean Explanation.
8. THE Guided_App SHALL leave the cached clean Story_Case unchanged after any Guided_Fault (haunted-ward Requirement 7.8).
9. WHEN a Guided_Fault result is RETAIN, THE Guided_App SHALL play the Banshee_Wail.
10. THE Challenge_Step SHALL show the lay safety sentence: "Banshee only lets an alarm wait when it has trustworthy proof the heart is beating. Break or fake that proof and the alarm comes straight back."

### Requirement 11: Fault explanations match the engine

**User Story:** As a sceptical viewer, I want to be told truthfully why the verdict changed or did not, so that I learn how the safety mechanism works.

**Traces to:** O8, O12, D2

#### Acceptance Criteria

1. THE Guided_App SHALL generate each Fault_Explanation from the clean Explanation, the faulted Explanation, the Guided_Fault and the Fault_Target, through Explanation_Templates keyed by: whether the Verdict changed, the clean and faulted Decision_Rule ids, whether the Fault_Target was the clean Alibi_Channel, the Fault_Target's faulted Sensor_Status and `failedCheck`, and the faulted Alibi_Channel.
2. WHEN the faulted Verdict differs from the clean Verdict, THE Fault_Explanation SHALL state that the verdict changed and SHALL name the new Verdict_Headline.
3. WHEN the faulted Verdict equals the clean Verdict, THE Fault_Explanation SHALL state that the verdict stayed the same.
4. WHEN the Fault_Target's faulted Channel_Report has a non-null `failedCheck`, THE Fault_Explanation SHALL name that check by its plain-language phrase (for example "too regular to be a real heart" for check 5).
5. WHEN the faulted Verdict is SUPPRESS, THE Fault_Explanation SHALL name the faulted Alibi_Channel as the proof that still stands.
6. WHEN the Fault_Target was the clean Alibi_Channel and the faulted Verdict is RETAIN, THE Fault_Explanation SHALL state that the fault removed Banshee's only trustworthy proof, so the alarm came back on.
7. WHEN the Fault_Target was not the clean Alibi_Channel and the Verdict is unchanged, THE Fault_Explanation SHALL state that Banshee was not relying on that sensor.
8. FOR ALL pairs of clean and faulted Explanations, the Fault_Explanation SHALL claim "changed" exactly when the two Verdicts differ, SHALL name only checks present in the faulted Fault_Target report, and SHALL name as remaining proof only a channel that is trusted in the faulted Explanation (property test).
9. THE Fault_Explanation SHALL contain at most 40 words.
10. WHEN a Fault_Explanation is shown, THE Guided_App SHALL announce it through the Live_Region.

### Requirement 12: Expert annotation revealed separately

**User Story:** As a viewer, I want to see what the experts said only after Banshee has given its verdict, so that I can judge Banshee fairly.

**Traces to:** O9, D4, D5, S (P5 answer-blind)

#### Acceptance Criteria

1. WHILE the Verdict_Headline for the Story_Case has not been shown, THE Guided_Story SHALL render no element, text, accessible name, title or Term_Definition containing the Story_Case's Expert_Label.
2. WHEN the Verdict_Headline is shown, THE Guided_Story SHALL offer a separate control labelled "What did the experts say?".
3. WHEN the user activates "What did the experts say?", THE Expert_Reveal SHALL show the Expert_Label in plain English (for example "Experts who reviewed this recording found the heart was beating: a false alarm") with the Technical_Term ("not asystole" or "true asystole") as secondary label.
4. THE Expert_Reveal SHALL state whether the clean Engine Verdict agrees with the Expert_Label, where SUPPRESS agrees with not asystole and RETAIN agrees with true asystole, computed at runtime.
5. THE Expert_Reveal SHALL be visually and structurally separate from the Verdict_Step, so the Verdict_Headline stays Banshee's finding and the Expert_Reveal stays the experts' finding.
6. FOR ALL Story_Cases and story states before the Verdict_Headline is shown, the rendered Guided_Story DOM SHALL contain none of the Expert_Label phrases (property test).

### Requirement 13: Honest wording

**User Story:** As a judge, I want wording that never overclaims, so that I can trust the presentation.

**Traces to:** O4, O12, D4, S (claims), P (verdict wording)

#### Acceptance Criteria

1. THE Guided_App SHALL show the phrase "false alarm" in no Verdict_Headline, Reason_Line, Reasoning_Step row, Annotation or Fault_Explanation.
2. THE Strings_Module SHALL tag every Guided_Story string, and "false alarm" SHALL appear only in strings tagged as metric, legend, expert-reveal or problem-statistic.
3. THE Guided_App SHALL show none of the Forbidden_Claim_Words in any user-visible string, including filled Explanation_Templates.
4. WHERE the Guided_Story shows a benchmark figure, THE Guided_Story SHALL phrase missed true alarms as "X of N true alarms missed" and clean Horde results as "No counterexample found in X attacks", with every number read from `benchmark.json` or the Horde run, and SHALL add "on this dataset".
5. FOR ALL Explanation_Templates and all slot values, the filled text SHALL contain no Forbidden_Claim_Words and, outside expert-reveal and problem-statistic tags, no "false alarm" (property test).
6. THE Guided_Story SHALL state no clinical safety claim.

### Requirement 14: Real cardiac arrest step

**Withdrawn by Amendment A (A7).**

**User Story:** As a viewer, I want to see Banshee keep screaming on a real cardiac arrest, so that I believe it does not silence real emergencies.

**Traces to:** O2, O7, O12, D5, P (scene 2)

#### Acceptance Criteria

1. WHEN the Verdict_Step of the Default_Case has been shown, THE Guided_Story SHALL offer an optional control labelled "Now watch a real cardiac arrest".
2. WHEN the user activates "Now watch a real cardiac arrest", THE Case_Verifier SHALL select the first record in manifest order that passes the Arrest_Check and whose Decision_Rule is `silent-witness-veto` or `no-evidence`, and otherwise the first record that passes the Arrest_Check.
3. WHEN a Real_Arrest_Case is selected, THE Guided_Story SHALL play the Replay_Step, Investigation_Step, Verdict_Step and Reasoning_Step for the Real_Arrest_Case under the same order and timing rules as Requirement 3.
4. IF no manifest record passes the Arrest_Check, THEN THE Guided_Story SHALL show a plain message that no verified cardiac-arrest recording is available and SHALL hide the control.
5. WHILE the Real_Arrest_Case is the Story_Case, THE Challenge_Step and Expert_Reveal SHALL behave as for the Default_Case.
6. THE Guided_Story SHALL offer a control that returns to the Default_Case story.

### Requirement 15: Expert Mode preserves every technical capability

**User Story:** As a biomedical engineer, I want the full technical interface one click away, so that the redesign costs me nothing.

**Traces to:** O10, D6

#### Acceptance Criteria

1. THE Guided_App SHALL offer one Expert_Mode_Control labelled "Expert Mode" that is reachable by Tab and activatable by Enter and Space.
2. WHEN the user activates the Expert_Mode_Control, THE Guided_App SHALL show Expert_Mode with the haunted-ward Ward, Possession Lab, Verification Grid and Unleash the Horde views and their navigation.
3. THE Expert_Mode SHALL provide every capability required by haunted-ward Requirements 2-5 and 7-11, including the record picker over all manifest records, replay speeds, the naive-filter comparison, the full possession parameters, the grid and the Horde.
4. WHEN the user closes Expert_Mode, THE Guided_App SHALL return to the Guided_Story at the same Story_Step, Story_Case and fault state it showed before Expert_Mode opened.
5. WHEN the user opens Expert_Mode from the Guided_Story after the Verdict_Headline, THE Expert_Mode SHALL open the Ward view on the current Story_Case.
6. WHEN the user presses `1`, `2`, `3` or `4` outside a text input, THE Guided_App SHALL open Expert_Mode at the matching haunted-ward scene (haunted-ward Requirement 12.2-12.5).
7. THE Expert_Mode_Control SHALL expose its open or closed state to assistive technology.
8. FOR ALL haunted-ward views and controls listed in haunted-ward Requirements 2-12, a test SHALL reach each one from the Guided_App's initial state through the Expert_Mode_Control (reachability test).

### Requirement 16: Keyboard path and live announcements

**User Story:** As a keyboard or screen-reader user, I want to go through the whole story and hear the verdict, so that I get the same story as everyone else.

**Traces to:** OA, D5, accessibility (WCAG 2.2 SC 2.1.1, 2.4.3, 2.4.7, 4.1.3)

#### Acceptance Criteria

1. THE Guided_Story SHALL make every control in every Story_Step reachable by Tab in reading order and activatable by Enter or Space.
2. WHEN a Story_Step that requires a user action begins, THE Guided_App SHALL move focus to that step's primary control or heading, without moving focus during timed phases that need no action.
3. WHEN the Verdict_Headline is shown, THE Guided_App SHALL announce the Verdict_Headline and the Reason_Line once through a polite Live_Region.
4. WHEN the monitor alarm fires, THE Guided_App SHALL announce "Alarm: heart stopped" once through the Live_Region.
5. THE Guided_App SHALL give every interactive control a visible focus indicator with a contrast ratio of at least 3:1 against adjacent colours.
6. THE Guided_App SHALL keep the M key toggling mute on every Story_Step and SHALL show the mute state as text.
7. WHILE focus is in a text input, THE Guided_App SHALL ignore single-key shortcuts (haunted-ward Requirement 12.7).
8. THE waveform canvas SHALL have a text alternative that lists, per channel, the summary Annotation for the current Story_Step.

### Requirement 17: Reduced motion, reduced transparency and more contrast

**User Story:** As a viewer with motion sensitivity or low vision, I want the story to respect my system settings, so that I can read it comfortably.

**Traces to:** O11, D5, D7, D8, accessibility (WCAG 2.2 SC 2.3.3)

#### Acceptance Criteria

1. WHILE Reduced_Motion is set, THE Guided_App SHALL show no glitch, shake, pulse, spring, parallax or flying-ghost animation, and SHALL replace transitions with instant or opacity-only changes of at most 150 ms.
2. WHILE Reduced_Motion is set, THE Replay_Step SHALL show the Story_Case traces fully drawn with the time cursor stepping through the Story_Timeline phases instead of a continuous sweep.
3. WHILE Reduced_Transparency is set, THE Guided_App SHALL render every panel, Term_Definition and overlay with an opaque background.
4. WHILE More_Contrast is set, THE Guided_App SHALL use the more-contrast colour tokens from Design_Quality_Steering, giving body text a contrast ratio of at least 7:1 and removing glow effects behind text.
5. WHERE the `motion` library is used, THE Guided_App SHALL route every `motion` animation through one reduced-motion setting read from `prefers-reduced-motion`.

### Requirement 18: Readability, contrast and visual identity

**User Story:** As a judge watching the demo video or a visitor on a laptop, I want large, high-contrast text in the haunted-monitor style, so that I can read the story at a glance.

**Traces to:** O3, O11, D8, P (look and feel)

#### Acceptance Criteria

1. THE Guided_App SHALL keep the haunted bedside-monitor identity: black background, phosphor traces, Cinzel only for the BANSHEE wordmark, JetBrains Mono for numerals, Inter for text, alarm red #ff1f2e, ECG green, PLETH cyan, ABP coral #ff7a7a and violet only for faulted channels.
2. WHILE the viewport is 1920×1080, THE Guided_Story SHALL render the Verdict_Headline at 72 px or more, the Reason_Line at 32 px or more, body text at 20 px or more and secondary Technical_Term labels at 15 px or more.
3. WHILE the viewport is 1280×720 or 1440×900, THE Guided_Story SHALL render the Verdict_Headline at 48 px or more, the Reason_Line at 24 px or more, body text at 16 px or more and secondary Technical_Term labels at 13 px or more.
4. THE Guided_App SHALL give normal text a contrast ratio of at least 4.5:1 and large text (24 px, or 18.66 px bold) and non-text interface graphics a contrast ratio of at least 3:1 against their background (WCAG 2.2 AA).
5. FOR ALL text and background colour token pairs listed in Design_Quality_Steering, a unit test SHALL confirm the contrast ratios in criterion 4 and, for the more-contrast tokens, 7:1 for body text.
6. THE Guided_App SHALL convey every verdict, Sensor_Status, fault state and Annotation by text or shape as well as colour.
7. THE Guided_Story SHALL lay out every Story_Step without overlap, clipping or page scroll at 1920×1080 and 1440×900, and without overlap or clipping at 1280×720.
8. THE Guided_App SHALL meet the type scale and spacing rules in Design_Quality_Steering.

### Requirement 19: Audio in the story

**User Story:** As a viewer, I want sound that matches the story, so that the alarm and the scream mean something.

**Traces to:** O2, P (audio), haunted-ward Requirement 10

#### Acceptance Criteria

1. THE Guided_App SHALL synthesize all sound with the existing Web Audio engine, using no recorded or third-party audio files.
2. THE Guided_App SHALL play the Banshee_Wail only WHEN the displayed Banshee Verdict is RETAIN.
3. WHEN a Story_Step restarts, a Guided_Fault is applied or reset, or the user opens or closes Expert_Mode, THE Guided_App SHALL stop any sound still playing.
4. THE Guided_App SHALL show a visible mute control on every Story_Step.
5. IF Web Audio is unavailable, THEN THE Guided_Story SHALL continue with all text and visuals and show "Sound unavailable" as text.

### Requirement 20: Comprehension validation

**User Story:** As the product owner, I want evidence that a newcomer gets the point in 30 seconds, so that the acceptance criterion is checked rather than assumed.

**Traces to:** OA

#### Acceptance Criteria

1. THE Guided_Story SHALL state, by the time the Verdict_Headline is shown, the problem (monitors raise "heart stopped" alarms that experts often judge false), the solution (Banshee checks other sensors for trustworthy proof of a heartbeat), and the outcome (the Verdict_Headline and Reason_Line).
2. THE Challenge_Step SHALL state the safety mechanism in the lay safety sentence of Requirement 10.10, visible within 1.0 s of the Verdict_Headline.
3. THE total words a viewer must read from the Problem_Step to the lay safety sentence, excluding secondary Technical_Term labels and Term_Definitions, SHALL be at most 90 words for the Default_Case (unit test over the rendered story text).
4. THE design phase SHALL define a hallway comprehension script of four questions (what problem, what Banshee does, what it decided for this case, what happens if a sensor is broken or faked), to be run with at least 3 people without medical or engineering background who watch the story once for 30 seconds without explanation.
5. WHEN the hallway test is run, THE project team SHALL record the answers in `notes/` and SHALL treat a wrong answer to any question by 2 or more people as a defect in the Guided_Story.

### Requirement 21: Build, loading and deploy compatibility

**User Story:** As the team, I want the redesign to keep the static GitHub Pages build working, so that judges can open it from a link.

**Traces to:** T, haunted-ward Requirement 2 and 14, D7

#### Acceptance Criteria

1. THE Guided_App SHALL fetch every data and results file by a relative path, so the build works under a GitHub Pages sub-path.
2. WHEN the Guided_App loads, THE Guided_App SHALL fetch `manifest.json` and only the records needed for the Case_Verifier, loading fallback records one at a time and only when needed.
3. WHEN the Preferred_Default_Id passes the Default_Check, THE Problem_Step SHALL enable the Play_Control within 3.0 s of first paint on the laptop target over a 10 Mbps connection.
4. WHERE the `motion` library is added, THE design SHALL state its gzipped bundle size and the reason it is needed, and THE Guided_App SHALL add no other animation or UI component library.
5. IF loading the manifest or a record fails, THEN THE Guided_App SHALL show a plain error naming what failed and SHALL keep the Expert_Mode_Control usable.

## Amendment A (product owner, 19:50 IST)

> "We shouldn't call it a 'guided story' bluntly, or it will look like a staged demo. It should be a simplified UI, and then a REAL input-output situation. Not faked or staged."

**Precedence.** Amendment A takes precedence over any conflicting earlier criterion in this document. Where an earlier criterion conflicts (for example Requirement 1.2 "Play the alarm", Requirement 3.10 "Replay", Requirement 14), the Amendment A criterion applies.

**Added glossary terms.**

- **Staging_Words**: the whole words "story", "stories", "guided", "demo", "demos", "scene", "scenes", "walkthrough", "let's" and "imagine", matched case-insensitively, plus any text matching the pattern "step N of M" (N and M digits).
- **UI_String**: a Strings_Module entry tagged as user-visible, of any tag.
- **Recording_Picker**: the "Choose a recording" control listing every manifest record.
- **Random_Control**: the "Random recording" button.
- **Selected_Record**: the record currently shown and analysed; replaces Story_Case in user-facing behaviour.
- **First_Analysis_Time**: the elapsed milliseconds, measured with `performance.now()`, around the first un-memoised Engine call for a given record and input.

### Requirement A1: No staging words in visible text

**User Story:** As a viewer, I want the interface to read as a working tool, so that it does not look like a staged demo.

#### Acceptance Criteria

1. THE Guided_App SHALL display only text free of Staging_Words, in every view including Expert_Mode.
2. THE Guided_App SHALL keep internal identifiers (file names, types, glossary terms such as Guided_Story) out of user-visible text, accessible names and titles.
3. THE test suite SHALL include a required test that every UI_String in `src/strings.ts` contains no Staging_Words (this covers the existing `hotkeys.scene1`-`hotkeys.scene4` strings, which must be reworded).
4. THE test suite SHALL include a required test that the rendered DOM text, accessible names and titles of the default view contain no Staging_Words.

### Requirement A2: Real input, visibly real

**User Story:** As a sceptical viewer, I want to see which real recording is being analysed and to choose another, so that I know the input is not staged.

#### Acceptance Criteria

1. THE landing view SHALL show the Selected_Record's record id, its sensors by Plain_Term, and the text "Real ICU recording, PhysioNet/Computing in Cardiology Challenge 2015".
2. THE Recording_Picker SHALL list every manifest record with its record id and one chip per sensor, and SHALL show no Expert_Label and no Split.
3. WHEN the user activates the Random_Control, THE Guided_App SHALL select a manifest record using a seed taken from that click event, so that repeated clicks produce varying selections.
4. WHEN the Guided_App loads, THE Guided_App SHALL select the runtime-verified Default_Case (Requirement 2, `a279l` preferred) as the Selected_Record.
5. THE Guided_App SHALL present the Default_Case with the same markup, labels and styling as any other Selected_Record, with no badge, highlight or text marking the Default_Case as special.

### Requirement A3: Any record works end to end

**User Story:** As a sceptical viewer, I want every recording to go through the same analysis, so that I see the engine's real output, including where it disagrees with the experts.

#### Acceptance Criteria

1. WHEN the user selects any manifest record, THE Guided_App SHALL run the replay, monitor alarm, per-sensor checks with Annotations, verdict, reasons, Challenge_Step and Expert_Reveal for that record.
2. THE Guided_App SHALL show the Engine's Verdict and Explanation for the Selected_Record as returned, including RETAIN verdicts on records whose Expert_Label is not asystole.
3. FOR ALL manifest records (1-4 channels, any mix of ECG, ABP and PLETH roles) and all Decision_Rule ids, every filled Explanation_Template SHALL be a complete sentence with every slot filled and no empty, "undefined", "null" or "NaN" text (property test over the manifest's channel combinations).

### Requirement A4: Control labels

**User Story:** As a viewer, I want controls that describe a real action, so that the interface reads as a tool.

#### Acceptance Criteria

1. THE landing view SHALL label its primary control "Check this alarm", replacing "Play the alarm".
2. WHEN the user activates "Check this alarm", THE Guided_App SHALL create or resume the Web Audio context inside the same user gesture and start the replay.
3. THE Guided_App SHALL keep the "Skip to verdict" control (Requirement 3.9).
4. THE Guided_App SHALL label the restart control "Check again", replacing "Replay".

### Requirement A5: Live proof of analysis

**User Story:** As a sceptical viewer, I want to see that the analysis ran in my browser, so that I know the result was computed, not recorded.

#### Acceptance Criteria

1. WHEN the verdict is shown, THE Guided_App SHALL show "Analysed in your browser in N ms" with N equal to the First_Analysis_Time for the Selected_Record and input.
2. WHEN the verdict is shown, THE Guided_App SHALL show the number of samples analysed, computed from the Selected_Record's channels.
3. THE Guided_App SHALL take N and the sample count only from runtime measurement and the record data, with no constant or stored value (unit test with a stubbed `performance.now()` and two records of different length).

### Requirement A6: Replay label

**User Story:** As a viewer, I want to know what the replay is, so that I understand it is real recorded signal.

#### Acceptance Criteria

1. WHILE the replay runs, THE Guided_App SHALL show the label "Replaying the real 30 seconds before the alarm, at 6× speed".

### Requirement A7: Separate arrest step withdrawn

**User Story:** As a viewer, I want to pick any true cardiac arrest myself, so that the arrest example is not hand-picked for me.

#### Acceptance Criteria

1. THE Guided_App SHALL offer no "Now watch a real cardiac arrest" control; Requirement 14 is withdrawn.
2. THE Recording_Picker SHALL allow the user to select any manifest record whose Label is asystole.
3. WHERE the pure `verifyArrest` function remains in the codebase, THE Guided_App SHALL make no UI call to `verifyArrest`.

### Requirement A8: Challenge and expert reveal kept

**User Story:** As a sceptical viewer, I want to try to fool Banshee and then check the experts, so that I can test the safety mechanism and judge it fairly.

#### Acceptance Criteria

1. WHEN the verdict is shown, THE Challenge_Step SHALL offer "Try to fool Banshee" with the four Guided_Faults (unplug, interference, freeze, fake heartbeat), computed by the Engine on the faulted signal (Requirements 10 and 11).
2. THE Expert_Reveal SHALL appear only after the user activates "What did the experts say?" (Requirement 12).

### Requirement A9: Remaining requirements still apply

**User Story:** As the product owner, I want the rest of this spec kept, so that the amendment changes framing, not safety or quality.

#### Acceptance Criteria

1. THE Guided_App SHALL meet the owner's 30-second acceptance criterion and every requirement in this document that does not conflict with Requirements A1-A8.
