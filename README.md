# Banshee

**Banshee: the alarm that checks for an alibi before it screams.**

Live app: **https://banshee.ky-data.workers.dev**

> **Research prototype, not a medical device.** Banshee makes no clinical claims. All results describe performance on the PhysioNet/Computing in Cardiology Challenge 2015 asystole training records only.

Kiroween 2026 hackathon entry, Frankenstein category: chaos engineering (fault injection and property-based attack hordes) stitched into ICU alarm safety, where nothing may break.

## The problem

Bedside monitors in intensive care sound a "heart stopped" alarm (asystole) when the heart's electrical signal goes flat. Most of the time the heart is still beating: a lead fell off, the patient moved, or the signal dropped out. In this dataset, experts judged 100 of 122 asystole alarms to be false alarms. Staff who hear alarm after alarm that turns out to be nothing learn to tune them out, and then respond late to the real ones. This is alarm fatigue.

Silencing false alarms is easy. Doing it without ever silencing a real cardiac arrest is the hard part.

## What Banshee does

One heartbeat shows up on several independent sensors: the heart's electrical signal (ECG), the arterial blood pressure line (ABP) and the fingertip pulse (PLETH/PPG). Before Banshee lets an alarm sound, it questions every sensor for an **alibi**: trustworthy proof that the heart is beating.

- If a sensor passes every trust check and shows a steady pulse right up to the alarm, and no working sensor contradicts it, the verdict is **Alarm can wait**.
- Otherwise the verdict is **Alarm stays on**, and the Banshee wails.

A witness can lie, so every witness is checked before it is believed. Break or fake the proof, and the alarm comes straight back.

## The app

### Guided story (the default screen)

A short walk for a first-time viewer, on a real recording:

1. The problem in one sentence, then **Play the alarm**.
2. The monitor replays the 30 seconds before the alarm, sped up, and the "heart stopped" alarm fires.
3. Banshee questions each sensor in turn: what it saw, whether it can be trusted, and why.
4. The verdict, in plain words, with the reason.
5. **Try to fool Banshee:** unplug a sensor, add interference, freeze a sensor or fake a heartbeat. Unplug the sensor that is the proof and the alarm comes back. Fake a perfectly regular heartbeat and Banshee rejects it as too regular to be a real heart.
6. The expert reveal: what the experts who reviewed the recording concluded. It appears only after Banshee's verdict.
7. **Now watch a real cardiac arrest:** every sensor is silent, and Banshee screams.

Plain words come first, with the technical term beside them ("fingertip pulse (PPG)"). Every verdict, reason and number on screen comes from the engine at runtime.

### Expert Mode

One button opens the full lab. Keys **1** to **4** jump to the demo scenes.

- **Ward:** replay any of the 122 alarms with an alibi report that reads like a case file: each sensor's role, trust verdict, failed check, beats found, heart rate and longest gap, then the rule that decided.
- **Possession Lab:** corrupt one sensor (disconnect, noise, freeze, ghost pulse) and compare Banshee with a naive filter, before and after. Possessed channels glitch and turn violet.
- **Verification Grid:** 122 alarms x 5 conditions (clean plus 4 possessions), dev and held-out test reported separately, with the PhysioNet score.
- **Unleash the Horde:** the property-based tests run live in the browser. Random possessions are thrown at every alarm, and the count of true alarms silenced must stay at 0.

The wail is synthesized with Web Audio (no recorded audio), plays only when the alarm stays on, and can be muted.

## How the engine decides

The engine (`src/engine/`) is pure, deterministic TypeScript with a seeded random number generator. It runs the same in the browser and in Node. It sees only the 30 seconds before alarm onset, resampled to 125 Hz, and only samples at or before onset can affect a verdict.

### Trust checks

Each channel runs through six checks:

1. Not flat or disconnected.
2. Not clipped or frozen.
3. Not drowned in noise.
4. A heart rate a person could have (30 to 200 beats per minute).
5. Natural beat-to-beat variation. Machine-perfect regularity means a **ghost pulse**.
6. Pulse shape consistent with the same channel's own earlier beats (the first 10 s of the record is the reference).

A channel then plays one of three parts:

