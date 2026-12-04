# Design Document

## Overview

`alibi-engine` is the non-UI core of Banshee: data prep, a pure-TS signal/decision engine, the naive baseline, possessions, metrics, the benchmark and data-check CLIs, the Horde runner, and the P1-P4 property suite. The engine returns `RETAIN` unless it finds positive, trustworthy evidence of a pulse. Safety overrides everything: when in doubt, scream.

All thresholds below are **initial values to be tuned on dev records only**. They live in one `thresholds.ts` module, each annotated `tunedOn: "dev"`.

## Architecture

```mermaid
flowchart LR
  JSON[Processed_Record JSON] --> Codec[Record_Codec]
  Codec --> BD[Beat_Detector]
  BD --> TC[Trust_Checker]
  TC --> DE[Decision_Engine]
  DE --> V[Verdict + Explanation]
  Codec --> NF[Naive_Filter]
  Poss[Possessions] --> Codec
  DE --> Horde[Horde_Runner]
  DE --> Bench[Benchmark_CLI]
  DE --> DCheck[Data_Check_CLI]
  DE --> Met[Metrics_Calculator]
```

Rules for `src/engine/`: pure TypeScript; no `react` import; no `window`/`document`; no `Math.random` (only `Seeded_RNG`); runs identically in Node and browser. A unit test enforces this by scanning the directory (Req 1.6).

### Module layout (`src/engine/`)

```
src/engine/
  types.ts          # shared types: ProcessedRecord, Channel, Verdict, Explanation, ...
  rng.ts            # Seeded_RNG (mulberry32/xoshiro), pure
  thresholds.ts     # all numeric thresholds, each tagged tunedOn:"dev"
  codec.ts          # Record_Codec: decode/encode
  beats.ts          # Beat_Detector: detectEcg, detectPulse, detectBeats(channel)
  trust.ts          # Trust_Checker: six checks, first-failure
  report.ts         # Channel_Report builder, Longest_Gap, heart rate
  decision.ts       # Decision_Engine: Banshee verdict + rules
  naive.ts          # Naive_Filter baseline
  possess.ts        # 5 Attack_Family functions + generators
  metrics.ts        # Metrics_Calculator
  horde.ts          # Horde_Runner (batched, progress callback)
  index.ts          # public engine API
scripts/
  bench.ts          # Benchmark_CLI (npm run bench)
  datacheck.ts      # Data_Check_CLI (npm run datacheck)
  prepare_data.py   # Data_Prep_Script
```

## Components and Interfaces

### Record_Codec (`codec.ts`) — Req 3

```ts
decode(json: ProcessedRecordJSON): ProcessedRecord      // physical = stored*scale+offset, null -> NaN
encode(samples: Float64Array, scale: number, offset: number): EncodedChannel  // round to int
```
- Decode error (missing field or channel length != 3750) throws `CodecError` naming record + field (3.2).
- Chosen scale guarantees decoded value within `scale/2` of physical (3.5, 2.7).

### Beat_Detector (`beats.ts`) — Req 4

```ts
detectBeats(channel: Channel): number[]   // beat times in seconds, relative to record start (0..30)
```
- ECG role: QRS detection (bandpass 5-15 Hz, derivative, square, moving-window integrate, adaptive threshold — Pan-Tompkins style).
- ABP/PLETH role: pulse-peak detection (lowpass ~10 Hz, slope + adaptive amplitude threshold, local maxima).
- Refractory period **0.3 s** (200 bpm cap) — no two beats closer (4.4).
- Reads only samples at or before Onset, i.e. the 3750 samples (4.3). Flat/all-NaN/empty → `[]` (4.5). Deterministic (4.7).

### Trust_Checker (`trust.ts`) — Req 5

```ts
checkTrust(channel: Channel, beats: number[]): TrustResult
// { trusted: boolean, silent: boolean, failedCheck: 1|2|3|4|5|6|null, name: string|null }
```
- `trusted` (alibi witness): passes all six checks.
- `silent` (Silent_Witness): passes checks 1-3 **and** `longestGap >= 4.0 s`. Checks 4-6 are not applied to silence, because they need beats. A channel failing any of 1-3 is neither: no evidence.
Checks run in order 1→6; report first failure. Checks 1-5 judge the **Evidence_Window** `[Onset-16.0s, Onset)`. Check 6 compares Evidence_Window pulse shape against the **Reference_Segment** `[Onset-30.0s, Onset-20.0s)`.

