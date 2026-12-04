# Implementation Plan: alibi-engine

## Overview

Build order puts real `npm run bench` numbers on screen as early as possible. A rough engine is wired end to end first (codec → detectors → trust checks → decision → naive filter), then the data check runs on the 22 true alarms before any tuning, then the 4 grid possessions, metrics and bench CLI. Refinement (dev only), the full attack families, the property suite and the Horde runner come after. All engine code is TypeScript under `src/engine/`; data prep is Python 3 in `scripts/prepare_data.py`.

Safety rule for every task: when a property or the bench FN check fails, make the engine more conservative. Never weaken a test, generator or range.

## Tasks

- [x] 1. Scaffold the project
  - [x] 1.1 Create the Vite + React + TypeScript project with strict mode, npm scripts and README
    - `tsconfig` `strict: true`; Vite `base: "./"` for GitHub Pages sub-paths
    - Scripts: `dev`, `build`, `test` (`vitest --run`), `bench` (`tsx scripts/bench.ts`), `datacheck` (`tsx scripts/datacheck.ts`)
    - `fast-check` under runtime `dependencies`; `vitest`, `tsx` under devDependencies
    - README: PhysioNet/CinC 2015 attribution (ODC Attribution License) and "research prototype, not a medical device"
    - `.gitignore` covers `data/raw/` and `.venv/`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7_
  - [x] 1.2 Add engine foundations: `types.ts`, `rng.ts`, `thresholds.ts`
    - Types from the design (Role, Verdict, Channel, ProcessedRecord, ChannelReport, DecisionRule, Explanation)
    - Seeded_RNG (mulberry32), pure; constants: Onset 30.0 s, fs 125, 3750 samples, Evidence_Window [14,30), Reference_Segment [0,10), gap limit 4.0 s, refractory 0.3 s
    - Every threshold in `thresholds.ts` tagged `tunedOn: "dev"`
    - _Requirements: 5.10, 10.10_
  - [x] 1.3 Write the engine purity guard test
    - Fails if any file under `src/engine/` contains `Math.random`, imports `react`, or references `window` or `document`
    - _Requirements: 1.6_

- [x] 2. Prepare the data
  - [x] 2.1 Implement `scripts/prepare_data.py`
    - Read ALARMS, select `Asystole`; download `.hea`/`.mat` into `data/raw/`, skip existing, retry ×3 then exit non-zero naming the file
    - Use `wfdb` if it imports, else scipy `.mat` + hand-parsed `.hea`
    - Keep [Onset-30 s, Onset), anti-alias resample to 125 Hz (3750 samples); keep ECG leads, ABP, PLETH; drop RESP and unknown signals with a log line
    - Integer encoding with per-channel scale/offset (error ≤ scale/2), non-finite → `null`
    - Fixed-seed stratified split: dev 15 true / 70 false, test 7 true / 30 false
    - Write `public/data/manifest.json` and one JSON per record; print counts by label/split and total size; exit non-zero unless 122 records (22 true, 100 false) and size < 15 MB
    - Deterministic output (sorted keys, fixed float formatting)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11_
  - [ ]* 2.2 Write a smoke test that re-runs the script on cached raw files and checks byte-identical output
    - _Requirements: 2.11_

- [x] 3. Record codec and loaders
  - [x] 3.1 Implement `src/engine/codec.ts` (`decode`, `encode`, `CodecError`)
    - physical = stored × scale + offset, `null` → NaN; error names record and field on missing field or length ≠ 3750
    - _Requirements: 3.1, 3.2, 3.3_
  - [x] 3.2 Implement record loaders for Node (`scripts/lib/loadRecords.ts`, reads `public/data/`) and browser (`src/data/loadRecords.ts`, fetch, lazy per record)
    - Both go through `codec.decode`; Node loader can filter by split
    - _Requirements: 3.6, 16.1_
  - [ ]* 3.3 Write property test for codec structural round-trip
    - **Property 5: Codec structural round-trip**
    - **Validates: Requirements 3.4**
  - [x]* 3.4 Write property test for codec numeric precision
    - **Property 6: Codec numeric precision**
    - **Validates: Requirements 3.5, 2.7**
  - [ ]* 3.5 Write unit tests for codec errors and edge cases (missing field, wrong length, all-null channel)
    - _Requirements: 3.2_

