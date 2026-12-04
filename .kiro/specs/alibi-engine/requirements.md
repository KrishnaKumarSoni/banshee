# Requirements Document

## Introduction

`alibi-engine` covers everything in Banshee except the UI screens: the project scaffold, data preparation, the signal and decision engine, the naive filter baseline, possessions (fault injection), metrics, the benchmark CLI, the Horde runner the browser calls, and the property tests P1-P4. The UI screens (alarm replay, Possession Lab, verification grid, Unleash the Horde, "Enter the ward") get their own spec and consume the interfaces defined here.

Banshee is a research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only.

### Assumptions

These were made without user review (headless run) and should be checked:

1. **Time axis.** A Processed_Record holds 3750 samples per channel at 125 Hz covering [Onset - 30.0 s, Onset). Sample i sits at Onset - 30.0 s + i / 125 s. Onset itself is the end of the record.
2. **ALARMS file.** The ALARMS file at the PhysioNet training URL has one line per record: `record_id,alarm_type,label`, where label 1 means true alarm and 0 means false alarm. Only lines with alarm type `Asystole` are used.
3. **Channel roles.** Signal names `I, II, III, V, aVR, aVL, aVF, MCL` (and any name the header marks as ECG) map to role ECG; `ABP` maps to ABP; `PLETH` maps to PLETH; `RESP` and any other name are dropped and logged.
4. **Integer encoding.** physical = stored × scale + offset. Missing or non-finite raw samples are stored as `null`.
5. **Split.** Stratified by label with a fixed seed: 15 of 22 true and 70 of 100 false alarms go to dev; the rest go to test.
6. **Trust-check windows.** Checks 1-5 judge the Evidence_Window. Check 6 compares Evidence_Window pulses with the Reference_Segment template. The Reference_Segment must itself pass checks 1-5 and contain at least 5 beats.
7. **Check 5 scope.** "Machine-perfect regularity" covers both beat-to-beat interval regularity and beat-to-beat amplitude/morphology regularity. Timing jitter alone (the jittered Ghost_Pulse) must not be enough to pass check 5.
8. **Alibi witness.** Any Trusted_Witness, including an ECG lead, can contradict asystole, subject to the Silent_Witness_Veto.
9. **Naive filter coverage.** The Naive_Filter uses the same coverage rule as Banshee (beats across the Evidence_Window with no gap of 4.0 s or more), minus the trust checks.
10. **Grid conditions.** For the verification grid, each of the 4 grid possessions targets the record's primary pulse channel (ABP if present, else PLETH, else the first ECG lead), starts at Onset - 16.0 s, uses strength 1.0, jitter 0 for Ghost_Pulse, and seed 2015.
11. **FN sweep.** The benchmark exit check additionally runs every grid possession on every channel of every true alarm, at start times Onset - 30.0 s, Onset - 16.0 s and Onset - 8.0 s.
12. **Data check command.** The data check is exposed as `npm run datacheck`.

### Open issues for review

1. **P2 versus the veto. RESOLVED in orchestrator review (Dec 4).** Kiro correctly found that the old P2 ("a clean RETAIN never becomes SUPPRESS under any possession") contradicts any veto built on negative evidence: disconnecting the vetoing lead removes the veto, and real lead-off looks identical. The proposed mitigation (treat a lead that goes bad as "went silent") would have turned the classic false asystole, ECG lead-off with ABP still pulsing, into RETAIN, which is the core use case and demo scene 1. Resolution: (a) P2 now says what it was meant to say: corruption never *creates* an alibi (Requirement 15.2). Removing evidence may change a verdict; P1 still guards every true alarm. (b) The ECG veto becomes the Silent_Witness_Veto. It applies to any role, and a Silent_Witness only needs Trust_Checks 1-3, because the old rule needed a *fully* trusted ECG lead, and full trust requires beats (check 4), so a truly silent ECG could never trigger it. No "went silent" mitigation.
2. **Possession over the Reference_Segment.** A Ghost_Pulse or Pulse_Shaped_Noise possession starting at Onset - 30.0 s also corrupts the Reference_Segment, so check 6 compares the attack with itself. In that case the defence rests on check 5 (Assumption 7) and on beat-to-beat shape consistency. P1 failures from this case are expected to drive the engine to be more conservative.
3. **Conflict between two pulse witnesses. RESOLVED (Dec 4).** Yes: the Silent_Witness_Veto applies to every role, so a clean PLETH showing a 4.0 s gap vetoes a covering ABP. This follows the prime directive: conflicting evidence means RETAIN.