| # | Check | Fails when | Initial threshold |
|---|-------|-----------|-------------------|
| 1 | Flat / disconnected | any NaN sample in window; or peak-to-peak < `FLAT_PTP` | `FLAT_PTP` = 0.01 × refPtp (or abs floor per role) |
| 2 | Clipped / frozen | ≥ `CLIP_FRAC` of samples at a constant extreme; or any identical run ≥ `FREEZE_RUN` | `CLIP_FRAC` = 0.05, `FREEZE_RUN` = 0.5 s (62 samples) |
| 3 | Noise-dominated | high-freq energy ratio (>15 Hz for pulse, out-of-QRS-band for ECG) > `NOISE_RATIO` | `NOISE_RATIO` = 0.5 |
| 4 | Implausible rate | < 2 beats, or HR < 30 or > 200 bpm | 30-200 bpm |
| 5 | Implausible variation | RR CoV < `RR_MIN_COV` (machine-perfect) **or** RR CoV > `RR_MAX_COV`; **or** beat-amplitude CoV < `AMP_MIN_COV` **or** morphology correlation spread < `SHAPE_MIN_VAR` | `RR_MIN_COV`=0.01, `RR_MAX_COV`=0.35, `AMP_MIN_COV`=0.01, `SHAPE_MIN_VAR`=0.005 |
| 6 | Shape inconsistent | Reference_Segment fails checks 1-5 or has < 5 beats; or mean template-correlation of Evidence beats < `SHAPE_CORR` | `SHAPE_CORR` = 0.7 |

Check 5 scope (Assumption 7, open issue 2): regularity is tested on **both** timing (RR CoV) **and** amplitude/morphology (beat-amplitude CoV and beat-to-beat shape variance). A perfectly periodic synthetic pulse fails on `RR_MIN_COV`; a jittered ghost pulse (timing jitter up to 20%) that passes timing still fails on `AMP_MIN_COV`/`SHAPE_MIN_VAR`, because its beats are morphologically identical. This holds even when the attack also occupies the Reference_Segment (full-record possession): check 6 then compares the attack with itself and passes, so the defence rests on check 5's amplitude/shape floors. If a jittered ghost pulse ever passes, the engine is made more conservative (raise `AMP_MIN_COV`/`SHAPE_MIN_VAR`), never the test.

A channel is a `Trusted_Witness` only if it passes all six (5.9). Every threshold is read from `thresholds.ts` (5.10).

### Channel_Report / Longest_Gap (`report.ts`) — Req 6

```ts
buildReport(channel, beats, trust): ChannelReport
// { name, role, trusted, failedCheck, failedCheckName, beatsFound, heartRateBpm|null, longestGapSec }
```
- `Longest_Gap` = max of (window start → first beat), consecutive beat intervals, (last beat → Onset). No beats → 16.0 s (6.2, 6.3).
- Heart rate null when < 2 beats.

### Decision_Engine (`decision.ts`) — Req 7, 8

```ts
decide(input: EngineInput): { verdict: Verdict, explanation: Explanation }
// EngineInput = { recordId: string; channels: Channel[] }  — no label, no split (7.10, P5)
```
Rules, evaluated in priority order (first match wins):

1. **No evidence**: the record has no channels, or decoding failed → `RETAIN`, rule `no-evidence` (7.5).
2. **Silent-witness veto**: any channel of any role is a Silent_Witness (passes checks 1-3, `longestGap >= 4.0 s`) → `RETAIN`, rule `silent-witness-veto`, naming every silent witness (7.2). It overrides all alibi witnesses.
3. **Alibi confirmed**: the veto is not triggered, and at least 1 Trusted_Witness has Full_Coverage (`longestGap < 4.0 s`) → `SUPPRESS`, rule `alibi-confirmed`, naming every covering witness (7.3).
4. **No alibi**: otherwise → `RETAIN`, rule `no-trustworthy-alibi` (7.4).