- [x] 4. Rough engine wired end to end
  - [x] 4.1 Implement rough `src/engine/beats.ts` (`detectBeats`)
    - ECG: Pan-Tompkins-style QRS; ABP/PLETH: lowpass + slope + adaptive-threshold peaks
    - 0.3 s refractory; only the 3750 pre-onset samples read; flat/all-NaN/empty → `[]`; deterministic
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.7_
  - [x] 4.2 Implement `src/engine/report.ts` (`buildReport`, Longest_Gap, heart rate)
    - Longest_Gap includes window start → first beat and last beat → Onset; no beats → 16.0 s; HR null with < 2 beats
    - _Requirements: 6.1, 6.2, 6.3_
  - [x] 4.3 Implement rough `src/engine/trust.ts` (`checkTrust`) with all six checks in order, first failure reported
    - Checks 1-5 on Evidence_Window, check 6 against the Reference_Segment template (reference must pass 1-5 and have ≥ 5 beats)
    - Initial thresholds from the design table, read from `thresholds.ts`; check 5 timing (RR CoV) only for now
    - Also return `silent`: passes checks 1-3 and Longest_Gap ≥ 4.0 s (Silent_Witness; checks 4-6 not applied)
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11_
  - [x] 4.4 Implement `src/engine/decision.ts` (`decide(input: EngineInput)`: no label or split in the input)
    - Rules in order: `no-evidence` → `silent-witness-veto` (any role; names every silent witness) → `alibi-confirmed` (names every covering trusted witness) → `no-trustworthy-alibi`
    - Per-channel throw or non-finite → untrusted with reason; one Channel_Report per input channel in order; non-empty rule id and text
    - Display labels "BANSHEE SCREAMS: no trustworthy alibi" / "ALIBI CONFIRMED: trusted evidence of pulse"; no "false alarm" in labels or rule text
    - Does not call the Naive_Filter
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 8.1, 8.2, 9.4_
  - [x] 4.5 Implement `src/engine/naive.ts` (`naiveFilter`)
    - Same detector on ABP/PLETH only, no trust checks; SUPPRESS if any has Full_Coverage; per-channel report and rule
    - _Requirements: 9.1, 9.2, 9.3_
  - [x] 4.6 Export the public engine API from `src/engine/index.ts` (decode, decide, naiveFilter, labels, constants)
    - _Requirements: 3.6, 7.1, 9.1_
  - [ ]* 4.7 Write property test for detector refractory period
    - **Property 7: Detector refractory period**
    - **Validates: Requirements 4.4**
  - [ ]* 4.8 Write property test for Longest_Gap definition
    - **Property 11: Longest_Gap definition**
    - **Validates: Requirements 6.2, 6.3**
  - [ ]* 4.9 Write property test that a channel is trusted iff all six checks pass
    - **Property 9: A channel is trusted iff all six checks pass**
    - **Validates: Requirements 5.9**
  - [x]* 4.10 Write property test that the silent-witness veto forces RETAIN
    - **Property 12: Silent-witness veto forces RETAIN**
    - **Validates: Requirements 7.2, 5.11**
  - [x]* 4.11 Write unit tests for decision rules on hand-built records
    - Lead-off ECG (flat zero) + clean ABP → SUPPRESS `alibi-confirmed`; noisy ECG + clean ABP → SUPPRESS; clean, connected ECG with no QRS + clean ABP → RETAIN `silent-witness-veto`; all silent → RETAIN; no channels → `no-evidence`; label wording has no "false alarm"
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.9_

