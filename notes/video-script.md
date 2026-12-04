# Banshee demo video: narration script

Total length: 2:50. Narration: 290 words over 153 seconds of spoken rows, at most 2.3 words per second in any row. Narration is read by a text-to-speech voice. Rows marked "(alarm sound)" or "(wail)" have no narration, so the app's own sound is heard.

Recording setup: the live app at https://banshee.ky-data.workers.dev, 1920x1080, sound on. Scenes 1 to 4 use the guided story on its default case and the real cardiac arrest that follows it. Scene 5 uses Expert Mode.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00-0:08 | Guided story, first screen: the problem sentence and the "Play the alarm" button. | Monitors often sound a heart stopped alarm while the heart still beats. Nurses learn to tune it out. |
| 0:08-0:12 | Cursor clicks "Play the alarm". | This is a real alarm from intensive care. |
| 0:12-0:17 | Monitor replay, sped up: heart trace, fingertip pulse trace. The heart trace drops out and the heart rate falls to 0. | The monitor replays. Then the heart signal drops out. |
| 0:17-0:19 | The "heart stopped" alarm fires on the monitor. | (alarm sound) |
| 0:19-0:28 | Banshee questions each sensor in turn. Notes appear on each trace: the heart signal is lost; the fingertip pulse beats steadily. | Banshee questions every sensor. The heart signal is lost. But the fingertip pulse still beats steadily. |
| 0:28-0:35 | Verdict headline "Alarm can wait", with the reason line naming the fingertip pulse as proof. | Alarm can wait. Banshee found trustworthy proof the heart is beating. An alibi. |
| 0:35-0:42 | "Try to fool Banshee" panel. Cursor picks "Unplug a sensor" on the fingertip pulse, the sensor that is the proof. | Now try to fool Banshee. Unplug the sensor that is the proof. |
| 0:42-0:46 | The trace turns violet and goes flat. The verdict flips to "Alarm stays on". | (wail) |
| 0:46-0:52 | The fault explanation: the proof is gone, nothing else can be trusted. | The proof is gone, so the alarm comes straight back. |
| 0:52-0:58 | Cursor clicks "Reset", then "Fake a heartbeat" on the same sensor. A violet, perfectly even pulse appears. | Reset. Now fake a heartbeat on the same sensor. |
| 0:58-1:01 | The verdict stays "Alarm stays on". | (wail) |
| 1:01-1:05 | The fault explanation names the failed check: too regular to be a real heart. | Too regular for a real heart. Alarm stays on. |
| 1:05-1:12 | The expert reveal: what the experts concluded about this recording, shown only now, after the verdict. | Experts who reviewed this recording agree. The heart was beating. |
| 1:12-1:18 | Cursor clicks "Now watch a real cardiac arrest". The replay runs; every trace goes quiet. | Now a real cardiac arrest. Every sensor goes silent. |
| 1:18-1:23 | The "heart stopped" alarm fires, then the red edge glow and "Alarm stays on". | (alarm sound, then wail) |
| 1:23-1:30 | Reason line: a working sensor sees no heartbeat, so the alarm stands. | No sensor offers proof. A working sensor sees no heartbeat. Banshee screams. |
| 1:30-1:42 | Expert Mode, Possession Lab on a real arrest. Noise is added to the pressure line. Side by side: the naive filter says the alarm can wait; Banshee says the alarm stays on. | The Possession Lab corrupts one sensor in a real arrest. Noise on the pressure line fools a naive filter. Banshee keeps screaming. |
| 1:42-1:45 | The possessed trace glitches violet. | (wail) |
| 1:45-1:55 | Verification Grid: 122 alarms by 5 conditions, the held-out test column highlighted, 0 of 7 true alarms missed, PhysioNet score. | The verification grid runs every alarm, clean and possessed. On held-out test alarms in this dataset, Banshee missed zero of seven real arrests. |
| 1:55-2:05 | Unleash the Horde: the attack counter climbs; the "true alarms silenced" counter stays at 0. | Unleash the Horde throws random attacks at every alarm, live in the browser. The count of real arrests silenced must stay at zero. |
| 2:05-2:14 | The three specs in the repo: engine, expert ward, guided story. A requirement next to the property test it became. | We built Banshee with Kiro. Three specs turned the safety rules into property tests before any code existed. |
| 2:14-2:22 | The safety steering file, with "When in doubt, scream" highlighted. | Steering files put one rule in every session. When in doubt, scream. |
| 2:22-2:31 | The safety-gate hook file, then its one-line pass message after a task. | A safety gate hook reruns the engine tests and the real arrest check after every task, at no credit cost. |
| 2:31-2:40 | Several Kiro sessions in terminals side by side, then the build log. | Kiro sessions ran in parallel, each owning its own files. Kiro's design review changed our safety rules. |
| 2:40-2:50 | Banshee wordmark, the URL banshee.ky-data.workers.dev, and the disclaimer "Research prototype, not a medical device". | Try it at banshee dot k y dash data dot workers dot dev. A research prototype, not a medical device. |
