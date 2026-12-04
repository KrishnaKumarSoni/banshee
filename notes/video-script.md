# Banshee video: narration script (v2)

Length: 2:56. 24 narration lines, 153 seconds of speech. Voice: Sarvam Bulbul v3, speaker "advait" (male, Indian English), pace 1.0. Footage recorded from the live app at https://banshee.ky-data.workers.dev at 1920x1080 through a Chrome DevTools screencast (JPEG quality 92, encoded at CRF 14). The app's own sound was captured inside the page with Chrome muted, and plays under the narration. Edited in Remotion 4 (camera zooms, highlight rings, captions, crossfades) and rendered at 1080p30.

The same captions ship as `banshee-demo.srt` for YouTube.

Records used, all checked on the engine at HEAD (see entry 42 of the usage log):

- `a279l` (false alarm): "Alarm can wait", the fingertip pulse is the proof at about 101 beats a minute.
- `a185l` (true asystole): "Alarm stays on", silent-witness veto (a working ECG lead sees no beat for 5.2 s).
- `a776s` (true asystole, held-out test): noise on ABP; the naive filter suppresses, Banshee keeps the alarm on.
- Horde, seed 13, 1,000 attacks: 0 true alarms silenced, 2 Property 2 counterexamples (a661l, a606s) shown as cards.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00 | A monitor trace flatlines; "HEART STOPPED, ASYSTOLE" flashes. | In intensive care, the heart stopped alarm goes off all the time. |
| 0:04 | 122 dots, one per alarm in the dataset. 100 turn grey (false), 22 stay red (real arrests). Counter: 100 of 122. | In this real hospital dataset, experts judged a hundred of the hundred and twenty two alarms false. |
| 0:12 | The grey dots dim. "Alarm fatigue", then "...and real emergencies get missed"; the red dots fade to outlines. | So nurses learn to tune it out. That is alarm fatigue, and it is how real emergencies get missed. |
| 0:19 | Title: BANSHEE wordmark and tagline. | Meet Banshee. Before it lets an alarm wait, it demands proof that the heart is still beating. |
| 0:25 | Default screen, recording `a279l` card, zoom in; click "Check this alarm". | This is a real recording from an intensive care unit. The thirty seconds before the alarm, replayed fast. |
| 0:33 | Replay at 6x; zoom on the ECG dropping out; "Heart stopped" fires. | The heart signal drops out, so the monitor thinks the heart has stopped. |
| 0:38 | Sensors questioned; zoom on "Steady pulse, 101 beats a minute"; verdict; ring around the fingertip pulse card. | Banshee questions every other sensor. The fingertip pulse is still beating, steady, at about a hundred a minute. That is the alibi. |
| 0:48 | Zoom on "Alarm can wait", then on "Analysed in your browser in 75 ms". | Verdict: the alarm can wait. Computed live, right here in the browser, in milliseconds. |
| 0:55 | Zoom on "Try to fool Banshee"; click "Unplug a sensor"; the verdict flips to "Alarm stays on". | But what if the alibi is lying? Let us try to fool it. Unplug the fingertip sensor. No proof, so the alarm comes straight back. |
| 1:04 | Reset, "Fake a heartbeat"; ring on "too regular to be a real heart". | Now forge a heartbeat instead. Too perfect to be human. Rejected. The alarm stays on. |
| 1:12 | "What did the experts say?" panel, zoomed. | Only now do we look at the experts' answer. They agree. The heart was beating. |
| 1:18 | The recording picker; `a185l` loads; "Check this alarm". | Now, a real cardiac arrest. Pick it from the list. The answers are never shown. |
| 1:25 | Replay at 1.5x, then "Alarm stays on" zoomed. | The heart signal goes quiet, and a working sensor sees no heartbeat. Banshee screams. |
| 1:35 | Expert Mode, Possession Lab: search `a776s`, ABP, noise. Red banner; rings on the naive filter's SUPPRESS and Banshee's RETAIN. | Expert mode. In the Possession Lab, we corrupt one sensor on purpose. Here, noise on the blood pressure line, during a real arrest. A naive filter is fooled, and silences the alarm. Banshee keeps screaming. |
| 1:49 | Verification Grid; rings on Banshee test "0 of 7 true alarms missed" and the naive filter's "3 of 7". | Across all hundred and twenty two alarms, clean and attacked, on held out test data, Banshee missed zero of seven real arrests. The naive filter missed three. |
| 2:01 | Horde: 1,000 attacks, the run sped up; ring on "True alarms silenced 0", then on the two counterexample cards. | Then we unleash the Horde. A thousand random attacks, live in the browser. Real arrests silenced: zero. It did find two fake alibis on false alarms, and it shows them honestly, as cards you can replay. |
| 2:17 | The three spec cards (16/16/15, 14/12/15, 21/10/9), totals 51 and 38, then spec, code, property tests (569 tests, 15 property-test files). | We built Banshee with Kiro. Three specs came first: fifty one requirements, and thirty eight correctness properties. Then the code. Then the property tests. |
| 2:27 | `.kiro/steering/safety.md`: "When in doubt, scream." | Steering carried one rule into every session. When in doubt, scream. |
| 2:32 | `.kiro/hooks/banshee-safety-gate.json`: PostTaskExec, shell command, 0 credits; "Safety gate passed: engine tests green; 0 of 22 true alarms suppressed." | A hook re-runs the safety checks after every task, for zero credits. |
| 2:37 | Four session lanes in parallel; the engine lane flags the a653l counterexample (jittered ghost pulse); the superposition check card. | And with four sessions running in parallel, Kiro found an attack our own benchmark missed, a jittered fake pulse, and built the check that stops it. |
| 2:47 | End card: URL, repo, "Research prototype, not a medical device", data credit. | Banshee. Try it live at banshee dot k y data dot workers dot dev. A research prototype, not a medical device. |
