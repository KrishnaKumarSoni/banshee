# Banshee: the alarm that checks for an alibi before it screams

Kiroween 2026, Frankenstein category. Live app: https://banshee.ky-data.workers.dev

Research prototype, not a medical device. All results describe performance on the PhysioNet/Computing in Cardiology Challenge 2015 asystole training records only.

## Inspiration

Intensive care monitors sound alarm after alarm, and most of them turn out to be nothing. Staff learn to tune them out, and then a real emergency gets a slow response. That is alarm fatigue.

The "heart stopped" alarm (asystole) is the starkest case. In the PhysioNet 2015 Challenge data we used, experts judged 100 of 122 asystole alarms to be false alarms. Silencing most of them is easy. Doing it without ever silencing a real cardiac arrest is the hard part.

Our starting idea: one heartbeat shows up on several independent sensors. If the electrical signal goes flat but the blood pressure line keeps pulsing, the heart has an alibi. Sensors can lie, though, so a sensor must be cross-examined before it is believed. And because you cannot trust a safety filter you have never attacked, we wanted to attack it as hard as we could, in public, inside the product.

That is our Frankenstein: chaos engineering (fault injection and property-based attack hordes) stitched onto ICU alarm safety, a field where nothing may break.

## What it does

Banshee is a browser lab that replays the 30 seconds before a real ICU alarm and decides whether the alarm can wait.

- Before it screams, Banshee questions every sensor (ECG, arterial blood pressure, fingertip pulse) for an alibi: trustworthy proof that the heart is beating.
- Each sensor runs six trust checks: connected, not clipped or frozen, not drowned in noise, a plausible heart rate, natural beat-to-beat variation (a machine-perfect rhythm is a "ghost pulse"), and a pulse shape that matches its own earlier beats.
- The verdict is **Alarm can wait** only when a trusted sensor beats steadily through the last 16 seconds and no working sensor reports silence. Otherwise it is **Alarm stays on**, and a synthesized wail sounds.
- Break or fake the proof, and the alarm comes straight back.

The app opens on a **guided story** for a first-time viewer: the problem in one sentence, "Play the alarm", the monitor replay and the "heart stopped" alarm, Banshee questioning each sensor, and the verdict in plain words. Then "Try to fool Banshee": unplug the sensor that is the proof (the alarm returns), or fake a heartbeat (rejected as too regular to be a real heart). Only after the verdict does the app reveal what the experts concluded. A real cardiac arrest follows, where every sensor is silent and Banshee screams.

**Expert Mode** opens the full lab:

- **Ward:** any of the 122 alarms, with an alibi report that reads like a case file.
- **Possession Lab:** corrupt one sensor and compare Banshee with a naive filter.
- **Verification Grid:** 122 alarms x 5 conditions, dev and held-out test reported separately, with the PhysioNet score.
- **Unleash the Horde:** the property-based tests run live in the browser. The count of true alarms silenced must stay at 0.

## How we built it

- **Stack:** Vite, React and strict TypeScript, hand-written CSS, canvas traces, Web Audio. No backend, no UI library. Deployed as static assets on Cloudflare Workers; a redeploy takes about 15 s.
- **Engine:** pure, deterministic TypeScript with seeded randomness only. It runs the same in the browser and in Node. It sees only samples at or before alarm onset, and it never sees the label.
- **Decision rules,** in order: `no-evidence` (nothing readable: alarm stays on), `silent-witness-veto` (a clean, connected sensor sees no beat for 4 s or more: alarm stays on), `alibi-confirmed` (alarm can wait), and `no-trustworthy-alibi` (alarm stays on).
- **Data:** a Python script (`wfdb`) downloads all 122 asystole records and keeps the last 30 s before onset at 125 Hz, integer-encoded. The result is 6.95 MB. A fixed-seed stratified split gives 85 dev and 37 test records. We tuned on dev only.
- **Tests:** Vitest and fast-check. The property tests cover five attack families (disconnect, noise, freeze, ghost pulse with 0 to 20% jitter, and pulse-shaped noise).

### Results on this dataset (`public/results/benchmark.json`)

| | True alarms missed | False alarms caught | PhysioNet score |
| --- | --- | --- | --- |
| Banshee, dev, clean | 0 of 15 | 36 of 70 | 0.60 |
| Banshee, held-out test, clean | 0 of 7 | 14 of 30 | 0.57 |
| Naive filter, held-out test, clean | 3 of 7 | 27 of 30 | 0.63 |
| Naive filter, held-out test, noise | 7 of 7 | 30 of 30 | 0.46 |
| Naive filter, held-out test, ghost pulse | 7 of 7 | 30 of 30 | 0.46 |
| Banshee, any possession, held-out test | 0 of 7 | 6 of 30 | 0.35 |

Banshee missed 0 of 22 true alarms in every grid condition. The benchmark also sweeps every grid possession over every channel of every true alarm at three start times, and found no counterexample in those 840 attacks. The naive filter scores higher on the clean test set because it catches more false alarms, but it does so by silencing 3 of 7 real arrests there. Under attack, Banshee gives up catches rather than risk a real one.

