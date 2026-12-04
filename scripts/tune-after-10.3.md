# Banshee dev tuning report (dev records only)

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

Only dev records were loaded. Test numbers are produced by `npm run bench` and are never used for tuning.

## Clean dev data: current thresholds.ts

Dev records: 85 (15 true alarms, 70 false alarms).

| TP | FN | TN | FP | False alarms caught | PhysioNet score |
|---:|---:|---:|---:|---:|---:|
| 15 | 0 | 36 | 34 | 51.4% (36/70) | 0.600 |

**0 of 15 dev true alarms missed.**

### Rule counts

| Rule | True alarms | False alarms |
|---|---:|---:|
| alibi-confirmed | 0 | 36 |
| no-trustworthy-alibi | 3 | 21 |
| silent-witness-veto | 12 | 13 |

### Dev false alarms RETAINed by silent-witness-veto

13 dev false alarms hit the veto; 6 of them had a trusted covering alibi witness (would be SUPPRESS without the veto). Veto cost by silent role (a record counts once per role): ECG 5, ABP 1, PLETH 1.

| Record | Silent witness | Role | Beats | HR (bpm) | Longest gap (s) | Trusted covering alibi |
|---|---|---|---:|---:|---:|---|
| a103l | V | ECG | 8 | 43.0 | 6.14 | yes: PLETH (PLETH) |
| a109l | II | ECG | 10 | 42.2 | 5.18 | yes: ABP (ABP) |
| a109l | aVF | ECG | 11 | 40.5 | 5.18 | yes: ABP (ABP) |
| a134s | V | ECG | 10 | 59.4 | 6.16 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a378s | PLETH | PLETH | 15 | 89.6 | 6.44 | no |
| a465l | II | ECG | 3 | 34.8 | 6.73 | no |
| a514s | PLETH | PLETH | 9 | 133.9 | 12.12 | no |
| a555l | ABP | ABP | 0 | n/a | 16.00 | yes: II (ECG); yes: V (ECG); yes: PLETH (PLETH) |
| a582s | V | ECG | 7 | 50.3 | 8.64 | no |
| a651l | II | ECG | 11 | 41.7 | 4.05 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a667l | PLETH | PLETH | 10 | 40.2 | 4.14 | no |
| a699l | V | ECG | 2 | 144.2 | 12.07 | no |
| a712s | II | ECG | 15 | 82.5 | 5.43 | yes: V (ECG) |
| a712s | PLETH | PLETH | 13 | 46.0 | 7.69 | yes: V (ECG) |
| a807l | ABP | ABP | 16 | 79.2 | 4.11 | no |

| Silent role + channel | Veto-retained dev false alarms |
|---|---:|
| ABP ABP | 2 |
| ECG II | 4 |
| ECG V | 4 |
| ECG aVF | 1 |
| PLETH PLETH | 4 |

### Trust-check failure histogram (all dev channels, clean data)

First failed check per channel. `error` = analysis error (untrusted, no check number).

| Role | Channels | 1 flat | 2 clip/freeze | 3 noise | 4 rate | 5 variation | 6 shape | error | trusted | silent witnesses |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ECG | 170 | 20 | 21 | 5 | 14 | 46 | 43 | 0 | 21 | 29 |
| ABP | 35 | 3 | 1 | 0 | 1 | 9 | 8 | 0 | 13 | 4 |
| PLETH | 73 | 6 | 8 | 0 | 0 | 17 | 11 | 0 | 31 | 5 |

## Sweep RR_MIN_SD_SEC (current 0.008 s (1 sample at 125 Hz))

| Value | TP | FN | TN | FP | False alarms caught | PhysioNet score | Veto-retained FA | Veto cost |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 15 | 0 | 39 | 31 | 55.7% | 0.635 | 13 | 7 |
| 0.006 | 15 | 0 | 38 | 32 | 54.3% | 0.624 | 13 | 7 |
| 0.007 | 15 | 0 | 37 | 33 | 52.9% | 0.612 | 13 | 6 |
| 0.008 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 6 |
| 0.012 | 15 | 0 | 28 | 42 | 40.0% | 0.506 | 13 | 6 |

## Sweep RR_MIN_COV (current 0.01 coefficient of variation)

| Value | TP | FN | TN | FP | False alarms caught | PhysioNet score | Veto-retained FA | Veto cost |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.006 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 7 |
| 0.008 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 6 |
| 0.01 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 6 |
| 0.0125 | 15 | 0 | 33 | 37 | 47.1% | 0.565 | 13 | 6 |

## Sweep RR_MAX_COV (current 0.35 coefficient of variation)