- [x] 5. Data check on the 22 true alarms (before any tuning)
  - [x] 5.1 Implement `scripts/datacheck.ts` (`npm run datacheck`)
    - Per true alarm and channel: role, trust verdict, failed check, beats, HR, Longest_Gap; then Banshee verdict and rule on clean data
    - Any true alarm SUPPRESS → list under "TRUE ALARMS SUPPRESSED" and exit non-zero
    - _Requirements: 12.1, 12.2, 12.3_
  - [x] 5.2 Run `npm run datacheck` on the untuned engine and save the output to `notes/datacheck-baseline.md`
    - Report every true alarm SUPPRESSed on clean data before tuning anything; if any, make the engine more conservative (dev evidence only) and re-run until none
    - _Requirements: 12.3, 16.1_
  - [ ]* 5.3 Write an integration test for datacheck exit code using a fixture where a true alarm is SUPPRESSed
    - _Requirements: 12.3_

- [x] 6. Checkpoint: run `npm test` and `npm run datacheck`
  - Ensure all tests pass and no true alarm is SUPPRESSed on clean data, ask the user if questions arise.

- [x] 7. Grid possessions
  - [x] 7.1 Implement `src/engine/possess.ts` with Disconnect, Noise, Freeze, Ghost_Pulse and `GRID_POSSESSIONS`
    - Pure, input unchanged; only target channel from start to Onset changes; sample counts kept; all randomness from Seeded_RNG
    - Noise amplitude ∝ strength × Reference_Segment amplitude; Ghost_Pulse takes `{rateBpm, jitter}` (jitter 0 periodic for now)
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.10, 10.11_
  - [x]* 7.2 Write property test for possession purity and locality
    - **Property 13: Possession purity and locality**
    - **Validates: Requirements 10.2, 10.3**
  - [ ]* 7.3 Write property test that Ghost_Pulse jitter 0 is periodic
    - **Property 14: Ghost_Pulse jitter 0 is periodic**
    - **Validates: Requirements 10.8**

- [x] 8. Metrics and benchmark CLI
  - [x] 8.1 Implement `src/engine/metrics.ts` (`computeMetrics`)
    - TP/FN/TN/FP, false alarms caught, true alarms missed, PhysioNet score; null on zero denominator
    - _Requirements: 11.1, 11.2, 11.3_
  - [ ]* 8.2 Write property test for the metrics counting invariant
    - **Property 15: Metrics counting invariant**
    - **Validates: Requirements 11.4**
  - [x] 8.3 Implement `scripts/bench.ts` (`npm run bench`)
    - 122 records × 5 conditions (clean + 4 grid possessions, Assumption 10 params) for Banshee and Naive_Filter
    - FN sweep (Assumption 11): every grid possession × every channel × every true alarm at starts Onset-30, -16, -8 s
    - Write `public/results/benchmark.json` (per record/condition verdicts + rule; per split/condition metrics; sweep attack count and offenders); deterministic except `generatedAt`
    - Print dev and test separately in "0 of N true alarms missed" form plus the research-prototype disclaimer; no "safe", "proven" or "false alarm"
    - Any true alarm SUPPRESS in any condition or sweep → print record, condition and possession params, exit non-zero
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.6, 13.7, 13.8, 16.2, 16.3_
  - [ ]* 8.4 Write integration tests for bench: non-zero exit on an injected FN fixture, and two runs identical except `generatedAt`
    - _Requirements: 13.6, 13.7_

- [x] 9. Checkpoint: run `npm test` and `npm run bench`
  - Ensure all tests pass and the bench exits zero with real dev/test numbers in `public/results/benchmark.json`, ask the user if questions arise.

