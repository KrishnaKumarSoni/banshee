# Banshee video: narration script

Total length: 2:49. Narration: 282 words over 154 seconds of spoken rows, at most 2.3 words per second in any row. Recorded from the live app at https://banshee.ky-data.workers.dev, 1920x1080, sound on, Chrome. Narration is read by a text-to-speech voice. Rows marked "(alarm sound)" or "(wail)" have no narration, so the app's own sound is heard.

Records used, checked by running the engine at HEAD:

- Default recording `a279l`: Banshee says "Alarm can wait" (rule `alibi-confirmed`). Both heart signal leads fail check 1 (signal lost). The fingertip pulse is the proof at about 101 beats per minute.
- Real cardiac arrest `a185l` (expert label: true asystole, dev split): Banshee says "Alarm stays on" (rule `silent-witness-veto`). Both heart signal leads are working but show gaps of 5.2 s and 5.3 s with no beat. The fingertip pulse is flat (check 1).
- Possession Lab `a776s` (true asystole, held-out test): with noise on ABP, the naive filter lets the alarm wait and Banshee keeps it on (`public/results/benchmark.json`, confirmed live at HEAD).

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00-0:08 | Default screen: the problem sentence, and the recording card for `a279l` with its sensors and "Real ICU recording, PhysioNet/Computing in Cardiology Challenge 2015". | Monitors often sound a heart stopped alarm while the heart still beats. Nurses learn to tune it out. |
| 0:08-0:12 | Cursor clicks "Check this alarm". | This is a real recording from intensive care. |
| 0:12-0:17 | Monitor replay at six times speed. The heart signal drops out and the heart rate falls to 0. The fingertip pulse keeps beating. | Thirty real seconds. Then the heart signal drops out. |
| 0:17-0:19 | The "heart stopped" alarm fires. | (alarm sound) |
| 0:19-0:27 | Banshee questions each sensor. Notes on the waveform: heart signal lost; fingertip pulse steady. | Banshee questions every sensor. The heart signal is lost. The fingertip pulse still beats. |
| 0:27-0:33 | Verdict "Alarm can wait", with the reason naming the fingertip pulse as proof. | Alarm can wait. Banshee found trustworthy proof the heart is beating. |
| 0:33-0:38 | The line "Analysed in your browser in N ms", with the samples analysed. | The engine ran live, in this browser, in milliseconds. |
| 0:38-0:44 | "Try to fool Banshee". Cursor picks the fingertip pulse, then "Unplug a sensor". | Now try to fool it. Unplug the sensor that is the proof. |
| 0:44-0:47 | The trace turns violet and goes flat. The verdict flips to "Alarm stays on". | (wail) |
| 0:47-0:52 | The fault explanation: the proof is gone. | The proof is gone, so the alarm comes back. |
| 0:52-0:57 | Cursor clicks "Reset", then "Fake a heartbeat" on the same sensor. A violet, perfectly even pulse appears. | Reset. Now fake a heartbeat instead. |
| 0:57-1:00 | The verdict is "Alarm stays on". | (wail) |
| 1:00-1:05 | The fault explanation names the failed check: too regular to be a real heart. | Too regular for a real heart. Alarm stays on. |
| 1:05-1:12 | Cursor clicks "What did the experts say?". The experts' label appears: the heart was beating. | Only now do we ask the experts. They agree. The heart was beating. |
| 1:12-1:19 | Cursor opens "Choose a recording" and picks `a185l`. The list shows record ids and sensors, no answers. | Pick any of the hundred and twenty two recordings. This one is a real cardiac arrest. |
| 1:19-1:24 | Cursor clicks "Check this alarm". The replay runs; the heart signal thins out and the fingertip pulse is flat. | Check this alarm. The sensors go quiet. |
| 1:24-1:28 | The "heart stopped" alarm fires, then the red edge glow and "Alarm stays on". | (alarm sound, then wail) |
| 1:28-1:34 | Reason: a working sensor sees no heartbeat, so the alarm stands. | A working sensor sees no heartbeat. Banshee screams. |
| 1:34-1:45 | Expert Mode, Possession Lab on `a776s`. Noise on the blood pressure line. Side by side: the naive filter says the alarm can wait; Banshee says the alarm stays on. | Expert Mode. The Possession Lab adds noise to the pressure line in a real arrest. A naive filter goes quiet. |
| 1:45-1:48 | The possessed trace glitches violet. Banshee's side stays red. | (wail) |
| 1:48-1:51 | Banshee's verdict "Alarm stays on" held on screen. | Banshee keeps the alarm on. |
| 1:51-2:01 | Verification Grid: 122 alarms by 5 conditions, the held-out test results highlighted: 0 of 7 true alarms missed, 14 of 30 false alarms let wait. | The grid runs every alarm, clean and attacked. On held out test alarms, Banshee missed zero of seven real arrests. |
| 2:01-2:12 | Unleash the Horde: choose 1,000 attacks; the counter climbs; the true alarms silenced counter stays at 0; counterexample cards appear if any are found. | The Horde throws a thousand random attacks, live in the browser. Any counterexample becomes a card you can open and replay. |
| 2:12-2:19 | The three specs in the repo, with a requirement beside the property test it became. | We built Banshee with Kiro. Specs turned safety rules into property tests. |
| 2:19-2:25 | `safety.md` with "When in doubt, scream" highlighted, then `design-quality.md`. | Steering carries the rules into every session. When in doubt, scream. |
| 2:25-2:31 | The safety-gate hook file, then its one-line pass message after a task. | A hook reruns the safety checks after every task. |
| 2:31-2:35 | Several Kiro sessions in terminals side by side. | Sessions ran in parallel, on separate files. |
| 2:35-2:40 | The build log entry on the jittered ghost pulse and the superposition check. | Kiro found a jittered fake pulse our benchmark missed. |
| 2:40-2:49 | Banshee wordmark, the URL banshee.ky-data.workers.dev, and "Research prototype, not a medical device". | Try it at banshee dot k y dash data dot workers dot dev. Research prototype, not a medical device. |
