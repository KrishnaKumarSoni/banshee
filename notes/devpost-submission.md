# Devpost submission text (ASD-STE100 style)

## Project name

Banshee: the alarm that checks for an alibi

## Elevator pitch (max 200 characters)

An ICU "heart stopped" alarm that asks the other sensors for proof of a heartbeat. No proof, no silence. Attack it live in your browser.

## About the project

## Inspiration

In an intensive care unit (ICU), monitors make many alarms. Most of these alarms are false. Nurses hear so many false alarms that they start to ignore them. This is "alarm fatigue". It can cause a slow response to a real emergency.

The "heart stopped" alarm (asystole) is a clear example. In the PhysioNet/Computing in Cardiology Challenge 2015 data, experts labelled 100 of 122 asystole alarms as false. It is easy to silence most of them. It is difficult to do this and never silence a real cardiac arrest.

Our idea is simple. One heartbeat shows on more than one sensor. If the ECG goes flat but the blood pressure line continues to pulse, the heart has an "alibi". But a sensor can give incorrect data. Thus Banshee examines each sensor before it accepts its data.

You cannot trust a safety filter that you did not attack. Thus we attack Banshee inside the app. This is our Frankenstein: we join chaos engineering (fault injection and property-based attacks) to ICU alarm safety, a field where failure is not acceptable.

## What it does

Banshee is a browser app. It replays the 30 seconds before a real ICU alarm. Then it decides if the alarm can wait.

- Banshee examines each sensor: ECG, arterial blood pressure (ABP) and fingertip pulse (PPG).
- Each sensor must pass trust checks. It must be connected. It must not be clipped, frozen or mostly noise. Its heart rate must be possible. Its beat intervals must vary naturally. Its pulse shape must agree with its earlier beats. A superposition check rejects a forged pulse.
- The verdict is **Alarm can wait** only when a trusted sensor beats steadily through the last 16 seconds and no working sensor shows silence.
- All other results give **Alarm stays on**, with a loud wail.

The default screen is a simple view of the real tool, with real input and real output:

1. Select one of the 122 real recordings. The list does not show the expert label.
2. Click **Check this alarm**. The app replays the data at 6x speed and runs the engine live in your browser, in milliseconds.
3. Read the verdict and the reason for each sensor, in plain English.
4. Try to fool Banshee. Disconnect the sensor that gives the proof, or add a fake heartbeat. The alarm comes back.
5. Click **What did the experts say?** The expert label shows only after the verdict.

**Expert Mode** has four tools:

- **Ward:** all 122 alarms, each with a sensor-by-sensor report.
- **Possession Lab:** corrupt one sensor, then compare Banshee with a naive filter.
- **Verification Grid:** 122 alarms x 5 conditions. Dev and held-out test results are shown separately.
- **Unleash the Horde:** 300 to 3,000 random attacks run live in a Web Worker. The number of true alarms silenced must stay at 0. Each counterexample shows as a card that opens in the Possession Lab.

## Results on this dataset

Source: `public/results/benchmark.json` in the repository.

| | True alarms missed | False alarms caught | PhysioNet score |
| --- | --- | --- | --- |
| Banshee, dev, clean | 0 of 15 | 35 of 70 | 0.59 |
| Banshee, held-out test, clean | 0 of 7 | 14 of 30 | 0.57 |
| Naive filter, held-out test, clean | 3 of 7 | 27 of 30 | 0.63 |
| Naive filter, held-out test, noise | 7 of 7 | 30 of 30 | 0.46 |
| Banshee, any attack, held-out test | 0 of 7 | 6 of 30 | 0.35 |

- Banshee missed 0 of 22 true alarms in all grid conditions.
- A sweep of 840 attacks on the true alarms found no counterexample.
- The naive filter catches more false alarms on clean data. But it silences 3 of 7 real arrests in the test set.
- Under attack, Banshee catches fewer false alarms. It does not silence a real arrest.

These results come from 122 recordings only. They do not prove that Banshee is safe. Banshee is a research prototype, not a medical device.

## How we built it

- **Stack:** Vite, React and strict TypeScript. Canvas draws the traces. Web Audio makes the sound. There is no backend. Cloudflare Workers hosts the static files.
- **Engine:** pure, deterministic TypeScript. It uses only the samples before the alarm. It never sees the expert label.
- **Decision rules,** in this order: `no-evidence`, `silent-witness-veto`, `alibi-confirmed`, `no-trustworthy-alibi`.
- **Data:** a Python script (`wfdb`) downloads the 122 records. It keeps the last 30 seconds at 125 Hz (6.95 MB). A fixed-seed split gives 85 dev records and 37 test records. We tuned on dev only.
- **Tests:** Vitest and fast-check. 569 tests, with 15 property-test files.

## How we used Kiro

Kiro CLI (headless, spec mode, Opus 5.5) wrote the specs and the code. We used the Kiro IDE to make the hook. An orchestrating assistant (Claude), steered by the owner, wrote the briefs and reviewed each result. The log `notes/kiro-usage-log.md` records each step.