| Value | TP | FN | TN | FP | False alarms caught | PhysioNet score | Veto-retained FA | Veto cost |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.3 | 15 | 0 | 31 | 39 | 44.3% | 0.541 | 13 | 6 |
| 0.35 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 6 |
| 0.45 | 15 | 0 | 37 | 33 | 52.9% | 0.612 | 13 | 6 |

## Sweep SHAPE_CORR (current 0.7 mean correlation)

| Value | TP | FN | TN | FP | False alarms caught | PhysioNet score | Veto-retained FA | Veto cost |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.6 | 15 | 0 | 39 | 31 | 55.7% | 0.635 | 13 | 6 |
| 0.65 | 15 | 0 | 37 | 33 | 52.9% | 0.612 | 13 | 6 |
| 0.7 | 15 | 0 | 36 | 34 | 51.4% | 0.600 | 13 | 6 |
| 0.75 | 15 | 0 | 34 | 36 | 48.6% | 0.576 | 13 | 6 |

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

## Task 10.3 findings (dev records only)

Diagnostics: `npx tsx scripts/diag-trust.ts` (per-channel check 5/6 detail on clean dev data) and `npx tsx scripts/diag-ghost.ts` (RR variation of jitter-0 Ghost_Pulse possessions on every dev channel). Both assert dev-only.

### Check 5 (beat-to-beat variation)
- Clean dev channels failing check 5 as machine-perfect have RR CoV 0.0026-0.0096 and RR SD 0.45-1.66 samples. Examples: a225l ABP (CoV 0.0064, SD 0.60 samples), a225l PLETH (0.0070, 0.65), a819l PLETH, a422s, a363l ABP. Many reference segments also fail check 5 this way (a810s, a847l, a785l, a653l), so their check 6 fails with "reference segment failed check 5". The rhythms look paced or very regular.
- A jitter-0 ghost, once detected at 125 Hz, has RR SD of at most 0.587 samples (33,030 cleanly detected dev ghosts at 30-200 bpm; p99.9 0.543). Its RR CoV reaches 0.0121 at 175 bpm, which is above RR_MIN_COV 0.01. So the CoV floor alone let a jitter-0 ghost pass check 5 at high rates.
- Real regular rhythms and jitter-0 ghosts overlap on timing: real SD goes as low as 0.45 samples, below the ghost maximum. No timing floor can separate them. Lowering RR_MIN_COV to 0.006 suppresses dev true alarm a653l, whose ECG is machine-regular: FN. **RR_MIN_COV stays at 0.01.**
- Added RR_MIN_SD_SEC = 0.008 s (1 sample), which is 1.7x the worst ghost. It is the absolute form of the same machine-perfect test. Dev cost: a171l, a363l and a599l (all false alarms) lose their alibi. 0.006 s would keep 2 of them, but the margin would drop to 1.28x, so it was not taken.
- Against jitter-0 ghosts on dev true alarms (rates 30-200 in 5 bpm steps, starts 0/8/14/18/22/26 s, 3 seeds, 29,610 attacks), true alarms suppressed went from 286 to 31. **The remaining 31 are a P1 gap outside the grid parameters.** Each is a machine-perfect rhythm plus one or two odd intervals: the seam where the ghost takes over from real beats, or a missed beat at 200 bpm. Trimming outlier intervals before the SD test would cut 6-11 more dev false alarms from being caught. These ghosts have identical beat amplitudes, so task 11.3's AMP_MIN_COV / SHAPE_MIN_VAR floors are the right fix. The grid ghostPulse (80 bpm) and the bench FN sweep show 0 suppressed.
- RR_MAX_COV 0.45 would catch 1 more dev false alarm. It would also trust more irregular (noise-driven) detections, so it stays at 0.35.

### Check 6 (shape against the reference)
- Failures come in two kinds. Either the reference segment fails check 5 (same regular-rhythm cause as above), or the ECG shape correlation is low (-0.23 to 0.66: lead morphology changes). Lowering SHAPE_CORR to 0.6 would catch 3 more dev false alarms, but check 6 is the defence against partial-record ghosts, and task 11.3 relies on it. **SHAPE_CORR stays at 0.7.**

### Net effect (clean dev)
- Before 10.3: 39/70 false alarms caught (55.7%), score 0.635, FN 0, 13 veto-retained, veto cost 7 (ECG 6 / ABP 1 / PLETH 1).
- After 10.3: 36/70 (51.4%), score 0.600, FN 0, 13 veto-retained, veto cost 6 (ECG 5 / ABP 1 / PLETH 1).