## Glossary

- **Banshee**: The whole application.
- **Engine**: The pure TypeScript module in `src/engine/`. It has no DOM or React imports and runs in the browser and in Node.
- **Onset**: The alarm onset time, 300 s into the raw PhysioNet record, and the end of a Processed_Record.
- **Processed_Record**: One alarm's 30 s of pre-onset data at 125 Hz, stored as JSON in `public/data/`.
- **Manifest**: `public/data/manifest.json`, listing every Processed_Record with record id, label, split and available channels.
- **Label**: `true` (true asystole alarm) or `false` (false alarm), from the ALARMS file.
- **Split**: `dev` or `test`. Thresholds may be tuned on dev only.
- **Channel**: One signal in a Processed_Record, with a role of ECG, ABP or PLETH.
- **Pulse_Channel**: A Channel with role ABP or PLETH.
- **Witness**: A Channel considered as evidence of a beating heart.
- **Record_Codec**: The Engine component that decodes a Processed_Record JSON into physical-unit sample arrays and encodes sample arrays into the integer format.
- **Data_Prep_Script**: `scripts/prepare_data.py`.
- **Beat_Detector**: The Engine component that finds beats in one Channel: QRS complexes for ECG, pulse peaks for ABP and PLETH.
- **Trust_Checker**: The Engine component that runs the six trust checks on one Channel.
- **Trust_Check**: One of the six checks in safety.md: (1) flat/disconnected, (2) clipped/frozen, (3) noise-dominated, (4) implausible rate, (5) implausible beat-to-beat variation, (6) pulse shape inconsistent with the Reference_Segment.
- **Trusted_Witness**: A Channel that passes all six Trust_Checks (an alibi witness: it says "the heart is beating").
- **Silent_Witness**: A Channel that passes Trust_Checks 1-3 (connected, not clipped or frozen, not noise-dominated) and has a Longest_Gap of 4.0 s or more in the Evidence_Window (it says "no beats"). Trust_Checks 4-6 do not apply, because they need beats. A Channel that fails checks 1-3 is neither kind of witness: it is no evidence.
- **Evidence_Window**: Exactly [Onset - 16.0 s, Onset].
- **Reference_Segment**: [Onset - 30.0 s, Onset - 20.0 s], the first 10 s of the Processed_Record.
- **Longest_Gap**: The largest of: Evidence_Window start to first beat, every interval between consecutive beats, and last beat to Onset. With no beats it equals 16.0 s.
- **Full_Coverage**: A Channel has Full_Coverage when its Longest_Gap in the Evidence_Window is less than 4.0 s.
- **Silent_Witness_Veto**: The rule that any Silent_Witness, of any role, forces RETAIN regardless of other Channels.
- **Decision_Engine**: The Engine component that returns Banshee's Verdict.
- **Verdict**: `RETAIN` or `SUPPRESS`.
- **Explanation**: The structured record attached to every Verdict: one Channel_Report per Channel plus the Decision_Rule.
- **Channel_Report**: Role, trust verdict, failed Trust_Check (if any), beats found, heart rate in bpm, and Longest_Gap for one Channel.
- **Decision_Rule**: The identifier and text of the rule that decided the Verdict.
- **Naive_Filter**: The baseline that uses the Beat_Detector on Pulse_Channels only, with no Trust_Checks.
- **Possession**: A seeded, pure fault-injection function applied to one Channel from a start time to Onset.
- **Grid_Possession**: One of the 4 Possessions shown in the verification grid: Disconnect, Noise, Freeze, Ghost_Pulse.
- **Attack_Family**: One of the 5 Possession kinds used by the Horde and property tests: the 4 Grid_Possessions plus Pulse_Shaped_Noise.
- **Disconnect**: Possession that sets samples to flat zero.
- **Noise**: Possession that adds strong random noise plus motion spikes.
- **Freeze**: Possession that holds the last value before the start time.
- **Ghost_Pulse**: Possession that replaces samples with a synthetic periodic pulse at a rate of 30-200 bpm with a jitter parameter of 0-20% beat-to-beat interval variation.
- **Pulse_Shaped_Noise**: Possession that replaces samples with random noise band-limited to 0.5-3 Hz. Used by the Horde and tests only.
- **Seeded_RNG**: The Engine's deterministic pseudo-random generator.
- **Metrics_Calculator**: The Engine component that computes TP, FN, TN, FP, false alarms caught, true alarms missed and PhysioNet score.
- **Benchmark_CLI**: The Node program run by `npm run bench`.
- **Data_Check_CLI**: The Node program run by `npm run datacheck`.
- **Horde_Runner**: The Engine component the browser calls to run fast-check properties in batches with progress reporting.
- **Counterexample**: A record id plus full Possession parameters (family, channel, start time, strength, rate, jitter, seed) that violates P1 or P2.
- **Property_Suite**: The Vitest + fast-check tests for P1-P5.

