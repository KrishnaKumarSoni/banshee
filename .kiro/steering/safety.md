---
inclusion: always
---

# Banshee: Safety Rules

These rules override speed and style. Hackathon time pressure is never a reason to break them.

## Prime directive
**When in doubt, scream.** The engine returns SUPPRESS only with positive, trustworthy evidence that the heart is beating. Insufficient, unreliable, missing or conflicting evidence means RETAIN.

## No lookahead
Only samples at or before alarm onset may affect a verdict.

## Explanations
Every verdict carries an explanation containing:
- For each channel: its role (ECG/ABP/PLETH), its trust verdict and the failed check if any, beats found, heart rate, and longest gap between beats.
- The rule that decided the verdict.

## Two kinds of witness
A channel can testify in two ways, and each kind of testimony has its own trust bar.

**Alibi witness** (says "the heart is beating"). Trusted only if it passes every one of these checks:
1. Not flat or disconnected.
2. Not clipped or frozen.
3. Not dominated by noise.
4. Plausible rate (30-200 bpm).
5. Plausible beat-to-beat variation. Machine-perfect regularity means a ghost pulse.
6. Pulse shape consistent with the same channel's earlier pulses in the record.

Pulse-shape reference: the first 10 s of the 30 s record (onset-30 s to onset-20 s). If the reference segment fails the other checks or has fewer than 5 beats, the channel cannot be an alibi witness.

**Silent witness** (says "no beats"). A channel is a silent witness when it passes checks 1-3 (connected, not clipped or frozen, not noise-dominated) and shows a gap of 4.0 s or more in the evidence window. Checks 4-6 need beats, so they cannot judge a channel that is truthfully silent.

A channel that fails checks 1-3 (lead off, frozen, noisy) is **no evidence at all**: neither an alibi nor a silent witness. This is how a real ECG lead-off with a pulsing ABP gets its alibi confirmed.

## Contradicting asystole
- Evidence window: exactly the last 16.0 s before onset.
- Asystole is contradicted only when an alibi witness shows beats throughout the evidence window with no gap of 4.0 s or more, and no silent witness exists.
- Window start to first beat, and last beat to onset, count as gaps.

## Silent-witness veto
- If any channel of any role is a silent witness, no alibi witness can overrule it: RETAIN.
- This is the prime directive made concrete: a clean, connected sensor that sees no beats is conflicting evidence. For ECG in particular, real pulses without electrical activity are physically impossible, so one witness is lying.
- Report how many dev false alarms this rule costs. Keep it.
- (Replaces the earlier "ECG veto", which required a *fully* trusted ECG lead. Full trust needs beats, so a truly silent ECG could never trigger it.)

## Naive filter baseline
- Same beat detectors, no trust checks. Looks only at ABP and PLETH, never ECG. It suppresses if any of them shows beats.
- Its detector will fire on noise. That is intended.
- It exists only to show why trust checks matter.
- Never use it for Banshee's verdicts.

## Possessions
Fault injection on one chosen channel, from a chosen start time to onset, seeded:
- **disconnect:** flat zero.
- **noise:** strong random noise plus motion spikes.
- **freeze:** holds the last value.
- **ghost pulse:** synthetic pulse at a plausible rate, with a jitter parameter (0-20% beat-to-beat variation). Jitter 0 is perfectly periodic.
- **pulse-shaped noise** (Horde and tests only): noise band-limited to 0.5-3 Hz.

The verification grid shows only the first 4. The Horde and property tests use all 5.

## Required properties (fast-check)
P1 and P2 cover all 5 attack families, including the full ghost-pulse jitter range.
- **P1:** no possession of any kind, channel, start time or strength ever turns a true alarm into SUPPRESS.
- **P2:** corruption never creates an alibi. A possessed channel is an alibi witness in the possessed record only if it was already one in the clean record. (Removing evidence, such as a lead going off, may change a verdict: that is exactly what real lead-off does, and P1 guards every true alarm.)
- **P3:** no lookahead. Appending arbitrary samples after onset never changes the verdict.
- **P4:** every verdict has a non-empty explanation that covers every channel.
- **P5:** the engine never sees the answer. Verdict and explanation are identical when a record's label or split is changed.

## Metrics
A true alarm is a positive.
- TP = true alarm retained. FN = true alarm suppressed. TN = false alarm suppressed. FP = false alarm retained.
- False alarms caught = TN / (TN + FP).
- True alarms missed = FN. **Must be 0.**
- PhysioNet score = (TP + TN) / (TP + TN + FP + 5 * FN).
- Report dev and test separately. Never tune on test.

## Data check before tuning
First task after data prep: run the detectors and trust checks on all 22 true alarms and print, per record and channel, what each witness shows. Report any true alarm the engine would SUPPRESS on clean data before tuning anything.

## Claims
- Never claim clinical safety. Results describe performance on this dataset only.
- Say "0 of N true alarms missed" and "no counterexample found in X attacks". Never "safe" or "proven".
- Research prototype, not a medical device.

## When a property fails
Make the engine more conservative. Never weaken a test to make it pass.