Per-channel computation that throws or yields non-finite → that channel untrusted, reason recorded (7.6). Reads only ≤ Onset samples (7.7). Deterministic (7.8). Display labels are fixed and exported as `export const DISPLAY_LABELS: Record<Verdict, string>`; never the words "false alarm" (7.9). Every verdict carries exactly one Channel_Report per input channel in order, plus a non-empty Decision_Rule (8.1, 8.2).

### Naive_Filter (`naive.ts`) — Req 9

```ts
naiveFilter(record: ProcessedRecord): { verdict, channelReports, rule }
```
Runs the same Beat_Detector on ABP/PLETH only, **no trust checks**. SUPPRESS if any pulse channel has Full_Coverage, else RETAIN (9.2). Never called by `decide` (9.4). Exists only for contrast.

### Possessions (`possess.ts`) — Req 10

```ts
type Possession = (rec: ProcessedRecord, channel: string, startSec: number,
                   strength: number, seed: number, params?: GhostParams) => ProcessedRecord
// GhostParams = { rateBpm: number /*30..200*/, jitter: number /*0..0.20*/ }
```
- Pure; input unchanged (10.2). Samples before `startSec` and all non-target channels unchanged; sample counts preserved (10.3).
- `disconnect`: target samples [start, Onset) → 0 (10.4).
- `freeze`: hold last value before start (or first sample if start = Onset-30) (10.5).
- `noise`: add random noise + motion spikes, amplitude ∝ strength × reference-segment amplitude (10.6).
- `ghostPulse`: synthetic pulse, rate 30-200 bpm, jitter 0-0.20 RR variation; jitter 0 → intervals identical within one sample (10.7, 10.8).
- `pulseShapedNoise`: noise band-limited 0.5-3 Hz, amplitude ∝ strength × reference amplitude (10.9). **Horde/tests only.**
- All randomness from `Seeded_RNG` → identical args, identical output (10.10).
- `GRID_POSSESSIONS = [disconnect, noise, freeze, ghostPulse]`; `ATTACK_FAMILIES = GRID_POSSESSIONS + [pulseShapedNoise]` (10.11).

### Metrics_Calculator (`metrics.ts`) — Req 11

```ts
computeMetrics(labels: boolean[], verdicts: Verdict[]): Metrics
// { tp, fn, tn, fp, falseAlarmsCaught|null, trueAlarmsMissed, physionetScore|null }
```
- TP=true+RETAIN, FN=true+SUPPRESS, TN=false+SUPPRESS, FP=false+RETAIN (11.1).
- falseAlarmsCaught = TN/(TN+FP); score = (TP+TN)/(TP+TN+FP+5·FN); null on zero denominator (11.2, 11.3).

### Horde_Runner (`horde.ts`) — Req 14

```ts
runHorde(opts: {
  records: { record: ProcessedRecord, label: boolean }[],
  budget: number, batchSize: number, seed: number,
  onBatch: (p: HordeProgress) => void,
  shouldCancel?: () => boolean,
}): Promise<HordeResult>
// HordeProgress = { attacksTried, trueAlarmsSilenced, p2Violations, counterexamples,
//                   perFamily: Record<AttackFamilyName, number> }   // attacks tried per family (UI shows it)
// AttackFamilyName = "disconnect" | "noise" | "freeze" | "ghostPulse" | "pulseShapedNoise"
```
- Generates attacks via shared fast-check generators over all 5 families, every channel, startSec ∈ [Onset-30, Onset], strength ∈ [0,1], rate ∈ [30,200], jitter ∈ [0,0.20], seeds (14.2).
- Checks P1 on true alarms, and P2 on every record for the attacked channel (14.3).
- Yields between batches with a **macrotask** (`await new Promise(r => setTimeout(r, 0))`), so a Web Worker can receive a stop message; default batch < 100 ms (14.5). Cancels after current batch (14.6). "no counterexample found in X attacks" when clean (14.7). Deterministic for same inputs (14.8). No DOM (14.9).

### Benchmark_CLI (`scripts/bench.ts`) — Req 13