## Requirements

### Requirement 1: Project scaffold

**User Story:** As a Banshee developer, I want a working Vite + React + TypeScript project with tests and scripts, so that the engine, benchmark and UI share one build.

#### Acceptance Criteria

1. THE Banshee project SHALL use Vite, React and TypeScript with `strict` enabled in the TypeScript configuration.
2. THE Banshee project SHALL define the npm scripts `dev`, `build`, `test`, `bench` and `datacheck`.
3. WHEN `npm test` is run, THE Banshee project SHALL run all Vitest unit and property tests once, without watch mode, and exit non-zero on any failure.
4. THE Banshee project SHALL list fast-check under runtime `dependencies`, because the browser runs the Horde.
5. WHEN `npm run build` is run, THE Banshee project SHALL produce a static build with a relative base path that loads correctly from a GitHub Pages sub-path.
6. THE Banshee project SHALL contain a unit test that fails if any file under `src/engine/` contains `Math.random`, imports `react`, or references `window` or `document`.
7. THE Banshee project SHALL show the PhysioNet/CinC Challenge 2015 attribution under the Open Data Commons Attribution License, and the "research prototype, not a medical device" disclaimer, in the README.

### Requirement 2: Data preparation

**User Story:** As a Banshee developer, I want a script that downloads and processes the 122 asystole records, so that the app and benchmark use the same small, committed dataset.

#### Acceptance Criteria

1. WHEN the Data_Prep_Script runs, THE Data_Prep_Script SHALL read the ALARMS file and select every record whose alarm type is `Asystole`.
2. WHEN the Data_Prep_Script runs, THE Data_Prep_Script SHALL download the `.hea` and `.mat` file of each selected record from `https://physionet.org/files/challenge-2015/1.0.0/training/` into `data/raw/`, skipping files that already exist.
3. IF a download fails, THEN THE Data_Prep_Script SHALL retry up to 3 times and then exit non-zero naming the failed file.
4. THE Data_Prep_Script SHALL use the `wfdb` package when it imports successfully, and otherwise read `.mat` files with scipy and parse `.hea` files directly.
5. WHEN processing a record, THE Data_Prep_Script SHALL keep only [Onset - 30.0 s, Onset) and resample each kept Channel to 125 Hz with anti-alias filtering, producing 3750 samples per Channel.
6. WHEN processing a record, THE Data_Prep_Script SHALL keep every ECG lead, ABP and PLETH in physical units, and drop RESP and any unrecognised signal with a log line.
7. THE Data_Prep_Script SHALL store each Channel as integers with a per-Channel scale and offset such that the decoded value is within scale / 2 of the resampled physical value, and SHALL store missing or non-finite samples as `null`.
8. THE Data_Prep_Script SHALL assign Splits using a fixed seed, stratified by Label, with 15 true and 70 false alarms in dev and 7 true and 30 false alarms in test.
9. WHEN the Data_Prep_Script finishes, THE Data_Prep_Script SHALL write `public/data/manifest.json` containing, for each record, the record id, Label, Split and available Channel names with roles, and one Processed_Record JSON file per record.
10. WHEN the Data_Prep_Script finishes, THE Data_Prep_Script SHALL print the record count by Label and Split and the total size of `public/data/`, and exit non-zero if the count is not 122 (100 false, 22 true) or the size is 15 MB or more.
11. WHEN the Data_Prep_Script is run twice on the same raw files, THE Data_Prep_Script SHALL produce byte-identical files in `public/data/`.

### Requirement 3: Record codec

**User Story:** As a Banshee developer, I want one tested decoder for the processed format, so that the browser, the benchmark and the tests read records identically.

#### Acceptance Criteria