- **Alibi witness** (proof of heartbeat): passes all six checks.
- **Silent witness** (a working sensor that sees no heartbeat): passes checks 1 to 3 and shows a gap of 4.0 s or more with no beat. Checks 4 to 6 need beats, so they cannot judge a sensor that is truthfully silent.
- **No evidence** (can't be trusted): fails any of checks 1 to 3, for example a lead that came off. It neither proves nor disproves anything.

### Decision rules

The rules are tried in this order. The first one that applies decides.

| Rule id | Plain words | Verdict |
| --- | --- | --- |
| `no-evidence` | No channels, or the input could not be read. | Alarm stays on (RETAIN) |
| `silent-witness-veto` | A working sensor of any kind sees no heartbeat for 4 s or more. No alibi can overrule it. | Alarm stays on (RETAIN) |
| `alibi-confirmed` | An alibi witness shows beats throughout the last 16.0 s before onset, with no gap of 4.0 s or more (the edges of the window count as gaps). | Alarm can wait (SUPPRESS) |
| `no-trustworthy-alibi` | Anything else. | Alarm stays on (RETAIN) |

Every verdict carries an explanation covering every channel and naming the rule that decided.

### The naive filter

For comparison only, the naive filter uses the same beat detectors with no trust checks, looks only at ABP and PLETH, and lets the alarm wait if either shows beats. Its detector fires on noise by design. It shows why the trust checks matter and is never used for Banshee's verdicts.

## Safety rules and how they are tested

The rules live in `.kiro/steering/safety.md` and are loaded into every Kiro session.

- **When in doubt, scream.** The alarm waits only on positive, trustworthy evidence of a heartbeat. Missing, unreliable or conflicting evidence keeps it on.
- **Silent-witness veto.** A clean, connected sensor that sees no beats is conflicting evidence. For the ECG in particular, a real pulse with no electrical activity is physically impossible, so one witness is lying. The veto keeps the alarm on even when another sensor appears to pulse. On this dataset it costs 6 dev false alarms that would otherwise have been caught. We keep it.
- **Corruption never creates an alibi.** A possessed sensor is an alibi witness only if it already was one in the clean record.
- **The engine never sees the answer.** The engine's input contains no label or split. Verdicts and explanations are identical when a record's label or split is changed.

How they are checked:

- **Property-based tests** (Vitest + fast-check) over five attack families: disconnect, noise, freeze, ghost pulse with 0 to 20% jitter, and pulse-shaped noise. P1: no possession of any kind, channel, start time or strength turns a true alarm into "alarm can wait". P2: corruption never creates an alibi. P3: appending samples after onset never changes the verdict. P4: every verdict has an explanation covering every channel. P5: changing the label or split changes nothing.
- **The 22 true arrests check.** `npm run datacheck` runs the detectors and trust checks on all 22 true alarms and fails if any would be silenced on clean data. `npm run bench` also sweeps every grid possession over every channel of every true alarm at three start times (840 attacks) and exits non-zero if any true alarm is silenced under any condition.
- **The safety-gate hook.** `.kiro/hooks/banshee-safety-gate.json` runs after every Kiro spec task. It runs the engine tests and the data check as a plain shell command (no model call, so 0 credits), prints one line on a pass, and on a failure tells the agent to make the engine more conservative and never weaken a test.

## Results (on this dataset)

Source: `public/results/benchmark.json`. The dataset has 122 asystole alarms: 22 true, 100 false. The fixed, stratified split puts 85 in dev (15 true, 70 false) and 37 in the held-out test set (7 true, 30 false). Thresholds were tuned on dev records only.

"False alarms caught" counts the expert-labelled false alarms where the verdict was "alarm can wait". PhysioNet score = (TP + TN) / (TP + TN + FP + 5 x FN), where a true alarm is a positive.

### Clean recordings

| Split | Method | True alarms missed | False alarms caught | PhysioNet score |
| --- | --- | --- | --- | --- |
| Dev | Banshee | 0 of 15 | 36 of 70 | 0.60 |
| Dev | Naive filter | 10 of 15 | 65 of 70 | 0.56 |
| Test | Banshee | **0 of 7** | 14 of 30 | 0.57 |
| Test | Naive filter | 3 of 7 | 27 of 30 | 0.63 |

The naive filter catches more false alarms and, on the clean test set, scores higher. It gets there by silencing real cardiac arrests: 13 of the 22 across both splits.

### Under possession

Each possession hits one channel (ABP if present, else PLETH, else the first ECG lead) from 16 s before onset to onset, at full strength, seed 2015. The ghost pulse runs at 80 beats per minute with no jitter.

| Condition | Split | Banshee: missed | Banshee: caught | Banshee: score | Naive: missed | Naive: caught | Naive: score |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Disconnect | Dev | 0 of 15 | 18 of 70 | 0.39 | 0 of 15 | 18 of 70 | 0.39 |
| Noise | Dev | 0 of 15 | 18 of 70 | 0.39 | 14 of 15 | 69 of 70 | 0.50 |
| Freeze | Dev | 0 of 15 | 18 of 70 | 0.39 | 0 of 15 | 18 of 70 | 0.39 |
| Ghost pulse | Dev | 0 of 15 | 18 of 70 | 0.39 | 15 of 15 | 70 of 70 | 0.48 |
| Disconnect | Test | 0 of 7 | 6 of 30 | 0.35 | 0 of 7 | 8 of 30 | 0.41 |
| Noise | Test | 0 of 7 | 6 of 30 | 0.35 | 7 of 7 | 30 of 30 | 0.46 |
| Freeze | Test | 0 of 7 | 6 of 30 | 0.35 | 0 of 7 | 8 of 30 | 0.41 |
| Ghost pulse | Test | 0 of 7 | 6 of 30 | 0.35 | 7 of 7 | 30 of 30 | 0.46 |

Noise and a fake pulse fool the naive filter into silencing every true arrest in the held-out test set. Banshee missed 0 of 22 true alarms in every grid condition, and no counterexample was found in the 840-attack sweep. When the proof is attacked, Banshee gives up catching false alarms rather than risk a real one: the alarm stays on.

## Built with Kiro

Banshee was built spec-first with Kiro CLI and the Kiro IDE in one day: three specs (`alibi-engine`, `haunted-ward`, `guided-experience` in `.kiro/specs/`), four steering docs (`.kiro/steering/`), one zero-credit safety-gate hook, and headless Kiro sessions running in parallel on separate files. Kiro's own design review changed the safety rules before any code existed.

- Devpost write-up: [`notes/kiro-writeup.md`](notes/kiro-writeup.md)
- The full build log, with times, credits and verdicts: [`notes/kiro-usage-log.md`](notes/kiro-usage-log.md)

## Run locally

Requires Node 20 or later.

```sh
npm install
npm run dev        # local dev server
npm test           # unit and property tests (Vitest + fast-check), single run
npm run bench      # full benchmark in Node, writes public/results/benchmark.json
npm run datacheck  # per-witness report on the 22 true alarms; fails if any is silenced
```

The processed data in `public/data/` is committed, so you do not need to download anything. To rebuild it from PhysioNet, use Python 3 with a venv at `.venv`:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/prepare_data.py
```

Raw downloads go to `data/raw/` (gitignored).

## Deploy

The app is a static Vite build served by Cloudflare Workers static assets (`wrangler.jsonc`, no server code):

```sh
npm run build && npx wrangler deploy
```

The build uses a relative base path, so `dist/` also works from any static host or a GitHub Pages sub-path.

## Project layout

```
src/engine/        pure TypeScript engine: beats, trust checks, decision, possessions, metrics, report
src/data/          record loading and answer-blind engine adapters for the UI
src/guided/        the guided story
src/views/         Expert Mode views: ward, possession lab, verification grid
src/components/    monitor canvas, alibi report, verdict banner, possession controls
src/audio/         Web Audio alarm tone and synthesized wail
src/strings.ts     every on-screen string, with wording checks
scripts/           prepare_data.py, bench.ts, datacheck.ts, dev-only tuning and diagnostics
public/data/       processed records and manifest.json (committed)
public/results/    benchmark.json
.kiro/specs/       alibi-engine, haunted-ward, guided-experience
.kiro/steering/    product, tech, safety, design-quality
.kiro/hooks/       banshee-safety-gate.json
notes/             Kiro build log, write-up, video script, data-check baseline
```

## Data attribution

Banshee uses the public training set of the **PhysioNet/Computing in Cardiology Challenge 2015: Reducing False Arrhythmia Alarms in the ICU**, asystole alarms only (122 alarms: 22 true, 100 false).

- Source: https://physionet.org/content/challenge-2015/1.0.0/
- Challenge paper: *The PhysioNet/Computing in Cardiology Challenge 2015: Reducing False Arrhythmia Alarms in the ICU*, Computing in Cardiology 2015, 42:273-276.
- PhysioNet: *PhysioBank, PhysioToolkit, and PhysioNet: Components of a New Research Resource for Complex Physiologic Signals*, Circulation 101(23):e215-e220, 2000.

Full author lists and citation formats are on the PhysioNet page above. The data is available under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). The files in `public/data/` are derived from it: trimmed to the 30 s before alarm onset, resampled to 125 Hz and integer-encoded. The app shows this attribution too.

## License

Code: MIT (see [`LICENSE`](LICENSE)). Data: Open Data Commons Attribution License v1.0, as above.

## Disclaimer

Banshee is a research prototype, not a medical device. It is not clinically validated and must not be used for patient care. Its results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only. "0 of 22 true alarms missed" and "no counterexample found" describe this dataset and these attacks, nothing more.