- Evaluates Banshee + Naive_Filter on all 122 records × 5 conditions (clean + 4 Grid_Possessions, Assumption 10 params) (13.1).
- Runs FN sweep: every grid possession × every channel × every true alarm at starts {Onset-30, Onset-16, Onset-8} (13.3, Assumption 11).
- Reports Silent_Witness_Veto dev cost: dev false alarms RETAIN via `silent-witness-veto` that would be SUPPRESS without it (13.4).
- Prints dev/test separately, "0 of N true alarms missed" phrasing, research-prototype disclaimer; forbids "safe"/"proven"/"false alarm" in labels (13.5, 13.8).
- **Exits non-zero if any true alarm is SUPPRESS under any condition or in the FN sweep**, printing record+condition+possession params (13.6).
- Writes `public/results/benchmark.json`; two runs identical except `generatedAt` (13.2, 13.7). It includes `vetoCost: { dev: number, byRole: { ECG: number, ABP: number, PLETH: number } }` for the UI grid.

### Public API (`src/engine/index.ts`), consumed by the `haunted-ward` UI spec
Values: `decode`, `decide`, `naiveFilter`, `detectBeats`, `DISPLAY_LABELS`, `disconnect`, `noise`, `freeze`, `ghostPulse`, `pulseShapedNoise`, `GRID_POSSESSIONS`, `ATTACK_FAMILIES`, `computeMetrics`, `runHorde`, plus the constants (Onset, fs, windows).
Types: `ProcessedRecord`, `Channel`, `EngineInput`, `Verdict`, `ChannelReport`, `DecisionRule`, `Explanation`, `HordeProgress`, `HordeResult`, `GhostParams`, `AttackFamilyName`.
Keep these names stable: the UI imports exactly these.

### Data_Check_CLI (`scripts/datacheck.ts`) — Req 12

- Loads all 22 true alarms; prints per record+channel role, trust verdict, failed check, beats, HR, Longest_Gap (12.1); prints Banshee verdict+rule on clean data (12.2). Any true-alarm SUPPRESS → list under "TRUE ALARMS SUPPRESSED" and exit non-zero (12.3).

## Data Models

### Processed_Record JSON (`public/data/<id>.json`)

```jsonc
{
  "recordId": "a103l",
  "label": false,            // true alarm or false alarm
  "split": "dev",            // "dev" | "test"
  "fs": 125,
  "onsetSec": 30.0,          // Onset = end of record; samples cover [0,30)
  "channels": [
    {
      "name": "II", "role": "ECG",
      "scale": 0.0048828, "offset": -2.5,
      "samples": [12, 13, null, 11, /* ... 3750 ints or null ... */]
    }
    // ABP (role "ABP"), PLETH (role "PLETH"), more ECG leads ...
  ]
}
```
- physical = stored×scale+offset; `null` = missing/non-finite → NaN on decode.
- Exactly 3750 samples/channel (125 Hz × 30 s). RESP dropped.

### manifest.json

```jsonc
{
  "generatedWith": "wfdb|scipy",
  "records": [
    { "recordId": "a103l", "label": false, "split": "dev",
      "channels": [ { "name": "II", "role": "ECG" }, { "name": "ABP", "role": "ABP" } ] }
  ],
  "counts": { "trueDev": 15, "falseDev": 70, "trueTest": 7, "falseTest": 30 }
}
```

### Engine types (`types.ts`)

```ts
type Role = "ECG" | "ABP" | "PLETH";
type Verdict = "RETAIN" | "SUPPRESS";
interface Channel { name: string; role: Role; samples: Float64Array; } // NaN = missing
interface ProcessedRecord { recordId: string; label: boolean; split: "dev"|"test"; fs: 125; channels: Channel[]; }
interface EngineInput { recordId: string; channels: Channel[]; }  // what decide() sees: never label/split
interface ChannelReport { name: string; role: Role; trusted: boolean; silentWitness: boolean;
  failedCheck: number|null; failedCheckName: string|null; failureDetail?: string;
  beatsFound: number; heartRateBpm: number|null; longestGapSec: number; }
interface DecisionRule { id: string; text: string; }
interface Explanation { channelReports: ChannelReport[]; rule: DecisionRule; }
```

### Constants

Onset = 30.0 s; fs = 125 Hz; samples/channel = 3750; Evidence_Window = [14.0, 30.0); Reference_Segment = [0.0, 10.0); Full_Coverage gap limit = 4.0 s; refractory = 0.3 s.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do, bridging the human-readable spec and machine-verifiable guarantees.*