1. WHEN given a Processed_Record JSON, THE Record_Codec SHALL decode each Channel into a Float64 array of physical values using physical = stored × scale + offset, with `null` decoded as NaN.
2. IF a Processed_Record JSON is missing a required field or has a Channel whose sample count differs from 3750, THEN THE Record_Codec SHALL return a descriptive error naming the record and the field.
3. THE Record_Codec SHALL encode a physical sample array, scale and offset into the integer Processed_Record Channel format.
4. FOR ALL valid Processed_Record JSON values, decoding then encoding then decoding SHALL produce sample arrays equal to the first decode (round-trip property).
5. FOR ALL finite physical sample arrays, encoding then decoding SHALL produce values within scale / 2 of the originals.
6. THE Record_Codec SHALL run in the browser (from fetched JSON) and in Node (from files read from `public/data/`).

### Requirement 4: Beat detection

**User Story:** As a biomedical engineer, I want each channel's beats found by a detector suited to its signal type, so that heart rate and gaps are measured per witness.

#### Acceptance Criteria

1. WHEN given an ECG Channel, THE Beat_Detector SHALL return the sample times of detected QRS complexes.
2. WHEN given an ABP or PLETH Channel, THE Beat_Detector SHALL return the sample times of detected pulse peaks.
3. THE Beat_Detector SHALL read only samples at or before Onset.
4. THE Beat_Detector SHALL enforce a refractory period such that no two returned beats are closer than 0.3 s apart (200 bpm).
5. WHEN a Channel is flat, all NaN, or empty, THE Beat_Detector SHALL return an empty beat list.
6. WHEN given a clean synthetic signal with beats at known times at 30-200 bpm, THE Beat_Detector SHALL return each beat within 0.1 s of its true time, with no extra beats.
7. THE Beat_Detector SHALL produce identical output for identical input.

### Requirement 5: Trust checks

**User Story:** As a safety assurance engineer, I want every witness checked before it is believed, so that a faulty or possessed sensor cannot provide an alibi.

#### Acceptance Criteria

1. WHEN given a Channel and its beats, THE Trust_Checker SHALL run Trust_Checks 1-6 in order and report the first failed Trust_Check, or none.
2. IF the Evidence_Window of a Channel is flat, disconnected, or contains any NaN sample, THEN THE Trust_Checker SHALL fail Trust_Check 1.
3. IF the Evidence_Window of a Channel shows clipping at a constant extreme value or a frozen run of identical samples, THEN THE Trust_Checker SHALL fail Trust_Check 2.
4. IF the Evidence_Window of a Channel is dominated by noise according to the noise threshold in the threshold module, THEN THE Trust_Checker SHALL fail Trust_Check 3.
5. IF the heart rate from beats in the Evidence_Window is below 30 bpm or above 200 bpm, or fewer than 2 beats exist, THEN THE Trust_Checker SHALL fail Trust_Check 4.
6. IF beat-to-beat intervals or beat-to-beat amplitudes in the Evidence_Window vary less than the minimum-variation threshold (machine-perfect regularity), or more than the maximum-variation threshold, THEN THE Trust_Checker SHALL fail Trust_Check 5.
7. IF the Reference_Segment of a Channel fails any of Trust_Checks 1-5 or contains fewer than 5 beats, THEN THE Trust_Checker SHALL fail Trust_Check 6.
8. IF the pulse shape of beats in the Evidence_Window does not match the template built from Reference_Segment beats of the same Channel within the shape threshold, THEN THE Trust_Checker SHALL fail Trust_Check 6.
9. THE Trust_Checker SHALL mark a Channel as a Trusted_Witness only when the Channel passes all six Trust_Checks.
10. THE Trust_Checker SHALL read every numeric threshold from a single threshold module that records, next to each value, that the value was tuned on dev records only.
11. THE Trust_Checker SHALL mark a Channel as a Silent_Witness when it passes Trust_Checks 1-3 and its Longest_Gap in the Evidence_Window is 4.0 s or more, and SHALL report Silent_Witness status in the Channel_Report.

### Requirement 6: Channel reports

**User Story:** As a clinician-facing developer, I want a report per channel, so that the alibi report can say what each witness showed and why it was or was not believed.

#### Acceptance Criteria