## How we used Kiro

The whole build ran through Kiro: Kiro CLI 3.8.1 sessions in headless mode for specs and code, and the Kiro IDE for the hook. An orchestrating assistant (Claude), steered by the human owner, wrote the briefs, reviewed every result, made small fixes directly and kept the build log in `notes/kiro-usage-log.md`. Every claim below is a logged run. All times are IST on Dec 4. The credit budget was 4,050 for the whole project.

### Spec-driven development: requirements that became property tests

We wrote three specs:

- **`alibi-engine`:** the detectors, trust checks, decision rules, possessions, metrics and benchmark.
- **`haunted-ward`:** the expert UI (Ward, Possession Lab, Verification Grid, Horde).
- **`guided-experience`:** the plain-language story for non-technical viewers.

In a scratch trial before the project (10:47), spec mode turned each acceptance criterion into a property-based test task without being asked. That became the backbone of Banshee.

- **Engine requirements (10:57):** Opus 5.5 in spec mode produced 16 requirements with 119 testable EARS criteria. It caught details we had not spelled out: a sensor whose maths fails counts as untrusted, the output is deterministic, and "false alarm" is banned from verdict labels.
- **Engine design:** 15 correctness properties, each traced to requirements, and about 50 sub-tasks ordered so that real benchmark numbers arrive at task 9. The whole spec took 15 minutes and 22 credits.
- **UI spec:** 12 properties of its own, such as "every number on the grid equals benchmark.json" and "the UI never shows the engine the answer".

The safety rules became the properties P1 to P5:

- P1: no possession turns a true alarm into "alarm can wait".
- P2: corruption never creates an alibi.
- P3: no lookahead.
- P4: every verdict explains every channel.
- P5: the engine never sees the answer.

Because the rules lived in specs, changing a safety rule meant editing four documents before any code existed.

### Steering: the rules in every session

At 10:50, Kiro wrote `product.md`, `tech.md` and `safety.md` from our design in 54 seconds, with every number and rule kept, all set to `inclusion: always`. From then on, "when in doubt, scream", the claim wording (say "0 of N missed" and never claim more) and "never tune on test" were in every session.

For the guided story we asked Kiro to read ten design-skill files from disk (`fluid-design`, `apple-design`, `better-ui`, `better-interface` and its domain skills, `better-typography`) and distil them into `.kiro/steering/design-quality.md`. The result has 86 lines of exact values: a type scale by role, verified contrast pairs, a spring-like easing curve, focus rings, reduced-motion paths and a blocker checklist. It uses `inclusion: fileMatch` on `src/**/*.{tsx,css}`, so every later UI edit loads it automatically and nothing else pays for it.

### The agent hook: a zero-credit safety gate

At 12:00 the owner created the "Banshee safety gate" hook in the Kiro IDE from a one-paragraph request. It runs on Post Task Execution as a shell command action, with no model call, so it costs 0 credits. It runs the engine tests and then the 22-true-arrests check.

The IDE got the trigger right but made two mistakes. It dropped the first letter of the description, and it piped all output to the agent: on a pass, the data check prints 20 KB, which would have landed in the agent's context after every task. The orchestrator hardened the hook:

- It prints one line on a pass.
- On a failure it sends the last 40 lines plus "make the engine more conservative; never weaken, skip or delete a test".
- It adds `--passWithNoTests=false`, so the gate cannot pass when no test ran.

The hardened hook was tested on three paths: a real pass (17 s), a red test and a suppressed true alarm.

### Parallel headless sessions with strict file ownership

From 11:55, two Kiro sessions ran at once in one repo: the engine (tasks 7 to 12) and the UI (tasks 1 to 4). Each staged only its own paths and never ran `git add -A`. Earlier, a spec-writing session had run alongside a code session and kept to "don't touch src/ or git".

- **UI session:** 37 minutes and 4 commits, with 264 of 264 tests passing. No UI commit touched `src/engine/**`, `scripts/**` or `package.json`. It found its own demo records and checked them with headless-Chrome screenshots.
- **First engine run (tasks 1 to 6):** 34 minutes, 116 of 116 tests and 7 commits. It reported 0 of 22 true alarms suppressed on clean data. It also reported its own lapses without being asked. A debug script had briefly printed test-split counts, so it deleted the script and flagged a "tuning-hygiene lapse".

**Crash and pause.** The engine session died on a transient `ClientNetworkError` halfway through task 11. Headless runs do not retry. Later the owner stopped all three running sessions for a pause from 13:20 to 18:30 to consider a pivot. Kiro kept each session's partial work in the tree. At 18:32 we resumed all three with `--resume-id` and a short brief covering only what had changed. The resumed guided-spec session still had the design-skill files in context and finished design, tasks and steering in 13 minutes. By 18:51, four sessions were running in parallel: engine hardening, expert UI, the guided story and these submission docs.

