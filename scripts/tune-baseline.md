# Banshee dev tuning report (dev records only)

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

Only dev records were loaded. Test numbers are produced by `npm run bench` and are never used for tuning.

## Clean dev data: current thresholds.ts

Dev records: 85 (15 true alarms, 70 false alarms).

| TP | FN | TN | FP | False alarms caught | PhysioNet score |
|---:|---:|---:|---:|---:|---:|
| 15 | 0 | 29 | 41 | 41.4% (29/70) | 0.518 |

**0 of 15 dev true alarms missed.**

### Rule counts

| Rule | True alarms | False alarms |
|---|---:|---:|
| alibi-confirmed | 0 | 29 |
| no-trustworthy-alibi | 3 | 14 |
| silent-witness-veto | 12 | 27 |

### Dev false alarms RETAINed by silent-witness-veto

27 dev false alarms hit the veto; 16 of them had a trusted covering alibi witness (would be SUPPRESS without the veto). Veto cost by silent role (a record counts once per role): ECG 15, ABP 1, PLETH 0.

| Record | Silent witness | Role | Beats | HR (bpm) | Longest gap (s) | Trusted covering alibi |
|---|---|---|---:|---:|---:|---|
| a103l | V | ECG | 8 | 43.0 | 6.14 | yes: PLETH (PLETH) |
| a109l | II | ECG | 9 | 63.0 | 7.66 | yes: ABP (ABP) |
| a109l | aVF | ECG | 9 | 62.9 | 7.66 | yes: ABP (ABP) |
| a134s | V | ECG | 1 | n/a | 15.25 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a171l | V | ECG | 0 | n/a | 16.00 | yes: ABP (ABP) |
| a225l | III | ECG | 0 | n/a | 16.00 | no |
| a267l | V | ECG | 6 | 48.9 | 7.57 | no |
| a288s | V | ECG | 7 | 27.3 | 4.14 | yes: ABP (ABP) |
| a297l | II | ECG | 15 | 85.7 | 6.08 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a363l | II | ECG | 20 | 113.9 | 5.94 | yes: PLETH (PLETH) |
| a378s | PLETH | PLETH | 15 | 89.6 | 6.44 | no |
| a422s | II | ECG | 8 | 33.9 | 4.16 | no |
| a429l | MCL | ECG | 13 | 73.0 | 5.46 | yes: ABP (ABP) |
| a439l | II | ECG | 13 | 69.2 | 5.06 | yes: PLETH (PLETH) |
| a465l | II | ECG | 3 | 34.8 | 6.73 | yes: ABP (ABP) |
| a514s | PLETH | PLETH | 9 | 133.9 | 12.12 | no |
| a555l | ABP | ABP | 0 | n/a | 16.00 | yes: II (ECG); yes: V (ECG); yes: PLETH (PLETH) |
| a582s | V | ECG | 7 | 50.3 | 8.64 | no |
| a651l | II | ECG | 11 | 41.7 | 4.05 | yes: PLETH (PLETH); yes: ABP (ABP) |
| a667l | III | ECG | 17 | 62.5 | 5.14 | no |
| a667l | PLETH | PLETH | 10 | 40.2 | 4.14 | no |
| a668s | V | ECG | 0 | n/a | 16.00 | yes: PLETH (PLETH) |
| a699l | V | ECG | 2 | 144.2 | 12.07 | no |
| a712s | II | ECG | 14 | 76.6 | 5.43 | no |
| a712s | V | ECG | 13 | 59.7 | 4.60 | no |
| a712s | PLETH | PLETH | 13 | 46.0 | 7.69 | no |
| a723l | II | ECG | 7 | 29.9 | 5.50 | no |
| a723l | V | ECG | 7 | 29.8 | 5.56 | no |
| a735l | V | ECG | 7 | 56.7 | 9.26 | yes: PLETH (PLETH) |
| a740s | V | ECG | 7 | 41.3 | 6.46 | yes: PLETH (PLETH) |
| a780s | II | ECG | 2 | 15.2 | 9.94 | yes: ABP (ABP) |
| a807l | ABP | ABP | 16 | 79.2 | 4.11 | no |

| Silent role + channel | Veto-retained dev false alarms |
|---|---:|
| ABP ABP | 2 |
| ECG II | 10 |
| ECG III | 2 |
| ECG MCL | 1 |
| ECG V | 12 |
| ECG aVF | 1 |
| PLETH PLETH | 4 |

### Trust-check failure histogram (all dev channels, clean data)

First failed check per channel. `error` = analysis error (untrusted, no check number).

| Role | Channels | 1 flat | 2 clip/freeze | 3 noise | 4 rate | 5 variation | 6 shape | error | trusted | silent witnesses |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ECG | 170 | 20 | 21 | 5 | 25 | 42 | 34 | 0 | 23 | 47 |
| ABP | 35 | 3 | 1 | 0 | 1 | 8 | 7 | 0 | 15 | 4 |
| PLETH | 73 | 6 | 8 | 0 | 0 | 16 | 10 | 0 | 33 | 5 |

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._