### Property 1: True alarms are never silenced (P1)

*For all* true-alarm records, *for all* attacks over the 5 Attack_Families, every channel, start time ∈ [Onset-30, Onset], strength ∈ [0,1], Ghost_Pulse rate ∈ [30,200] bpm and jitter ∈ [0,0.20], and every seed, Banshee's verdict is `RETAIN`.

**Validates: Requirements 7.3, 7.4, 15.1, 15.6**

### Property 2: Corruption never creates an alibi (P2)

*For all* records, *for all* attacks over the 5 Attack_Families on any channel C, with any start time, strength and seed: if C is a Trusted_Witness with Full_Coverage in the possessed record, then C was one in the clean record too.

**Validates: Requirements 7.3, 7.4, 15.2, 15.6**

### Property 3: No lookahead (P3)

*For all* records and *for all* arbitrary samples (including NaN, ±∞, extreme values) appended after Onset, the verdict and explanation equal those computed without the appended samples.

**Validates: Requirements 4.3, 7.7, 15.3**

### Property 4: Explanation completeness (P4)

*For all* clean and possessed records, the explanation contains exactly one Channel_Report per input channel in input order, and a Decision_Rule with non-empty id and text.

**Validates: Requirements 8.1, 8.2, 15.4**

### Property 5: Codec structural round-trip

*For all* valid Processed_Record JSON values, `decode` then `encode` then `decode` yields sample arrays equal to the first decode (NaN-equal).

**Validates: Requirements 3.4**

### Property 6: Codec numeric precision

*For all* finite physical sample arrays with a given scale and offset, `decode(encode(x))` is within `scale/2` of `x`.

**Validates: Requirements 3.5, 2.7**

### Property 7: Detector refractory period

*For all* channels, no two detected beats are closer than 0.3 s apart.

**Validates: Requirements 4.4**

### Property 8: Determinism

*For all* inputs and seeds, running the Beat_Detector, Decision_Engine, Possession functions and Horde_Runner twice produces identical output.

**Validates: Requirements 4.7, 7.8, 10.10, 14.8**

### Property 9: A channel is trusted iff all six checks pass

*For all* channels, the Trust_Checker marks the channel trusted exactly when `failedCheck` is null.

**Validates: Requirements 5.9**

### Property 10: Ghost pulses fail the regularity check

*For all* Ghost_Pulse possessions at any rate ∈ [30,200] bpm and jitter ∈ [0,0.20] applied to any channel, the possessed channel is untrusted (fails Trust_Check 5 on amplitude/morphology regularity even when timing is jittered).

**Validates: Requirements 5.5, 5.6, 7.3**

### Property 11: Longest_Gap definition

*For all* beat sets within the Evidence_Window, `Longest_Gap` is the maximum of (window-start→first beat), consecutive beat intervals, and (last beat→Onset); with no beats it equals 16.0 s.

**Validates: Requirements 6.2, 6.3**

### Property 12: Silent-witness veto forces RETAIN

*For all* records in which any channel of any role is a Silent_Witness (passes checks 1-3, `Longest_Gap ≥ 4.0 s`), the verdict is `RETAIN` with rule `silent-witness-veto`, regardless of other channels.

**Validates: Requirements 7.2, 5.11**

### Property 13: Possession purity and locality

*For all* possessions, the input record is unchanged, all non-target channels and all samples before the start time are unchanged, and every channel keeps its sample count.

**Validates: Requirements 10.2, 10.3**

### Property 14: Ghost_Pulse jitter 0 is periodic

*For all* Ghost_Pulse possessions with jitter 0 at any rate ∈ [30,200] bpm, consecutive beat intervals are identical within one sample.

**Validates: Requirements 10.8**

### Property 15: Metrics counting invariant

*For all* label/verdict lists, `TP + FN` equals the number of true alarms and `TN + FP` equals the number of false alarms.

**Validates: Requirements 11.4**

### Property 16: The engine never sees the answer (P5)

*For all* records, changing the label or split leaves the verdict and explanation unchanged. `decide` takes an `EngineInput` with no label or split, and the test also flips them on the full record to prove it.

**Validates: Requirements 7.10, 15.8**

## Error Handling

