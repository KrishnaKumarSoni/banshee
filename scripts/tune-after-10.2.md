# Banshee dev tuning report (dev records only)

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

Only dev records were loaded. Test numbers are produced by `npm run bench` and are never used for tuning.

## Clean dev data: current thresholds.ts

Dev records: 85 (15 true alarms, 70 false alarms).

| TP | FN | TN | FP | False alarms caught | PhysioNet score |
|---:|---:|---:|---:|---:|---:|
| 15 | 0 | 39 | 31 | 55.7% (39/70) | 0.635 |

**0 of 15 dev true alarms missed.**

### Rule counts

| Rule | True alarms | False alarms |
|---|---:|---:|
| alibi-confirmed | 0 | 39 |
| no-trustworthy-alibi | 3 | 18 |
| silent-witness-veto | 12 | 13 |

### Dev false alarms RETAINed by silent-witness-veto

13 dev false alarms hit the veto; 7 of them had a trusted covering alibi witness (would be SUPPRESS without the veto). Veto cost by silent role (a record counts once per role): ECG 6, ABP 1, PLETH 1.

| Record | Silent witness | Role | Beats | HR (bpm) | Longest gap (s) | Trusted covering alibi |
|---|---|---|---:|---:|---:|---|
| a103l | V | ECG | 8 | 43.0 | 6.14 | yes: PLETH (PLETH) |
| a109l | II | ECG | 10 | 42.2 | 5.18 | yes: ABP (ABP) |
| a109l | aVF | ECG | 11 | 40.5 | 5.18 | yes: ABP (ABP) |
| a134s | V | ECG | 10 | 59.4 | 6.16 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a378s | PLETH | PLETH | 15 | 89.6 | 6.44 | no |
| a465l | II | ECG | 3 | 34.8 | 6.73 | yes: ABP (ABP) |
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
| ECG | 170 | 20 | 21 | 5 | 14 | 43 | 44 | 0 | 23 | 29 |
| ABP | 35 | 3 | 1 | 0 | 1 | 8 | 7 | 0 | 15 | 4 |
| PLETH | 73 | 6 | 8 | 0 | 0 | 16 | 10 | 0 | 33 | 5 |

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._