- [x] 10. Refine detectors and trust checks on dev only
  - [x] 10.1 Implement `scripts/tune.ts` that loads only dev records and prints per-threshold dev metrics
    - Must refuse to load test records; test numbers are printed only by the bench, never used for tuning
    - _Requirements: 16.1_
  - [x] 10.2 Refine `beats.ts` detectors and their thresholds in `thresholds.ts` using dev records
    - _Requirements: 4.1, 4.2, 4.6, 5.10_
  - [x] 10.3 Refine `trust.ts` check thresholds in `thresholds.ts` using dev records, keeping 0 dev true alarms missed
    - _Requirements: 5.2, 5.3, 5.4, 5.6, 5.8, 5.10, 16.1_
  - [x] 10.4 Add a veto-off evaluation option to `decision.ts`, used for cost reporting only
    - `decide(input, { disableSilentWitnessVeto })`; Banshee's real verdicts always use the veto
    - No "lead went silent" mitigation: a lead failing checks 1-3 is no evidence (design, open issue 1)
    - _Requirements: 7.2, 13.4_
  - [x] 10.5 Report the Silent_Witness_Veto dev cost in `scripts/bench.ts` and `benchmark.json`
    - Count dev false alarms RETAIN via `silent-witness-veto` that would be SUPPRESS without it, broken down by the silent witness's role; keep the veto
    - _Requirements: 13.4_
  - [ ]* 10.6 Write unit tests for detector accuracy on clean synthetic signals at 30-200 bpm (within 0.1 s, no extra beats)
    - _Requirements: 4.6_
  - [x]* 10.7 Write unit tests for Naive_Filter contrast (noise or ghost on pulse channel → naive SUPPRESS, Banshee RETAIN)
    - _Requirements: 9.2, 7.3_

- [ ] 11. Full attack families
  - [x] 11.1 Add Ghost_Pulse jitter in [0, 0.20] to `possess.ts`
    - _Requirements: 10.7, 10.8_
  - [x] 11.2 Add Pulse_Shaped_Noise (band-limited 0.5-3 Hz) and `ATTACK_FAMILIES` to `possess.ts`, excluded from `GRID_POSSESSIONS`
    - _Requirements: 10.9, 10.10, 10.11_
  - [x] 11.3 Extend trust check 5 in `trust.ts` with beat-amplitude CoV and morphology-spread floors (`AMP_MIN_COV`, `SHAPE_MIN_VAR` in `thresholds.ts`)
    - Jittered ghost pulses must fail check 5 even when they also occupy the Reference_Segment
    - _Requirements: 5.6, 5.7_
  - [ ]* 11.4 Write property test that ghost pulses fail the regularity check
    - **Property 10: Ghost pulses fail the regularity check**
    - **Validates: Requirements 5.5, 5.6, 7.3**

- [ ] 12. Checkpoint: run `npm test` and `npm run bench`
  - Ensure all tests pass and the bench still exits zero after tuning and the new families, ask the user if questions arise.

- [ ] 13. Property suite P1-P4
  - [ ] 13.1 Implement shared fast-check attack generators in `src/engine/generators.ts`
    - All 5 families, every channel, start ∈ [Onset-30, Onset], strength ∈ [0,1], rate ∈ [30,200], jitter ∈ [0,0.20], seed; used by both the Property_Suite and the Horde_Runner
    - _Requirements: 14.2, 15.7_
  - [ ] 13.2 Implement test fixtures in `tests/fixtures.ts`: real records from `public/data/` plus seeded synthetic records
    - _Requirements: 15.5_
  - [ ] 13.3 Write property test "P1: true alarms are never silenced"
    - **Property 1: True alarms are never silenced (P1)**
    - **Validates: Requirements 7.3, 7.4, 15.1, 15.5, 15.6**
    - On failure, make the engine more conservative; never change the property, generators or ranges
  - [ ] 13.4 Write property test "P2: corruption never creates an alibi"
    - **Property 2: Corruption never creates an alibi (P2)**
    - **Validates: Requirements 7.3, 7.4, 15.2, 15.5, 15.6**
    - For the attacked channel C: C covering-trusted after possession ⇒ C covering-trusted before. On failure, make the engine more conservative; never weaken the test
  - [ ] 13.5 Write property test "P3: no lookahead"
    - **Property 3: No lookahead (P3)**
    - **Validates: Requirements 4.3, 7.7, 15.3**
    - Appended samples include NaN, ±Infinity and extreme values; verdict and explanation must be equal
  - [ ] 13.6 Write property test "P4: explanation completeness"
    - **Property 4: Explanation completeness (P4)**
    - **Validates: Requirements 8.1, 8.2, 15.4**
  - [ ] 13.8 Write property test "P5: the engine never sees the answer"
    - **Property 16: The engine never sees the answer (P5)**
    - **Validates: Requirements 7.10, 15.8**
    - Flip label and change split on random real records; verdict and explanation must be identical
  - [ ]* 13.7 Write property test for determinism of detector, decision and possessions
    - **Property 8: Determinism**
    - **Validates: Requirements 4.7, 7.8, 10.10**