- **Decode errors** (3.2): `CodecError` names record + field; the Decision_Engine catches it and returns `RETAIN` with rule `no-evidence` (7.5).
- **Per-channel failures** (7.6): any throw or non-finite result during a channel's analysis marks that channel untrusted with the reason in its Channel_Report; the verdict still computes from the remaining channels. Default on missing/unreliable evidence is RETAIN (prime directive).
- **No channels** (7.5): `RETAIN`, rule `no-evidence`.
- **Data prep download failure** (2.3): retry ×3, then exit non-zero naming the file.
- **Bench FN** (13.6) / **data-check SUPPRESS** (12.3): print offenders, exit non-zero. Never swallow a suppressed true alarm.
- Conflicting/insufficient evidence always resolves to RETAIN; errors never flip a verdict toward SUPPRESS.

## Testing Strategy

PBT applies: the engine is pure functions over structured signal data with strong universal properties. Library: **fast-check** (runtime dependency, Req 1.4), run under **Vitest**.

**Property tests** — one fast-check test per property above, ≥ 100 iterations each, run against both the real Processed_Records in `public/data/` and seeded synthetic records (15.5). Each test is tagged `Feature: alibi-engine, Property {n}: {text}`. P1-P4 share attack generators with the Horde_Runner (15.7). When a property fails, make the engine more conservative; never change the property, its generators or ranges (15.6).

**Unit / example tests**:
- Detector accuracy on clean synthetic signals 30-200 bpm within 0.1 s (4.6).
- Codec malformed-input errors (3.2) and edge cases (all-null, clipped, frozen channels).
- Decision rule naming on hand-built records (false-asystole-with-pulse → SUPPRESS; all-silent → RETAIN; ghost-pulse → RETAIN).
- Naive_Filter contrast cases (noise/ghost on pulse channel → naive SUPPRESS, Banshee RETAIN).
- Engine purity guard test scanning `src/engine/` for `Math.random`, `react`, `window`, `document` (1.6).

**Integration / smoke tests**:
- Bench CLI exit-code behavior on a seeded fixture with an injected FN (13.6); reproducibility of `benchmark.json` except `generatedAt` (13.7).
- Data-check CLI exit code when a true alarm is suppressed (12.3).
- Data prep byte-identical re-run (2.11) — checked as a script smoke test, not PBT (Python side-effect layer).

## Resolution of Open Issues

**Open issue 1: P2 vs the veto. RESOLVED in orchestrator review (Dec 4); supersedes Kiro's first resolution.** Kiro's original mitigation (treat an ECG lead that goes bad in the evidence window as "went silent", which triggers the veto) was rejected. It would turn the classic false asystole, ECG lead-off with ABP still pulsing, into RETAIN. That is the core use case and demo scene 1. The underlying conflict was real, and is fixed at its root instead:
- **P2 is restated** to what it protects against: corruption never *creates* an alibi (Property 2). Removing evidence can change a verdict. That is what real lead-off does, and P1 still guards every true alarm under every attack.
- **The ECG veto becomes the Silent-witness veto** (rule 2), for any role, judged on checks 1-3 only. The old veto needed a *fully* trusted ECG lead. Full trust requires at least 2 beats at 30-200 bpm (check 4), so a truly silent ECG could never trigger it. A lead-off or noisy lead fails checks 1-3, so it is no evidence, and the ABP alibi stands.
The bench reports the veto's dev cost (13.4) so the price is visible.

**Open issue 2 — full-record attacks over the reference.** Check 5 tests regularity on timing **and** amplitude/morphology (`RR_MIN_COV`, `AMP_MIN_COV`, `SHAPE_MIN_VAR`). A synthetic pulse — periodic or jittered up to 20% — has machine-identical beat amplitude and shape, so it fails check 5 even when it also occupies the Reference_Segment and thus passes check 6 by self-comparison. Jittered ghost pulse is explicitly a design concern: timing jitter alone must not buy trust (Assumption 7). If any ghost variant passes, raise the amplitude/shape floors; never weaken the test.

**Open issue 3: disagreeing pulse witnesses. RESOLVED (Dec 4).** The silent-witness veto covers it. A clean, connected PLETH showing a gap of 4.0 s or more vetoes a covering ABP, per the prime directive: conflicting evidence means RETAIN.
