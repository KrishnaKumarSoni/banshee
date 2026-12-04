# Task 11.3: check 5 amplitude and morphology floors (dev only)

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

All tuning numbers below come from dev records only (`scripts/diag-check5.ts`, `scripts/tune.ts`, `scripts/probe-attacks.ts --split dev`; each calls `assertDevOnly`). Test numbers come from `npm run bench` and were not used to choose a value.

## Features (src/engine/trust.ts)

- `beatAmplitudeCov`: CoV of peak-to-trough amplitude over each complete beat span (0.2 s before to 0.3 s after the beat), extremes refined by parabolic interpolation so sub-sample phase does not create variation.
- `beatShapeSpread`: mean over beats of 1 - r^2 between each mean-removed beat shape and the segment's mean shape.
- Check 5 fails when either is below its floor or there are fewer than 3 complete beats. Check 6 runs checks 1-5 on the Reference_Segment, so a channel must clear both floors on both segments.

## Chosen values

| Threshold | Before (design) | After | Dev false alarms caught |
|---|---:|---:|---:|
| `AMP_MIN_COV` | 0.01 (never active before 11.3) | **0.02** | 35 of 70 (was 36) |
| `SHAPE_MIN_VAR` | 0.005 (never active before 11.3) | **0.001** | no extra cost |

The 1 dev false alarm lost is a288s: its only alibi, ABP, has amplitude CoV 0.0129. 0 of 15 dev true alarms missed at every value tried (floors only add failure conditions).

Why these values:
- A jitter-0 ghost reaches amplitude CoV 0.0093 (ECG), 0.0036 (PLETH), 0.0002 (ABP) in a dense sweep (rates 30-200 bpm step 10, 6 seeds, strengths 1 and 0.3). 0.02 rejects it with a 2x margin even without the RR floors. 0.01 costs no false alarm but leaves a 1.07x margin over the ECG jitter-0 ghost.
- The grid-condition ghost (jitter 0, 80 bpm, Onset-16 s) is rejected at every floor value, including 0 (RR floors), and now also by the amplitude floor.
- `SHAPE_MIN_VAR`: identical 60 ms beats at random sub-sample phases already give a spread of about 0.001 (shapes are not sub-sample aligned), and the lowest real dev alibi is 0.00116 (a556s ABP). So the floor is a secondary guard. Its value of 0.001 also keeps every hand-built test fixture (spread 0.0016-0.0025) trusted.

## Trade-off table

From `npx tsx scripts/diag-check5.ts` (full run). 180,229 ghosts tried (every channel of every dev record; rates 30-200 bpm step 10; jitter 0, 0.02, 0.05, 0.1, 0.15, 0.2; starts Onset-30, Onset-16, Onset-8 s; seeds 1 and 2015; plus the grid ghost). 43,865 were trusted with both floors off.

Each cell shows four numbers, in this order:
1. Dev false alarms caught (of 70).
2. P2-relevant ghosts still trusted. These are ghosts that create an alibi: trusted, Longest_Gap < 4.0 s, on a channel that is not an alibi in the clean record.
3. How many of those started at Onset-30 s, filling the Reference_Segment.
4. Grid ghosts still trusted.