- [ ] 14. Horde runner
  - [ ] 14.1 Implement `src/engine/horde.ts` (`runHorde`)
    - Uses the shared generators; checks P1 on true alarms and P2 on every record for the attacked channel
    - Batched with `onBatch` progress (attacks tried, true alarms silenced, P2 violations, counterexamples with full params); yields between batches; default batch < 100 ms; `shouldCancel` stops after the current batch
    - Clean run reports "no counterexample found in X attacks"; deterministic for same inputs; no DOM
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9_
  - [ ] 14.2 Export `runHorde`, `ATTACK_FAMILIES`, `GRID_POSSESSIONS` and `computeMetrics` from `src/engine/index.ts` for the UI spec
    - _Requirements: 10.11, 14.9_
  - [ ]* 14.3 Write unit tests for the Horde runner: cancellation, result wording, batch timing on the default size
    - _Requirements: 14.5, 14.6, 14.7_
  - [ ]* 14.4 Write property test for Horde determinism
    - **Property 8: Determinism (Horde_Runner)**
    - **Validates: Requirements 14.8**

- [ ] 15. Final checkpoint: run `npm test` and `npm run bench`
  - Ensure all tests pass (P1-P5) and the bench exits zero; any counterexample is reported rather than hidden; ask the user if questions arise.

## Notes

- Tasks marked `*` are optional. P1-P5 (13.3-13.6, 13.8) are not optional because Requirement 15 and safety.md require them.
- Tuning (task 10) uses dev records only. The bench prints test results but they never drive threshold changes.
- When P1, P2 or the bench FN check fails, make the engine more conservative. Never weaken a property, generator, range or exit check.
- Any P1 or P2 counterexample is reported to the human, never hidden. (The old "expected P2 counterexamples" case is gone since the Dec 4 review restated P2.)
- UI screens are out of scope; task 14.2 defines the API they consume.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1"] },
    { "id": 2, "tasks": ["1.3", "2.2", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.3", "3.4", "3.5", "4.1"] },
    { "id": 4, "tasks": ["4.2", "4.7"] },
    { "id": 5, "tasks": ["4.3", "4.5", "4.8"] },
    { "id": 6, "tasks": ["4.4", "4.9"] },
    { "id": 7, "tasks": ["4.6", "4.10", "4.11"] },
    { "id": 8, "tasks": ["5.1"] },
    { "id": 9, "tasks": ["5.2", "5.3"] },
    { "id": 10, "tasks": ["6"] },
    { "id": 11, "tasks": ["7.1", "8.1"] },
    { "id": 12, "tasks": ["7.2", "7.3", "8.2", "8.3"] },
    { "id": 13, "tasks": ["8.4"] },
    { "id": 14, "tasks": ["9"] },
    { "id": 15, "tasks": ["10.1"] },
    { "id": 16, "tasks": ["10.2", "10.7"] },
    { "id": 17, "tasks": ["10.3", "10.6"] },
    { "id": 18, "tasks": ["10.4", "11.1"] },
    { "id": 19, "tasks": ["10.5", "11.2"] },
    { "id": 20, "tasks": ["11.3"] },
    { "id": 21, "tasks": ["11.4"] },
    { "id": 22, "tasks": ["12"] },
    { "id": 23, "tasks": ["13.1", "13.2"] },
    { "id": 24, "tasks": ["13.3", "13.4", "13.5", "13.6", "13.7", "13.8"] },
    { "id": 25, "tasks": ["14.1"] },
    { "id": 26, "tasks": ["14.2", "14.3", "14.4"] },
    { "id": 27, "tasks": ["15"] }
  ]
}
```
