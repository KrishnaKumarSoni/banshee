<!--
Data check baseline (task 5.2, alibi-engine spec)
Date: 2026-12-04T06:14Z (UTC)
Git commit: 518856c
Command: npm run -s datacheck
Exit code: 0
Engine state: untuned (initial thresholds from the design table). No engine change was needed: 0 of 22 true alarms SUPPRESSed on clean data.
Everything below this header is the verbatim stdout of the command.
-->

# Banshee data check: true alarms on clean data

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

True alarms checked: 22 (dev 15, test 7). Untuned engine thresholds; no tuning was done for this check.

## Per-record witness reports

### a142s (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | trusted | none | 22 | 115.7 | 4.90 | yes |
| V | ECG | trusted | none | 22 | 115.7 | 4.89 | yes |
| PLETH | PLETH | untrusted | 2: clipped or frozen (5.22 s run of identical samples) | 19 | 101.7 | 5.24 | no |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.424 is implausibly large) | 26 | 96.3 | 1.66 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 4.9 s; V (ECG) shows no beat for 4.9 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a161l (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.00765 is machine-perfect regularity) | 10 | 57.7 | 5.90 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.00674 is machine-perfect regularity) | 10 | 57.7 | 5.95 | yes |
| PLETH | PLETH | trusted | none | 10 | 51.9 | 5.34 | yes |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.9 s; V (ECG) shows no beat for 6.0 s; PLETH (PLETH) shows no beat for 5.3 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a167l (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 26.1 bpm outside 30-200) | 4 | 26.1 | 7.02 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.404 is implausibly large) | 6 | 33.3 | 6.94 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0.0003 below floor 0.01) | 0 | n/a | 16.00 | no |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.939 is implausibly large) | 21 | 84.7 | 3.37 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 7.0 s; V (ECG) shows no beat for 6.9 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a172s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 25.5 bpm outside 30-200) | 3 | 25.5 | 11.02 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.55 is implausibly large) | 4 | 38.2 | 10.94 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0.0003 below floor 0.01) | 0 | n/a | 16.00 | no |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.859 is implausibly large) | 19 | 68.3 | 3.37 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 11.0 s; V (ECG) shows no beat for 10.9 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a185l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 26.5 bpm outside 30-200) | 8 | 26.5 | 5.24 | yes |
| V | ECG | untrusted | 6: pulse shape inconsistent with reference (reference segment failed check 5 (implausible beat-to-beat variation)) | 7 | 34.0 | 5.34 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0 below floor 0.01) | 0 | n/a | 16.00 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.2 s; V (ECG) shows no beat for 5.3 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a203l (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 13.2 bpm outside 30-200) | 4 | 13.2 | 7.54 | yes |
| V | ECG | untrusted | 4: implausible rate (rate 13.2 bpm outside 30-200) | 4 | 13.2 | 7.54 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0.0004 below floor 0.01) | 0 | n/a | 16.00 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 7.5 s; V (ECG) shows no beat for 7.5 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a345l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 27.6 bpm outside 30-200) | 6 | 27.6 | 5.08 | yes |
| V | ECG | untrusted | 4: implausible rate (rate 27.6 bpm outside 30-200) | 6 | 27.6 | 5.07 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0 below floor 0.01) | 0 | n/a | 16.00 | no |
| ABP | ABP | untrusted | 1: flat or disconnected (peak-to-peak 0.237 below floor 2) | 19 | 74.5 | 1.82 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.1 s; V (ECG) shows no beat for 5.1 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a372s (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.666 is implausibly large) | 5 | 37.4 | 9.48 | yes |
| V | ECG | untrusted | 4: implausible rate (rate 15.8 bpm outside 30-200) | 3 | 15.8 | 6.50 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0 below floor 0.01) | 0 | n/a | 16.00 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 9.5 s; V (ECG) shows no beat for 6.5 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a385l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 1: flat or disconnected (peak-to-peak 0.0317 below floor 0.05) | 0 | n/a | 16.00 | no |
| V | ECG | untrusted | 4: implausible rate (0 beat(s); need at least 2) | 0 | n/a | 16.00 | yes |
| PLETH | PLETH | untrusted | 2: clipped or frozen (0.67 s run of identical samples) | 24 | 88.1 | 1.10 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: V (ECG) shows no beat for 16.0 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a386s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (1 beat(s); need at least 2) | 1 | n/a | 14.02 | yes |
| V | ECG | untrusted | 4: implausible rate (1 beat(s); need at least 2) | 1 | n/a | 14.02 | yes |
| PLETH | PLETH | untrusted | 2: clipped or frozen (0.56 s run of identical samples) | 13 | 66.8 | 3.96 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 14.0 s; V (ECG) shows no beat for 14.0 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a442s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 28.4 bpm outside 30-200) | 8 | 28.4 | 5.09 | yes |
| V | ECG | untrusted | 4: implausible rate (rate 26.5 bpm outside 30-200) | 7 | 26.5 | 5.10 | yes |
| PLETH | PLETH | untrusted | 6: pulse shape inconsistent with reference (reference segment failed check 1 (flat or disconnected)) | 23 | 138.9 | 6.19 | yes |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.1 s; V (ECG) shows no beat for 5.1 s; PLETH (PLETH) shows no beat for 6.2 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a443l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (1 beat(s); need at least 2) | 1 | n/a | 14.65 | yes |
| V | ECG | untrusted | 4: implausible rate (1 beat(s); need at least 2) | 1 | n/a | 14.67 | yes |
| PLETH | PLETH | untrusted | 1: flat or disconnected (peak-to-peak 0.000381 below floor 0.01) | 40 | 150.0 | 0.40 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 14.6 s; V (ECG) shows no beat for 14.7 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a446s (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.924 is implausibly large) | 10 | 38.7 | 5.09 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.925 is implausibly large) | 10 | 38.7 | 5.10 | yes |
| PLETH | PLETH | untrusted | 6: pulse shape inconsistent with reference (reference segment failed check 1 (flat or disconnected)) | 33 | 142.2 | 2.19 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.1 s; V (ECG) shows no beat for 5.1 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a449l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.593 is implausibly large) | 6 | 31.0 | 5.09 | yes |
| V | ECG | untrusted | 4: implausible rate (rate 26.8 bpm outside 30-200) | 5 | 26.8 | 5.30 | yes |
| PLETH | PLETH | untrusted | 5: implausible beat-to-beat variation (RR variation 0.583 is implausibly large) | 15 | 58.5 | 2.16 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 5.1 s; V (ECG) shows no beat for 5.3 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a604s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.445 is implausibly large) | 5 | 67.0 | 7.40 | yes |
| V | ECG | trusted | none | 13 | 79.5 | 6.70 | yes |
| PLETH | PLETH | untrusted | 5: implausible beat-to-beat variation (RR variation 0.738 is implausibly large) | 17 | 65.4 | 3.38 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 7.4 s; V (ECG) shows no beat for 6.7 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a639l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (1 beat(s); need at least 2) | 1 | n/a | 13.99 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.882 is implausibly large) | 12 | 44.4 | 4.12 | yes |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.65 is implausibly large) | 12 | 59.7 | 4.61 | yes |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 14.0 s; V (ECG) shows no beat for 4.1 s; ABP (ABP) shows no beat for 4.6 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a653l (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 6: pulse shape inconsistent with reference (reference segment failed check 5 (implausible beat-to-beat variation)) | 20 | 93.6 | 3.76 | no |
| V | ECG | untrusted | 6: pulse shape inconsistent with reference (reference segment failed check 5 (implausible beat-to-beat variation)) | 20 | 94.1 | 3.78 | no |
| ABP | ABP | untrusted | 2: clipped or frozen (0.67 s run of identical samples) | 19 | 92.3 | 3.86 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `no-trustworthy-alibi`: No trustworthy alibi: no channel passed all six trust checks with beats covering the last 16 s without a gap of 4 s or more.

### a654s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 29.6 bpm outside 30-200) | 7 | 29.6 | 3.56 | no |
| V | ECG | untrusted | 4: implausible rate (rate 29.7 bpm outside 30-200) | 7 | 29.7 | 3.55 | no |
| PLETH | PLETH | untrusted | 5: implausible beat-to-beat variation (RR variation 0.466 is implausibly large) | 23 | 86.6 | 1.38 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `no-trustworthy-alibi`: No trustworthy alibi: no channel passed all six trust checks with beats covering the last 16 s without a gap of 4 s or more.

### a670s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 2: clipped or frozen (0.53 s run of identical samples) | 2 | 15.3 | 11.46 | no |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.775 is implausibly large) | 14 | 51.3 | 4.30 | yes |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.377 is implausibly large) | 12 | 59.9 | 4.09 | yes |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: V (ECG) shows no beat for 4.3 s; ABP (ABP) shows no beat for 4.1 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a754s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 3: noise-dominated (high-frequency energy 54% of total) | 30 | 149.5 | 4.02 | no |
| V | ECG | untrusted | 3: noise-dominated (high-frequency energy 68% of total) | 16 | 77.6 | 4.01 | no |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.431 is implausibly large) | 17 | 77.9 | 3.64 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `no-trustworthy-alibi`: No trustworthy alibi: no channel passed all six trust checks with beats covering the last 16 s without a gap of 4 s or more.