1. WHEN a Channel is analysed, THE Engine SHALL produce a Channel_Report with the Channel name, role (ECG, ABP or PLETH), trust verdict (trusted or untrusted), failed Trust_Check number and name (or none), beats found in the Evidence_Window, heart rate in bpm (or null with fewer than 2 beats), and Longest_Gap in seconds.
2. THE Engine SHALL compute Longest_Gap including the gap from the Evidence_Window start to the first beat and the gap from the last beat to Onset.
3. WHEN a Channel has no beats in the Evidence_Window, THE Engine SHALL report a Longest_Gap of 16.0 s.

### Requirement 7: Banshee decision

**User Story:** As an ICU alarm safety engineer, I want an alarm suppressed only on positive, trustworthy evidence of a pulse, so that a real asystole is never silenced.

#### Acceptance Criteria

1. WHEN given a Processed_Record, THE Decision_Engine SHALL return a Verdict of RETAIN or SUPPRESS together with an Explanation.
2. IF any Channel of any role is a Silent_Witness, THEN THE Decision_Engine SHALL return RETAIN with the Silent_Witness_Veto Decision_Rule naming every Silent_Witness, regardless of other Channels.
3. WHEN the Silent_Witness_Veto does not apply and at least one Trusted_Witness has Full_Coverage, THE Decision_Engine SHALL return SUPPRESS with the alibi-confirmed Decision_Rule naming every Trusted_Witness that has Full_Coverage.
4. WHEN no Trusted_Witness has Full_Coverage, THE Decision_Engine SHALL return RETAIN with the no-trustworthy-alibi Decision_Rule.
5. IF a Processed_Record has no Channels, or decoding fails, THEN THE Decision_Engine SHALL return RETAIN with a Decision_Rule stating the missing evidence.
6. IF any computation for a Channel throws or produces a non-finite result, THEN THE Decision_Engine SHALL treat that Channel as untrusted and record the reason in the Channel_Report.
7. THE Decision_Engine SHALL read only samples at or before Onset; samples after Onset SHALL have no effect on the Verdict or the Explanation.
8. THE Decision_Engine SHALL produce an identical Verdict and Explanation for identical input.
9. THE Decision_Engine SHALL expose the display labels "BANSHEE SCREAMS: no trustworthy alibi" for RETAIN and "ALIBI CONFIRMED: trusted evidence of pulse" for SUPPRESS, and SHALL use the words "false alarm" in neither label nor any Decision_Rule text.
10. THE Decision_Engine SHALL NOT read a record's Label or Split; records that differ only in Label or Split SHALL receive identical Verdicts and Explanations.

### Requirement 8: Explanation completeness

**User Story:** As a safety assurance engineer, I want every verdict to carry a complete explanation, so that every decision can be audited.

#### Acceptance Criteria

1. THE Decision_Engine SHALL attach to every Verdict an Explanation containing exactly one Channel_Report for each Channel in the input, in input order.
2. THE Decision_Engine SHALL attach to every Verdict a Decision_Rule with a non-empty identifier and non-empty text.

### Requirement 9: Naive filter baseline

**User Story:** As a demo presenter, I want a naive filter for comparison, so that the audience sees why trust checks matter.

#### Acceptance Criteria

1. WHEN given a Processed_Record, THE Naive_Filter SHALL run the same Beat_Detector on ABP and PLETH Channels only, with no Trust_Checks.
2. WHEN any ABP or PLETH Channel has Full_Coverage according to the Beat_Detector, THE Naive_Filter SHALL return SUPPRESS; otherwise THE Naive_Filter SHALL return RETAIN.
3. THE Naive_Filter SHALL return a per-Channel report of beats found, heart rate and Longest_Gap for each ABP and PLETH Channel, and the rule that decided its verdict.
4. THE Decision_Engine SHALL compute Banshee's Verdict without calling the Naive_Filter.

### Requirement 10: Possessions

**User Story:** As a chaos engineer, I want seeded fault injection on one channel, so that I can attack Banshee and the naive filter reproducibly.

#### Acceptance Criteria