| AMP_MIN_COV \ SHAPE_MIN_VAR | 0 | 0.001 | 0.002 | 0.005 | 0.01 | 0.02 |
|---|---|---|---|---|---|---|
| 0 | 36 / 26869 / 21839 / 0 | 36 / 25861 / 20999 / 0 | 36 / 24194 / 19752 / 0 | 35 / 23202 / 18907 / 0 | 33 / 22093 / 18341 / 0 | 27 / 17064 / 13781 / 0 |
| 0.01 | 36 / 8678 / 5504 / 0 | 36 / 8558 / 5384 / 0 | 36 / 7950 / 4958 / 0 | 35 / 7231 / 4353 / 0 | 33 / 6424 / 3992 / 0 | 27 / 5591 / 3498 / 0 |
| 0.015 | 35 / 7911 / 4889 / 0 | 35 / 7791 / 4769 / 0 | 35 / 7182 / 4329 / 0 | 35 / 6652 / 3920 / 0 | 33 / 5965 / 3583 / 0 | 27 / 5220 / 3177 / 0 |
| **0.02** | 35 / 6440 / 3528 / 0 | **35 / 6400 / 3488 / 0** | 35 / 6043 / 3248 / 0 | 35 / 5693 / 3003 / 0 | 33 / 5175 / 2831 / 0 | 27 / 4569 / 2560 / 0 |
| 0.03 | 33 / 4733 / 2276 / 0 | 33 / 4692 / 2235 / 0 | 33 / 4509 / 2112 / 0 | 33 / 4198 / 1887 / 0 | 31 / 3865 / 1831 / 0 | 25 / 3592 / 1806 / 0 |
| 0.05 | 29 / 2186 / 414 / 0 | 29 / 2186 / 414 / 0 | 29 / 2186 / 414 / 0 | 29 / 2181 / 374 / 0 | 28 / 2049 / 384 / 0 | 23 / 2028 / 422 / 0 |
| 0.07 | 21 / 1924 / 0 / 0 | 21 / 1924 / 0 / 0 | 21 / 1924 / 0 / 0 | 21 / 1942 / 0 / 0 | 20 / 1819 / 0 / 0 | 17 / 1647 / 0 / 0 |
| 0.1 | 18 / 1346 / 0 / 0 | 18 / 1346 / 0 / 0 | 18 / 1346 / 0 / 0 | 18 / 1346 / 0 / 0 | 17 / 1334 / 0 / 0 | 16 / 1333 / 0 / 0 |

`npx tsx scripts/tune.ts --sweep AMP_MIN_COV=...` gives the same dev numbers: 0.01: 36, 0.015: 35, 0.02: 35, 0.03: 33, 0.05: 29, 0.07: 21 dev false alarms caught, FN 0 throughout.

## What the floors reject and what they do not

At (0.02, 0.001), jittered ghosts started at Onset-30 s (which fill the Reference_Segment) fail check 5 on every role up to these rates:
- ABP: up to 100 bpm.
- PLETH: up to 80 bpm.
- ECG: up to 170 bpm.

Faster ghosts get through. The ghost waveform spans 1 s, so at high rates each beat overlaps its neighbours' tails. With timing jitter the overlap changes from beat to beat, and the summed beats vary in amplitude by up to 0.06-0.09 CoV. The design's premise that a jittered ghost's beats are morphologically identical holds only while the beats do not overlap.

The P2-relevant ghosts still trusted at (0.02, 0.001), by role and start:
- **Onset-30 s:**
  - ECG: 740 (jitter 0.2 only, 180-200 bpm).
  - ABP: 828 (jitter 0.05 and up, 110-190 bpm).
  - PLETH: 1920 (jitter 0.05 and up, 90-190 bpm).
- **Onset-16 s:**
  - ECG: 27.
  - ABP: 161.
  - PLETH: 745.
  - These are the same fast, jittered ghosts. Check 6 does not stop them, because a ghost beat correlates well with a real pulse template.
- **Onset-8 s** (hybrid: real beats 14-22 s, ghost 22-30 s):
  - ECG: 622.
  - ABP: 457.
  - PLETH: 900.
  - These include **jitter 0**. The real beats supply the RR, amplitude and shape variation for the whole Evidence_Window, so no whole-window floor can see the ghost.
  - Example: a171l ABP, whose clean alibi was removed by `RR_MIN_SD_SEC` in task 10.3.

Rejecting every Onset-30 s ghost needs `AMP_MIN_COV` >= 0.07, which drops dev false alarms caught from 36 to 21. That is more than a few, so it was not taken (orchestrator instruction).

Negative results, kept in `diag-check5.ts`:
- `--proto`: an amplitude CoV left after least-squares regression on the neighbouring RR intervals does not separate fast ghosts from real pulses. The overlap effect is not linear in the RRs.
- A heart-rate-dependent floor helps only partly. Ghosts with a measured HR of 100-150 bpm reach CoV 0.09-0.10, while real dev PLETH alibis at 90-110 bpm sit at 0.02-0.09. Covering them would cost about 7 more dev false alarms, and the floor table would be tuned to this one ghost waveform.

## P1 counterexamples found by the dev attack probe (open, for task 13.3)