**Spec-driven development**

- Three specs: `alibi-engine` (16 requirements, 16 properties, 15 tasks), `haunted-ward` (14, 12, 15) and `guided-experience` (21, 10, 9). Total: 51 requirements and 38 correctness properties.
- Kiro wrote EARS acceptance criteria. Then it changed them into property-based test tasks without a request from us.
- The safety rules became properties. Examples: "no attack turns a true alarm into Alarm can wait" and "the engine never sees the answer".
- A safety rule costs less to change in a spec. We changed the veto in four documents before any code existed.
- In the evening, the owner changed the product: the default screen must be a real tool, not a scripted demo. Kiro added "Amendment A" to the spec first. Then it changed the code, with a test that no screen text uses staging words.

**Steering**

- `safety.md`: "When in doubt, scream." The engine gives SUPPRESS only with positive, trustworthy evidence of a heartbeat. This rule was in every session.
- `product.md` and `tech.md`: the claim wording ("0 of N missed", nothing more) and "never tune on test".
- `design-quality.md`: Kiro made 86 lines of exact design values from ten design-skill files (type scale, contrast pairs, focus rings, reduced motion). It loads only for `src/**/*.{tsx,css}`.

**Agent hook**

- The "Banshee safety gate" hook runs after each spec task (`PostTaskExec`). It is a shell command, so it uses no model and costs 0 credits.
- It runs the engine tests. Then it makes sure that the engine silences none of the 22 real arrests.
- On a pass, it prints one line. On a failure, it tells the agent to make the engine more conservative and to never weaken a test.

**Parallel sessions**

- Up to four headless sessions ran at the same time in one repository: engine, expert UI, simple view and docs.
- Each session staged only its own files.
- We stopped and resumed sessions with `--resume-id` and a short brief.

**Property-based testing found a real attack**

- The engine session ran a probe against Property 1. A fake pulse with 10-15% timing jitter on the blood pressure line passed all trust checks on a real arrest (a653l). Our benchmark did not find it, because it used only jitter 0.
- Kiro made a superposition check (`superpos.ts`). Is the signal one beat template, copied at the beat times? A forged pulse is. A real pulse is not.
- The check cost 0 dev false alarms. After a time box, the median `decide` time went from 199 ms to 23 ms.

**Where a human had to help**

- Kiro has no clock. One tuning loop ran for 3 hours. The orchestrator stopped it and gave it a hard stop and a priority list. The result came 25 minutes later.
- Kiro's first fix for a rule conflict would keep the most common false alarm on. The orchestrator replaced it with the silent-witness veto.
- The UI showed the expert label before the verdict. We moved the label and added a regression test.

## Challenges we ran into

- **The safety rules contradicted each other:** "corruption never helps" against "a silent ECG vetoes". Three kinds of witness solved this: an alibi, a silent witness, and no evidence.
- **The veto costs catches.** A clean sensor that sees no beats keeps the alarm on. On dev, this cost is 6 false alarms. We report it.
- **Small numbers.** There are 22 true alarms, 7 in the test set. Thus we claim only "0 of 22 missed on this dataset".
- **Known limit.** A fake pulse that starts in the last 16 seconds can pass the superposition check. In the dev sweep, it did not silence a true alarm. The Horde finds 2 counterexamples on false alarms, and it shows them.
- **Headless agents.** A crash, a long pause and a tuning loop with no clock needed an orchestrator. Four sessions in one repository needed strict file ownership.

## Accomplishments that we're proud of

- 0 of 22 true alarms missed, on clean data and under all grid attacks. This includes 0 of 7 in the held-out test set.
- With the same detectors, the naive filter silences 7 of 7 test arrests under noise or a fake pulse. Banshee keeps the alarm on.
- The property-based tests are also a product feature: Unleash the Horde.
- Kiro found an attack that our benchmark did not find, and it made the fix.
- The safety gate costs 0 credits, and it cannot pass when no test ran.

## What we learned

- Change a safety rule in the spec. It costs less there.
- Give an agent a clock and a priority list.
- A benchmark tests only the cases that you thought of. Random property-based attacks find more.
- Shell-command hooks use no model. They make good safety gates.

## What's next

- Other alarm types in the PhysioNet 2015 data: bradycardia, tachycardia, ventricular tachycardia and ventricular flutter or fibrillation.
- Close the late-start fake-pulse gap. Add jittered fake pulses to the benchmark grid.
- Finish the full property suite.

Data: PhysioNet/Computing in Cardiology Challenge 2015 training set, used under the Open Data Commons Attribution License v1.0. Code: MIT.

## Built with

typescript, react, vite, web-audio, canvas, web-workers, vitest, fast-check, python, wfdb, cloudflare-workers, kiro, physionet

## Links

- Live app: https://banshee.ky-data.workers.dev
- Repository: https://github.com/KrishnaKumarSoni/banshee