1. THE Engine SHALL provide each Attack_Family (Disconnect, Noise, Freeze, Ghost_Pulse, Pulse_Shaped_Noise) as a pure function taking a Processed_Record, a target Channel name, a start time in [Onset - 30.0 s, Onset], a strength in [0, 1], and a seed, and returning a new Processed_Record.
2. THE Possession functions SHALL leave the input Processed_Record unmodified.
3. THE Possession functions SHALL leave every sample before the start time and every non-target Channel unchanged, and SHALL keep the sample count of every Channel.
4. WHEN Disconnect is applied, THE Possession function SHALL set every target sample from the start time to Onset to 0.
5. WHEN Freeze is applied, THE Possession function SHALL set every target sample from the start time to Onset to the last sample value before the start time (or to the first sample when the start time is Onset - 30.0 s).
6. WHEN Noise is applied, THE Possession function SHALL add random noise and motion spikes whose amplitude scales with strength and with the target Channel's amplitude in the Reference_Segment.
7. WHEN Ghost_Pulse is applied, THE Possession function SHALL replace target samples with a synthetic pulse at a rate in [30, 200] bpm and a jitter in [0, 0.20] beat-to-beat interval variation, both given as parameters.
8. WHEN Ghost_Pulse is applied with jitter 0, THE Possession function SHALL produce beat intervals that are identical within one sample.
9. WHEN Pulse_Shaped_Noise is applied, THE Possession function SHALL replace target samples with random noise band-limited to 0.5-3 Hz, with amplitude scaled by strength and by the target Channel's Reference_Segment amplitude.
10. THE Possession functions SHALL draw all randomness from the Seeded_RNG, so that the same arguments produce identical output.
11. THE Engine SHALL expose the 4 Grid_Possessions as the verification grid's possession list, and SHALL expose Pulse_Shaped_Noise only in the Attack_Family list used by the Horde_Runner and the Property_Suite.

### Requirement 11: Metrics

**User Story:** As a safety assurance engineer, I want the metrics computed exactly as defined, so that results are comparable with the PhysioNet challenge.

#### Acceptance Criteria

1. WHEN given Labels and Verdicts, THE Metrics_Calculator SHALL count TP (true alarm RETAIN), FN (true alarm SUPPRESS), TN (false alarm SUPPRESS) and FP (false alarm RETAIN).
2. THE Metrics_Calculator SHALL compute false alarms caught = TN / (TN + FP), true alarms missed = FN, and PhysioNet score = (TP + TN) / (TP + TN + FP + 5 × FN).
3. IF a denominator is 0, THEN THE Metrics_Calculator SHALL report the metric as null.
4. FOR ALL Label and Verdict lists, TP + FN SHALL equal the number of true alarms and TN + FP SHALL equal the number of false alarms (invariant).

### Requirement 12: Data check before tuning

**User Story:** As a Banshee developer, I want to see what every witness shows on the 22 true alarms before tuning, so that problems on real arrests surface first.

#### Acceptance Criteria

1. WHEN `npm run datacheck` is run, THE Data_Check_CLI SHALL load all 22 true alarms and print, per record and per Channel, the role, trust verdict, failed Trust_Check, beats found, heart rate and Longest_Gap.
2. WHEN `npm run datacheck` is run, THE Data_Check_CLI SHALL print Banshee's Verdict and Decision_Rule for each true alarm on clean data.
3. IF any true alarm receives SUPPRESS on clean data, THEN THE Data_Check_CLI SHALL list the record ids under a "TRUE ALARMS SUPPRESSED" heading and exit non-zero.

### Requirement 13: Benchmark CLI

**User Story:** As a hackathon judge, I want real numbers from a reproducible benchmark, so that Banshee's claims can be checked.

#### Acceptance Criteria

1. WHEN `npm run bench` is run, THE Benchmark_CLI SHALL evaluate Banshee and the Naive_Filter on all 122 records under 5 conditions: clean plus each Grid_Possession with the parameters in Assumption 10.
2. WHEN `npm run bench` is run, THE Benchmark_CLI SHALL write `public/results/benchmark.json` containing, per record and condition, both verdicts and Banshee's Decision_Rule, and, per Split and condition, the metrics from Requirement 11 for Banshee and the Naive_Filter.
3. WHEN `npm run bench` is run, THE Benchmark_CLI SHALL also run the FN sweep in Assumption 11 and record its attack count and any true alarm SUPPRESS in `benchmark.json`.
4. WHEN `npm run bench` is run, THE Benchmark_CLI SHALL report the Silent_Witness_Veto cost on dev: the number of dev false alarms that are RETAIN with the Silent_Witness_Veto Decision_Rule and would be SUPPRESS without the Silent_Witness_Veto.
5. WHEN `npm run bench` finishes, THE Benchmark_CLI SHALL print a summary with dev and test results reported separately, phrased as "0 of N true alarms missed" style counts.
6. IF any true alarm receives SUPPRESS under any condition or in the FN sweep, THEN THE Benchmark_CLI SHALL print each offending record, condition and Possession parameters and exit non-zero.
7. WHEN `npm run bench` is run twice on the same data, THE Benchmark_CLI SHALL produce `benchmark.json` files that are identical except for a single `generatedAt` timestamp field.
8. THE Benchmark_CLI SHALL use the words "safe", "proven" and "false alarm" in none of its printed verdict labels or claims, and SHALL include the research-prototype disclaimer in the printed summary.