### a776s (test)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.885 is implausibly large) | 17 | 63.7 | 4.12 | yes |
| V | ECG | untrusted | 5: implausible beat-to-beat variation (RR variation 0.985 is implausibly large) | 20 | 74.3 | 4.12 | yes |
| ABP | ABP | untrusted | 5: implausible beat-to-beat variation (RR variation 0.00472 is machine-perfect regularity) | 16 | 80.0 | 4.39 | yes |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 4.1 s; V (ECG) shows no beat for 4.1 s; ABP (ABP) shows no beat for 4.4 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

### a796s (dev)

| Channel | Role | Trust verdict | Failed check | Beats | HR (bpm) | Longest gap (s) | Silent witness |
|---|---|---|---|---:|---:|---:|---|
| II | ECG | untrusted | 4: implausible rate (rate 17.6 bpm outside 30-200) | 3 | 17.6 | 6.73 | yes |
| V | ECG | untrusted | 1: flat or disconnected (peak-to-peak 0 below floor 0.05) | 0 | n/a | 16.00 | no |
| PLETH | PLETH | untrusted | 2: clipped or frozen (0.54 s run of identical samples) | 4 | 18.2 | 5.32 | no |

- Verdict: **RETAIN**: BANSHEE SCREAMS: no trustworthy alibi
- Rule: `silent-witness-veto`: Silent witness veto: II (ECG) shows no beat for 6.7 s while connected, not clipped or frozen and not noise-dominated. A clean sensor that sees no beats is conflicting evidence, so no alibi can overrule it.

