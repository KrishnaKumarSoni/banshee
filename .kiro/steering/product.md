---
inclusion: always
---

# Banshee: Product

**Tagline:** "Banshee: the alarm that checks for an alibi before it screams."

Kiroween 2026 hackathon entry, Frankenstein category. Deadline: Dec 4 2026, 2:00 pm Pacific.

## Problem
- ICU monitors raise about 187 audible alarms per bed per day.
- In one 461-patient study, 88.8% of 12,671 heart-rhythm alarms were false.
- Alarm fatigue delays responses to real emergencies.
- Silencing false alarms is easy. Doing it without ever silencing a real one is the hard part.

## Insight
One heartbeat shows up on several independent sensors: ECG (electrical), ABP (arterial blood pressure), PLETH/PPG (blood volume). If the ECG goes flat but the pressure line keeps pulsing, the heart has an alibi and the ECG is probably faulty. A witness can lie too, so every witness is checked before it is believed.

## What it is
A browser-based lab with four parts:
1. **Alarm replay and verdict:** replays the 30 s before a real alarm and shows Banshee's verdict with an "alibi report": the evidence, how far each sensor was trusted, and why.
2. **Possession Lab:** corrupt one sensor and compare Banshee with a naive filter, before and after.
3. **Verification grid:** 122 real alarms x 5 conditions (clean + 4 possessions), dev/test split, PhysioNet score.
4. **Unleash the Horde:** the property-based tests run live in the browser. Thousands of random possessions are thrown at every alarm. The count of true alarms silenced must stay at 0.

**Frankenstein pitch:** chaos engineering (break things on purpose) stitched into ICU alarm safety (where nothing may break), with a property-based testing engine turned into a product feature.

## Dataset
- PhysioNet/Computing in Cardiology Challenge 2015, public training set, asystole alarms only.
- 122 alarms: 100 false, 22 true.
- Attribution is required (Open Data Commons Attribution License). Show it in the app and README.

## Scope
- **In:** asystole only.
- **Out:** bradycardia, tachycardia, VT/VF, live streaming, any backend, accounts, MCP server, clinical claims.
- **Users:** medical monitoring software developers, biomedical engineers, safety assurance teams.
- **Research prototype, not a medical device.** The app shows that disclaimer.

## Demo video scenes
The app must make each scene easy to show. Keyboard shortcuts **1-4** jump to each scene.
1. **Alibi confirmed:** ECG flat, ABP still pulsing. Trusted evidence of pulse, so the alarm can wait. (Never call it a "false alarm" on screen.)
2. **True asystole alarm:** every witness silent. Banshee screams.
3. **Possession:** noise injected into the pressure channel during a real arrest. The naive filter silences a real cardiac arrest. Banshee keeps screaming. Then the same with a ghost pulse.
4. **Verification grid,** then **Unleash the Horde.**

## Verdict wording
- RETAIN: **"BANSHEE SCREAMS: no trustworthy alibi"**
- SUPPRESS: **"ALIBI CONFIRMED: trusted evidence of pulse"**
- Never call a verdict a "false alarm".

## Look and feel
An ICU bedside monitor in a haunted ward. Polished, not cartoonish.
- Black background. Classic monitor trace colours: ECG green, ABP red, PLETH cyan. Crisp monospace numbers.
- Spooky elements must carry meaning:
  - Possessed channels glitch and turn violet.
  - The Banshee wail sounds only on RETAIN. It is synthesized with Web Audio (no recorded or copyrighted audio) and mutable.
  - The app starts on an **"Enter the ward"** screen. That click unlocks Web Audio.
  - The alibi report reads like a case file.