### Requirement 14: Horde runner

**User Story:** As a demo presenter, I want the property tests to run live in the browser with progress, so that the audience watches thousands of attacks fail to silence a real alarm.

#### Acceptance Criteria

1. THE Horde_Runner SHALL accept a list of decoded Processed_Records with Labels, a total attack budget, a batch size, and a seed.
2. WHEN started, THE Horde_Runner SHALL generate attacks with fast-check over all 5 Attack_Families, every Channel of each record, start times in [Onset - 30.0 s, Onset], strengths in [0, 1], Ghost_Pulse rates in [30, 200] bpm, Ghost_Pulse jitter in [0, 0.20], and seeds.
3. WHILE running, THE Horde_Runner SHALL check P1 on true alarms and P2 on every record, for the attacked Channel.
4. WHEN a batch completes, THE Horde_Runner SHALL report attacks tried, true alarms silenced (P1 violations), P2 violations, and every Counterexample found so far.
5. WHILE running, THE Horde_Runner SHALL yield to the caller between batches, with each batch of the default size completing in under 100 ms on the developer machine.
6. WHEN the caller requests cancellation, THE Horde_Runner SHALL stop after the current batch and report final totals.
7. WHEN a run ends with no violations, THE Horde_Runner SHALL report the result as "no counterexample found in X attacks", where X is the attack count.
8. WHEN the Horde_Runner is run twice with the same records, budget, batch size and seed, THE Horde_Runner SHALL report identical totals and Counterexamples.
9. THE Horde_Runner SHALL run in the browser and in Node, with no DOM imports.

### Requirement 15: Property tests

**User Story:** As a safety assurance engineer, I want P1-P5 enforced in the test suite, so that no change can silently break the safety rules.

#### Acceptance Criteria

1. THE Property_Suite SHALL contain a test named with the prefix "P1:" that checks, for every true alarm and random attacks over all 5 Attack_Families (including Ghost_Pulse jitter in [0, 0.20] and Pulse_Shaped_Noise) and every Channel, start time and strength, that Banshee never returns SUPPRESS.
2. THE Property_Suite SHALL contain a test named with the prefix "P2:" that checks, for every record and random attacks over all 5 Attack_Families, that the attacked Channel is a Trusted_Witness with Full_Coverage in the possessed record only if it was one in the clean record (corruption never creates an alibi).
3. THE Property_Suite SHALL contain a test named with the prefix "P3:" that checks, for random records and random appended samples after Onset (including NaN, infinities and extreme values), that the Verdict and Explanation equal those without the appended samples.
4. THE Property_Suite SHALL contain a test named with the prefix "P4:" that checks, for random clean and possessed records, that every Explanation has one Channel_Report per input Channel and a non-empty Decision_Rule.
5. THE Property_Suite SHALL run the P1-P4 properties against the real Processed_Records in `public/data/` and against seeded synthetic records.
6. IF a P1 or P2 property fails, THEN THE Banshee developer SHALL make the Engine more conservative and SHALL leave the property, its generators and its ranges unchanged.
7. THE Property_Suite SHALL share the attack generators with the Horde_Runner, so that both cover the same parameter space.
8. THE Property_Suite SHALL contain a test named with the prefix "P5:" that checks, for random records, that flipping the Label or changing the Split leaves the Verdict and Explanation unchanged (the engine never sees the answer).

### Requirement 16: Dev-only tuning and honest claims

**User Story:** As a hackathon judge, I want tuning kept off the test set and claims kept honest, so that the reported numbers mean what they say.

#### Acceptance Criteria

1. WHERE a threshold-tuning script exists, THE tuning script SHALL load only records whose Split is dev.
2. THE Banshee project SHALL report results with the forms "0 of N true alarms missed" and "no counterexample found in X attacks", and SHALL describe results as applying to this dataset only.
3. THE Banshee project SHALL use the words "safe" or "proven" in none of its result claims.