## Summary

| Record | Split | Verdict | Rule |
|---|---|---|---|
| a142s | test | RETAIN | silent-witness-veto |
| a161l | test | RETAIN | silent-witness-veto |
| a167l | test | RETAIN | silent-witness-veto |
| a172s | dev | RETAIN | silent-witness-veto |
| a185l | dev | RETAIN | silent-witness-veto |
| a203l | test | RETAIN | silent-witness-veto |
| a345l | dev | RETAIN | silent-witness-veto |
| a372s | test | RETAIN | silent-witness-veto |
| a385l | dev | RETAIN | silent-witness-veto |
| a386s | dev | RETAIN | silent-witness-veto |
| a442s | dev | RETAIN | silent-witness-veto |
| a443l | dev | RETAIN | silent-witness-veto |
| a446s | test | RETAIN | silent-witness-veto |
| a449l | dev | RETAIN | silent-witness-veto |
| a604s | dev | RETAIN | silent-witness-veto |
| a639l | dev | RETAIN | silent-witness-veto |
| a653l | dev | RETAIN | no-trustworthy-alibi |
| a654s | dev | RETAIN | no-trustworthy-alibi |
| a670s | dev | RETAIN | silent-witness-veto |
| a754s | dev | RETAIN | no-trustworthy-alibi |
| a776s | test | RETAIN | silent-witness-veto |
| a796s | dev | RETAIN | silent-witness-veto |

| Rule | True alarms |
|---|---:|
| no-trustworthy-alibi | 3 |
| silent-witness-veto | 19 |

**0 of 22 true alarms suppressed on clean data.**

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._