### Kiro as a design reviewer

At 10:51 we asked Kiro to "tell us anything wrong, risky or ambiguous" in our design. It found 9 real problems, and we accepted all of them. Among them:

- 6 to 7 true alarms in a test split cannot support a "0 missed" claim.
- Our property tests covered only the attacks we had coded, so it proposed jittered ghost pulses.
- An early attack could poison the pulse-shape reference.
- Our draft verdict label sounded clinical.
- Browsers block sound until the user clicks.

Later, while writing the engine design, Kiro found a real conflict in our own rules on its own: "corruption never helps" against the ECG veto. It ranked the conflict as the top risk.

### Where the human orchestrator had to step in

- **A fix that would have broken the core case.** Kiro's fix for that conflict (treat a lead that goes bad as "went silent") would have kept the classic false alarm, ECG lead-off with the pressure line still pulsing, on alarm. That is the core use case and demo scene 1. Kiro had also missed that its ECG veto could never fire: full trust needs beats, and a silent ECG has none. The orchestrator replaced it with the silent-witness veto (any sensor, judged only on checks 1 to 3) and restated P2 as "corruption never creates an alibi". Kiro's design also passed the label into `decide()`, so we added P5, "the engine never sees the answer".
- **Root cause before tuning.** The orchestrator found that the veto retained 27 of 70 dev false alarms, and that in 26 of them the "silent" sensor was an ECG lead whose detector had missed beats. It sent Kiro a precise brief: improve QRS recall with search-back, and leave the veto alone. With that brief, Kiro cut the veto's cost from 27 to 13 dev false alarms, and dev false alarms caught rose from 29 to 36 of 70, still with 0 of 15 dev true alarms missed. The current benchmark puts the veto's cost at 6 dev false alarms.
- **Demo order.** The UI showed the expert label before the replay started, which spoils the reveal. The orchestrator moved it after the verdict and added a regression test.
- **Spec-mode questions.** Headless spec mode stopped to ask "feature or bugfix?" and "requirements or design first?". Putting the answers in the first prompt avoided the stall.
- **Small slips.** One leftover "alarm likely false" phrase and an uncommitted task status were fixed directly to save credits. Finding the hook settings in the IDE needed a question too: they sit under the "Kiro Settings" icon.

## Challenges

- **The safety rules contradicted each other.** "Corruption never helps" fought with "a silent ECG vetoes". Resolving it meant deciding what counts as evidence at all. The answer was three kinds of witness: an alibi, a silent witness, and no evidence.
- **The veto costs catches.** A clean sensor that sees no beats keeps the alarm on, even when another sensor pulses. That is the prime directive, and it has a price, which we report rather than hide.
- **Small numbers.** With 22 true alarms (7 in the held-out test set), we can say "0 of 22 missed on this dataset" and "no counterexample found in 840 attacks", and nothing stronger.
- **Ghost pulses.** A synthetic pulse at a plausible rate passes most checks. Beat-to-beat variation and pulse-shape memory had to catch it without rejecting real, steady hearts.
- **Running headless.** Crashes, a hard stop and parallel sessions in one repo all needed an orchestrator watching, plus a strict file-ownership rule.

## Accomplishments that we're proud of

- 0 of 22 true alarms missed on this dataset, clean and under every grid possession, including 0 of 7 in the held-out test set.
- The naive filter, with the same detectors, silences 7 of 7 held-out true arrests under noise or a ghost pulse. Banshee keeps the alarm on.
- A property-based test engine turned into a product feature: Unleash the Horde runs in the browser.
- Every verdict explains itself, sensor by sensor, and is the same whatever label or split the record carries.
- A safety gate that costs no credits and cannot pass when no test ran.

## What we learned

- **A spec is the cheapest place to fix a safety rule.** We changed the veto and two properties across four documents before any code existed.
- **Answer spec mode's questions in the first prompt.** Headless runs then go straight through.
- **Tune from a written brief.** Root-cause analysis and a precise brief ("improve beat recall, don't touch the veto") moved the numbers measurably. "Make the numbers better" would not have.
- **Kiro is a good reviewer.** Its 9-point critique shaped the design. It still needs a human who knows which case must never break.
- **Hooks are free.** Command hooks run without a model call, so a safety gate costs nothing to run after every task.

## What's next

- Other alarm types in the PhysioNet 2015 data (bradycardia, tachycardia, ventricular tachycardia and fibrillation), each with its own alibi rules.
- More attack families in the Horde, and more records to test against.
- A lower veto cost through better beat detection, without weakening the veto.
- Clinical evaluation is out of scope for this prototype. Banshee is a research prototype, not a medical device.

## Data and license

Data: PhysioNet/Computing in Cardiology Challenge 2015 training set (https://physionet.org/content/challenge-2015/1.0.0/), used under the Open Data Commons Attribution License v1.0 (https://opendatacommons.org/licenses/by/1-0/). Code: MIT.