`npx tsx scripts/probe-attacks.ts --split dev --random 5 --targeted --jobs 6` ran 53,098 attacks with the chosen floors and found:

| Family | Attacks | P1 | P2 |
|---|---:|---:|---:|
| ghostPulse | 36975 | **35** | 1155 |
| pulseShapedNoise | 15286 | 0 | 106 |
| noise | 276 | 0 | 4 |
| disconnect | 284 | 0 | 0 |
| freeze | 277 | 0 | 0 |

- **All 35 P1 violations are dev true alarm a653l.** The attack is a jittered ABP ghost, jitter 0.10-0.15, at 120-170 bpm, starting at Onset-30 s.
- a653l has no Silent_Witness: its ECG shows machine-regular beats, likely pacing. So the Silent_Witness_Veto cannot protect it, and the ghost ABP becomes the alibi.
- Jitter (task 11.1) made this attack reachable. The jitter-0 grid ghost and the FN sweep (jitter 0 only) are still rejected, so `npm run bench` exits 0.
- A higher floor was not taken in this task:
  - `AMP_MIN_COV` 0.1 rejects every trusted Onset-30 s ghost in the table above, at a cost of 18 of 36 dev false alarms caught.
  - A check that tests whether the waveform is a superposition of one repeated beat shape would be the principled fix.
  - These are options for task 13.3, which must make the engine more conservative when P1 fails.

_Research prototype, not a medical device. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only._

## Follow-up: superposition test in check 5 (`superpos.ts`, `TEMPLATE_MIN_RESIDUAL` 0.0025)

Dev only. `npx tsx scripts/diag-check5.ts --superpos --quick --jobs 3`, run on the committed engine (lazy superposition last in `checkTrust`, early exit at `TEMPLATE_EARLY_EXIT_RESIDUAL` 0.05). 85 dev records, 70 dev false alarms, 20,016 ghosts tried (rates 50-200 bpm, jitter 0.05-0.20, starts 0/14/22 s, seed 5), 2,446 trusted and covering with the floor at 0.

- Lowest real dev alibi residual: 0.00346 (a558s PLETH), then 0.00367 (a556s PLETH), 0.00403 (a608s PLETH).
- Worst trusted covering ghost, starts Onset-30 s and Onset-16 s: PLETH 0.00144 (a134s 180 bpm j0.05 s14), ABP 0.00066 (a382s 120 bpm j0.05 s14), ECG 0.00003. These equal the values measured before the early exit, so the early exit lets none of them through.
- At 0.0025: 35 of 70 dev false alarms caught (the same as 0), 0 P1-relevant ghosts left, 0 P2 ghosts left for starts 0 and 14 s.
- Known limitation: ghosts that start at Onset-8 s (22 s) are not caught by this check (179 P2 ghosts at every floor up to 0.005). The real beats before the ghost carry the residual. None of them is P1-relevant in this sweep (P1-relevant column: 0 at every floor from 0.0003), and the FN sweep in `npm run bench` covers starts Onset-30/16/8 s with 0 true alarms suppressed.

| TEMPLATE_MIN_RESIDUAL | Dev false alarms caught (of 70) | P1-relevant ghosts | P2 ghosts start 0 | start 14 | start 22 |
|---:|---:|---:|---:|---:|---:|
| 0 | 35 | 32 | 749 | 176 | 179 |
| 0.001 | 35 | 0 | 0 | 0 | 179 |
| 0.0025 | 35 | 0 | 0 | 0 | 179 |
| 0.004 | 35 | 0 | 0 | 0 | 179 |
| 0.005 | 34 | 0 | 0 | 0 | 179 |
| 0.01 | 31 | 0 | 0 | 0 | 167 |

Speed (`npx tsx scripts/time-decide.ts`, 122 clean records, this machine under shared load): median 199 ms / p95 618 ms with the superposition test inside check 5; median 23 ms / p95 116 ms with it last, lazy and with the early exit. Verdicts and explanations are identical except one already-untrusted channel (a514s PLETH, RETAIN either way) now reports check 6 (reference segment failed check 1) instead of check 5 (superposition), because the superposition fit no longer runs on a channel that has already failed.
