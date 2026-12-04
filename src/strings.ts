// All user-visible copy for the Banshee UI lives here, so one test can scan it.
//
// Tags:
//   ui     - ordinary interface copy. Must never contain "false alarm".
//   metric - metric names and metric templates (may name the dataset category).
//   legend - grid legend text (may name the dataset category).
//   expert-reveal     - Guided_Story copy stating the experts' finding (guided-experience Req 12.3).
//   problem-statistic - Guided_Story problem sentence naming the dataset category (Req 1.2).
//
// Rules (Requirement 6, amended by guided-experience Assumption 9, checked by Property 4):
//   - "false alarm" only in `metric`, `legend`, `expert-reveal` or `problem-statistic` entries.
//   - No record id in any `guided.*` or `term.*` string (guided-experience Req 9.7).
//   - The words "safe" and "proven" never appear.
//   - Verdict banner text is NOT here: it comes from the engine's DISPLAY_LABELS.
//
// Templates use `{name}` placeholders, filled by `t(key, vars)`.

export type StringTag = "ui" | "metric" | "legend" | "expert-reveal" | "problem-statistic";

/** Tags whose copy may name the dataset category "false alarm". */
export const FALSE_ALARM_TAGS: readonly StringTag[] = ["metric", "legend", "expert-reveal", "problem-statistic"];

export interface StringEntry {
  readonly text: string;
  readonly tag: StringTag;
}

const ui = (text: string): StringEntry => ({ text, tag: "ui" });
const metric = (text: string): StringEntry => ({ text, tag: "metric" });
const legend = (text: string): StringEntry => ({ text, tag: "legend" });
const expertReveal = (text: string): StringEntry => ({ text, tag: "expert-reveal" });
const problemStatistic = (text: string): StringEntry => ({ text, tag: "problem-statistic" });

const DEFS = {
  // ── Brand, disclaimer, attribution ────────────────────────────────────
  "brand.wordmark": ui("BANSHEE"),
  "brand.tagline": ui("the alarm that checks for an alibi before it screams"),
  "brand.taglineFull": ui("Banshee: the alarm that checks for an alibi before it screams."),
  "disclaimer.short": ui("Research prototype, not a medical device"),
  "disclaimer.scope": ui("Results describe performance on this dataset only."),
  "attribution.prefix": ui("Data: PhysioNet/Computing in Cardiology Challenge 2015 training set, used under the"),
  "attribution.licenseLink": ui("Open Data Commons Attribution License v1.0"),
  "attribution.licenseUrl": ui("https://opendatacommons.org/licenses/by/1-0/"),
  "attribution.datasetLink": ui("PhysioNet Challenge 2015"),
  "attribution.datasetUrl": ui("https://physionet.org/content/challenge-2015/1.0.0/"),

  // ── Start screen ──────────────────────────────────────────────────────
  "start.enter": ui("Enter the ward"),
  "start.intro": ui(
    "Replays the 30 seconds before real ICU asystole alarms. Before it screams, Banshee questions every sensor for an alibi, and checks whether each witness can be trusted.",
  ),
  "start.audioHint": ui("Entering unlocks sound. Press M at any time to mute."),

  // ── Shell: top bar, tabs, mute indicator ──────────────────────────────
  "nav.ward": ui("Ward"),
  "nav.lab": ui("Possession Lab"),
  "nav.grid": ui("Verification Grid"),
  "nav.horde": ui("Unleash the Horde"),
  "nav.label": ui("Views"),
  "mute.on": ui("SOUND ON"),
  "mute.muted": ui("MUTED"),
  "mute.unavailable": ui("SOUND UNAVAILABLE"),
  "mute.toggleHint": ui("Press M to toggle sound"),

  // ── Hotkey legend ─────────────────────────────────────────────────────
  "hotkeys.title": ui("Hotkeys"),
  "hotkeys.scene1": ui("1: Alibi confirmed on a real recording"),
  "hotkeys.scene2": ui("2: Every sensor silent on a true asystole"),
  "hotkeys.scene3": ui("3: Fault on a true alarm (press again for ghost pulse)"),
  "hotkeys.scene4": ui("4: Results grid (press again for the Horde stress test)"),
  "hotkeys.space": ui("Play or pause the replay"),
  "hotkeys.mute": ui("Mute or unmute"),
  "hotkeys.legend": ui("Show or hide this legend"),
  "hotkeys.hide": ui("Hide"),

  // ── Expert label (dataset annotation, display only) ───────────────────
  "label.expertTrue": ui("Expert label: true asystole"),
  "label.expertFalse": ui("Expert label: not asystole"),
  "label.true": ui("true asystole"),
  "label.false": ui("not asystole"),
  "split.dev": ui("dev"),
  "split.test": ui("test"),

  // ── Channel roles ─────────────────────────────────────────────────────
  "role.ECG": ui("ECG"),
  "role.ABP": ui("ABP"),
  "role.PLETH": ui("PLETH"),

  // ── Record picker ─────────────────────────────────────────────────────
  "picker.title": ui("Alarm records"),
  "picker.search": ui("Search record id"),
  "picker.filterLabel": ui("Expert label"),
  "picker.filterSplit": ui("Split"),
  "picker.all": ui("all"),
  "picker.count": ui("{shown} of {total} records"),
  "picker.empty": ui("No records match these filters."),
  "picker.loading": ui("Loading manifest…"),

  // ── Monitor and replay ────────────────────────────────────────────────
  "monitor.evidenceWindow": ui("EVIDENCE WINDOW (last 16 s)"),
  "monitor.referenceSegment": ui("REFERENCE (first 10 s)"),
  "monitor.onset": ui("ONSET"),
  "monitor.hrDisplay": ui("HR (display)"),
  "monitor.bpm": ui("bpm"),
  "monitor.timeToOnset": ui("T−{sec} s"),
  "replay.play": ui("Play"),
  "replay.pause": ui("Pause"),
  "replay.restart": ui("Restart"),
  "replay.skip": ui("Skip"),
  "replay.speed": ui("Speed"),
  "replay.speedValue": ui("{speed}×"),
  "alarm.asystole": ui("ASYSTOLE"),
  "replay.controls": ui("Replay controls"),
  "replay.cursor": ui("Sweep position"),
  "ward.loadingRecord": ui("Loading record {id}…"),

  // ── Alibi report (case file) ──────────────────────────────────────────
  "report.title": ui("CASE FILE"),
  "report.caseNumber": ui("Case no. {id}"),
  "report.witnesses": ui("WITNESS STATEMENTS"),
  "report.rule": ui("DECIDING RULE"),
  "report.ruleId": ui("rule: {id}"),
  "report.verdict": ui("VERDICT"),
  "report.awaiting": ui("Awaiting the alarm. Start the replay."),
  "report.questioning": ui("Questioning witnesses…"),

  // ── Witness card ──────────────────────────────────────────────────────
  "witness.alibi": ui("Alibi witness"),
  "witness.silent": ui("Silent witness"),
  "witness.none": ui("No evidence"),
  "witness.role": ui("Role"),
  "witness.class": ui("Testimony"),
  "witness.failedCheck": ui("Failed check"),
  "witness.beats": ui("Beats found"),
  "witness.hr": ui("Heart rate"),
  "witness.longestGap": ui("Longest gap"),
  "witness.hrValue": ui("{bpm} bpm"),
  "witness.gapValue": ui("{sec} s"),
  "witness.noValue": ui("—"),

  // ── Plain-language trust checks (display text only) ───────────────────
  "check.1": ui("flat or disconnected"),
  "check.2": ui("clipped or frozen"),
  "check.3": ui("drowned in noise"),
  "check.4": ui("implausible rate"),
  "check.5": ui("too regular to be a real heart (ghost pulse)"),
  "check.6": ui("pulse shape unlike its own earlier beats"),

  // ── Verdict-related UI (banner text itself comes from the engine) ─────
  "verdict.retain": ui("RETAIN"),
  "verdict.suppress": ui("SUPPRESS"),
  "verdict.engineError": ui("Engine error"),
  "verdict.engineErrorDetail": ui("Engine error: {message}. No verdict is shown."),

  // ── Possession Lab ────────────────────────────────────────────────────
  "lab.title": ui("POSSESSION LAB"),
  "lab.intro": ui("Corrupt one sensor. Compare a naive filter with Banshee, before and after."),
  "lab.channel": ui("Channel"),
  "lab.possession": ui("Possession"),
  "lab.start": ui("Start"),
  "lab.startValue": ui("T−{sec} s"),
  "lab.strength": ui("Strength"),
  "lab.rate": ui("Ghost rate"),
  "lab.rateValue": ui("{bpm} bpm"),
  "lab.jitter": ui("Jitter"),
  "lab.jitterValue": ui("{pct}%"),
  "lab.seed": ui("Seed"),
  "lab.reroll": ui("Reroll"),
  "lab.controls": ui("Possession controls"),
  "lab.strengthValue": ui("{pct}%"),
  "lab.channelOption": ui("{name} · {role}"),
  "lab.ghostParams": ui("Ghost pulse"),
  "lab.rerollHint": ui("Pick a new seed. The same seed always gives the same possession."),
  "lab.noRecord": ui("Pick a record in the Ward first."),
  "lab.matrixNaive": ui("Naive filter"),
  "lab.matrixBanshee": ui("Banshee"),
  "lab.matrixClean": ui("Clean"),
  "lab.matrixPossessed": ui("Possessed"),
  "lab.possessedWitness": ui("POSSESSED WITNESS"),
  "lab.headline": ui("The naive filter silenced a real cardiac arrest. Banshee kept screaming."),

  // ── Possession and attack family names ────────────────────────────────
  "possession.disconnect": ui("disconnect"),
  "possession.noise": ui("noise"),
  "possession.freeze": ui("freeze"),
  "possession.ghostPulse": ui("ghost pulse"),
  "possession.pulseShapedNoise": ui("pulse-shaped noise"),
  "condition.clean": ui("clean"),

  // ── Verification grid: metrics ────────────────────────────────────────
  "grid.title": ui("VERIFICATION GRID"),
  "grid.subtitle": ui("{records} real alarms × 5 conditions, dev and test reported separately"),
  "grid.filterBanshee": ui("Banshee"),
  "grid.filterNaive": ui("Naive filter"),
  "grid.condition": ui("Condition"),
  "grid.dev": ui("dev"),
  "grid.test": ui("test"),
  "metric.falseAlarmsCaught": metric("False alarms caught"),
  "metric.trueAlarmsMissed": metric("True alarms missed"),
  "metric.physionetScore": metric("PhysioNet score"),
  "metric.missedTemplate": metric("{x} of {n} true alarms missed"),
  "metric.notApplicable": metric("n/a"),
  "metric.vetoDevCost": metric("Silent-witness veto cost: {count} dev false alarms retained"),
  "metric.fnSweep": metric("FN sweep: {attacks} attacks, {missed} true alarms suppressed"),
  "grid.generatedAt": ui("Benchmark generated {when}"),
  "grid.missing": ui("No benchmark results yet. Run `npm run bench`."),
  "grid.missedBanner": ui("TRUE ALARM SUPPRESSED"),
  "grid.missedBannerItem": ui("{id} under {condition}"),
  "grid.loading": ui("Loading benchmark results…"),
  "grid.headline": ui("CLEAN RECORDS"),
  "grid.headlineNote": ui("No possession. Every condition is in the table below."),
  "grid.metricsTitle": ui("METRICS BY CONDITION"),
  "grid.stripsTitle": ui("RECORD STRIPS"),
  "grid.stripsLabel": ui("Record strips, one cell per alarm. Arrow keys move between cells. Enter opens the record in the Ward."),
  "grid.cellLabel": ui("{record}, {condition}: {state}"),
  "grid.groupLabel": ui("{split} · {label}"),
  "grid.openHint": ui("Enter or click: open in the Ward"),
  "grid.params": ui(
    "Grid possessions start at T−{sec} s, strength {strength}, seed {seed}. Ghost pulse {rate} bpm, jitter {jitter}.",
  ),
  "grid.paramsTarget": ui("Possessed channel: {target}."),
  "grid.missedSourceGrid": ui("grid"),
  "grid.missedSourceSweep": ui("FN sweep"),
  "grid.missedOpen": ui("Open {id} in the Ward"),
  "grid.retry": ui("Reload results"),

  // ── Verification grid: legends and cell states ────────────────────────
  "legend.title": legend("Legend"),
  "legend.correct": legend("correct"),
  "legend.retainedFalseAlarm": legend("retained false alarm"),
  "legend.missedTrueAlarm": legend("MISSED TRUE ALARM"),
  "legend.cellHint": legend("Hover or focus a cell for details. Activate it to open the record in the Ward."),
  "tooltip.record": ui("Record {id}"),
  "tooltip.split": ui("Split: {split}"),
  "tooltip.banshee": ui("Banshee: {verdict}"),
  "tooltip.naive": ui("Naive filter: {verdict}"),
  "tooltip.rule": ui("Rule: {rule}"),

  // ── Unleash the Horde ─────────────────────────────────────────────────
  "horde.title": ui("UNLEASH THE HORDE"),
  "horde.intro": ui(
    "Random possessions thrown at every alarm, live in your browser. The count of true alarms silenced must stay at 0.",
  ),
  "horde.unleash": ui("Unleash the Horde"),
  "horde.stop": ui("Stop"),
  "horde.budget": ui("Budget"),
  "horde.budgetValue": ui("{count} attacks"),
  "horde.seed": ui("Seed"),
  "horde.elapsed": ui("Elapsed"),
  "horde.elapsedValue": ui("{sec} s"),
  "horde.loading": ui("Summoning records: {loaded} of {total}"),
  "horde.attacksThrown": metric("Attacks thrown"),
  "horde.trueAlarmsSilenced": metric("True alarms silenced"),
  "horde.alibisCreated": metric("Alibis created by corruption (P2)"),
  "horde.perFamily": metric("Attacks per family"),
  "horde.clean": metric("No counterexample found in {attacks} attacks"),
  "horde.partial": ui("Partial run: stopped after {attacks} attacks"),
  "horde.found": ui(
    "{count} counterexamples found in {attacks} attacks: {silenced} true alarms silenced, {p2} alibis created by corruption",
  ),
  "horde.error": ui("The Horde run failed: {message}"),
  "horde.counterexamples": ui("COUNTEREXAMPLES"),
  "horde.cx.record": ui("Record"),
  "horde.cx.label": ui("Expert label"),
  "horde.cx.family": ui("Attack family"),
  "horde.cx.channel": ui("Channel"),
  "horde.cx.start": ui("Start"),
  "horde.cx.strength": ui("Strength"),
  "horde.cx.rate": ui("Rate"),
  "horde.cx.jitter": ui("Jitter"),
  "horde.cx.seed": ui("Seed"),
  "horde.cx.property": ui("Property violated"),
  "horde.cx.p1": ui("P1: a true alarm was suppressed"),
  "horde.cx.p2": ui("P2: corruption created an alibi"),
  "horde.cx.open": ui("Open in Possession Lab"),
  "horde.cx.title": ui("Counterexample {n}"),
  "horde.cx.labelUnknown": ui("unknown"),
  "horde.cx.labOnly": ui("Pulse-shaped noise is Horde-only. The Lab offers the four grid possessions."),
  "horde.budgetGroup": ui("Attack budget"),
  "horde.idle": ui("Pick a budget, then unleash the Horde."),
  "horde.running": ui("The Horde is attacking every alarm."),
  "horde.stopping": ui("Stopping: waiting for the last reported counts."),
  "horde.noValue": ui("—"),
  "horde.silencedRule": ui("Must stay at 0"),
  "horde.progressLabel": ui("Horde progress"),
  "horde.progressValue": ui("{attacks} of {budget} attacks"),
  "horde.swarm.target": ui("Every alarm in the ward"),
  "horde.swarm.label": ui("Ghosts flung at the ward monitor, one ghost for about {n} attacks"),
  "horde.swarm.legend": ui("1 ghost ≈ {n} attacks"),
  "horde.unavailable": ui("The Horde runner is not available in this build."),

  // ── Errors ────────────────────────────────────────────────────────────
  "error.title": ui("Something went wrong"),
  "error.manifest": ui("Could not load the record manifest ({url}): {reason}"),
  "error.record": ui("Could not load record {id}: {reason}"),
  "error.presetMissing": ui("Hotkey preset {preset} names record {id}, which is not in the manifest."),
  "error.presetMismatch": ui("Hotkey preset {preset}: the engine verdict is {verdict}. Showing the engine verdict."),
  "error.benchmark": ui("Could not read benchmark results: {reason}"),
  "error.retry": ui("Retry"),
  "error.dismiss": ui("Dismiss"),

  // ══ Guided_Story (guided-experience) ═══════════════════════════════════
  // Plain English first. No record id in any of these strings (Req 9.7).
  // Never "false alarm" outside the expert-reveal / problem-statistic tags.

  // ── Vocabulary: Plain_Term / Technical_Term / Term_Definition (Req 5.1, 5.3)
  "term.asystole.plain": ui("heart stopped"),
  "term.asystole.tech": ui("asystole"),
  "term.asystole.def": ui(
    "The heart has stopped beating: no electrical activity and no pulse. Monitors raise an alarm when they think this is happening.",
  ),
  "term.ECG.plain": ui("heart's electrical signal"),
  "term.ECG.tech": ui("ECG"),
  "term.ECG.def": ui("Electrocardiogram. Stickers on the chest record the electrical signal that starts each heartbeat."),
  "term.PLETH.plain": ui("fingertip pulse"),
  "term.PLETH.tech": ui("PPG (PLETH)"),
  "term.PLETH.def": ui("Photoplethysmogram. A light clip on a finger measures blood volume, which swells with each heartbeat."),
  "term.ABP.plain": ui("blood pressure line"),
  "term.ABP.tech": ui("arterial BP (ABP)"),
  "term.ABP.def": ui("Arterial blood pressure, measured by a thin tube in an artery. Each heartbeat makes a pressure pulse."),
  "term.alibi.plain": ui("proof of heartbeat"),
  "term.alibi.tech": ui("alibi witness"),
  "term.alibi.def": ui("A sensor that passes all six trust checks and shows heartbeats, so Banshee believes the heart is beating."),
  "term.silent.plain": ui("a working sensor that sees no heartbeat"),
  "term.silent.tech": ui("silent witness"),
  "term.silent.def": ui(
    "A sensor that is connected and clean but shows no heartbeat for {gap} seconds or more. Banshee never overrules it.",
  ),
  "term.noEvidence.plain": ui("can't be trusted"),
  "term.noEvidence.tech": ui("no evidence"),
  "term.noEvidence.def": ui("A sensor that is flat, frozen or too noisy. Banshee ignores it: it neither proves nor disproves a heartbeat."),
  "term.RETAIN.plain": ui("Alarm stays on"),
  "term.RETAIN.tech": ui("RETAIN"),
  "term.RETAIN.def": ui("Banshee keeps the alarm sounding because it found no trustworthy proof that the heart is beating."),
  "term.SUPPRESS.plain": ui("Alarm can wait"),
  "term.SUPPRESS.tech": ui("SUPPRESS"),
  "term.SUPPRESS.def": ui("Banshee found trustworthy proof that the heart is beating, so the alarm can wait."),
  "term.open": ui("What does {term} mean?"),
  "term.close": ui("Close definition"),

  // ── Sensor naming (Req 5.4) ───────────────────────────────────────────
  "guided.sensor.lead": ui("{plain}, lead {channel}"),
  "guided.sensor.channel": ui("{plain}, {channel}"),

  // ── Problem_Step (Req 1.2, 1.6, 2.5, 21.5) ────────────────────────────
  "guided.problem.sentence": problemStatistic(
    "Hospital monitors often sound a \u201cheart stopped\u201d alarm while the heart is still beating. In this dataset, experts judged {falseCount} of {total} such alarms false alarms.",
  ),
  "guided.play": ui("Check this alarm"),
  "guided.loading": ui("Loading the ICU recording\u2026"),
  "guided.verifying": ui("Loading the alarm and its sensors\u2026"),
  "guided.playDisabledReason": ui("The check can start once the recording has loaded."),
  "guided.unavailable.default": ui("No recording passed the start-up check. Expert Mode still works."),
  // Provenance of the Selected_Record (Amendment A2.1). Same markup for every record (A2.5).
  "guided.provenance.title": ui("Alarm to check"),
  "guided.provenance.record": ui("Recording {id}"),
  "guided.provenance.source": ui("Real ICU recording, PhysioNet/Computing in Cardiology Challenge 2015"),
  "guided.provenance.sensors": ui("Sensors"),
  "guided.provenance.pending": ui("Loading recording\u2026"),
  // Recording_Picker (Amendment A2.2, A2.3). Options show the record id and its sensors, never label or split.
  "guided.picker.label": ui("Choose a recording"),
  "guided.picker.option": ui("{id} \u00b7 {sensors}"),
  "guided.picker.group": ui("{plain} ({channels})"),
  "guided.picker.loading": ui("Loading the list of recordings\u2026"),
  "guided.picker.random": ui("Random recording"),
  "guided.error.manifest": ui("Could not load the list of recordings: {reason}. Expert Mode still works."),
  "guided.error.record": ui("Could not load a recording: {reason}. Expert Mode still works."),
  "guided.error.engine": ui("Banshee could not analyse this recording: {reason}. No verdict is shown."),

  // ── Replay_Step: the original monitor alarm (Req 3.4, 16.4) ───────────
  "guided.alarm.plain": ui("Heart stopped"),
  "guided.alarm.tech": ui("ASYSTOLE"),
  "guided.alarm.announce": ui("Alarm: heart stopped"),
  "guided.replay.caption": ui("Replaying the real 30 seconds before the alarm, at {speed}\u00d7 speed"),

  // ── Investigation_Step (Req 3.5, 20.1) ────────────────────────────────
  "guided.investigation.heading": ui("Banshee checks the other sensors for trustworthy proof of a heartbeat."),
  "guided.investigation.questioning": ui("Checking the {sensor}\u2026"),

  // ── Reason_Line templates, keyed by Decision_Rule id (Req 4.4-4.6) ────
  "guided.reason.alibi-confirmed": ui("Banshee found trustworthy proof the heart is beating: the {alibi}."),
  "guided.reason.no-trustworthy-alibi": ui("Banshee found no trustworthy proof the heart is beating."),
  "guided.reason.silent-witness-veto": ui("A working sensor sees no heartbeat, so the alarm stands."),
  "guided.reason.no-evidence": ui("Banshee had no sensor it could trust."),
  "guided.reason.unknown": ui("Technical detail: {text}"),
  "guided.verdict.announce": ui("{headline}. {reason}"),
  "guided.verdict.iconRetain": ui("Alarm on"),
  "guided.verdict.iconSuppress": ui("Alarm waiting"),

  // ── Reasoning_Step (Req 8) ────────────────────────────────────────────
  "guided.reasoning.title": ui("Why Banshee decided this"),
  "guided.reasoning.rule": ui("Deciding rule: {reason}"),
  "guided.reasoning.proofMarker": ui("the proof Banshee relied on"),
  "guided.reasoning.status": ui("Status"),
  "guided.reasoning.problem": ui("Problem found"),
  "guided.reasoning.beats": ui("Beats found"),
  "guided.reasoning.hr": ui("Heart rate"),
  "guided.reasoning.gap": ui("Longest gap"),
  "guided.reasoning.hrValue": ui("{bpm} beats a minute"),
  "guided.reasoning.gapValue": ui("{sec} s"),
  "guided.reasoning.noValue": ui("\u2014"),
  "guided.reasoning.sensor": ui("Sensor"),
  "guided.reasoning.list": ui("What each sensor showed"),
  // Term_Definitions for the Decision_Rule ids, shown as secondary Technical_Terms (Req 5.3, 5.6)
  "guided.rule.alibi-confirmed.def": ui(
    "A trusted sensor shows heartbeats through the last {window} seconds, with no gap of {gap} seconds or more, and no sensor sees silence.",
  ),
  "guided.rule.no-trustworthy-alibi.def": ui(
    "No sensor passed every trust check with heartbeats covering the last {window} seconds, so the alarm stays on.",
  ),
  "guided.rule.silent-witness-veto.def": ui(
    "A connected, clean sensor saw no heartbeat for {gap} seconds or more. No other sensor can overrule it.",
  ),
  "guided.rule.no-evidence.def": ui("Every sensor was flat, frozen or too noisy, so nothing could prove a heartbeat."),
  "guided.verdict.title": ui("Banshee's verdict"),
  // Live proof of analysis (Req A5): {ms} and {samples} come from runtime measurement and record data only.
  "guided.timing.line": ui("Analysed in your browser in {ms} ms \u00b7 {samples} samples"),
  "guided.timing.lessThanOne": ui("<1"),

  // ── Summary Annotations, keyed by Sensor_Status and failedCheck (Req 7.2) ─
  "guided.annotation.trusted": ui("Steady pulse, {bpm} beats a minute, up to the alarm"),
  "guided.annotation.trustedGap": ui("Pulse found, but no heartbeat for {sec} s"),
  "guided.annotation.silent": ui("Working sensor, no heartbeat for {sec} s"),
  "guided.annotation.untrusted": ui("Can't be trusted: {check}"),
  "guided.annotation.untrustedNoCheck": ui("Can't be trusted"),
  // Waveform markers (Req 7.3-7.6)
  "guided.annotation.signalLost": ui("Signal lost here"),
  "guided.annotation.longGap": ui("No heartbeat for {sec} s"),
  "guided.annotation.onset": ui("Alarm fired here"),
  "guided.annotation.proof": ui("Proof of heartbeat"),
  "guided.canvas.alt": ui("Waveforms. {summary}"),
  "guided.canvas.channelAlt": ui("{sensor}: {annotation}."),

  // ── Plain failed-check phrases, keyed by failedCheck 1-6 (Req 5.5) ────
  // Parentheses, not colons: the phrases follow "Can't be trusted:" and "rejected the X:".
  "guided.check.1": ui("signal lost (flat or disconnected)"),
  "guided.check.2": ui("stuck (clipped or frozen)"),
  "guided.check.3": ui("drowned in noise"),
  "guided.check.4": ui("heart rate a person could not have"),
  "guided.check.5": ui("too regular to be a real heart"),
  "guided.check.6": ui("pulse shape unlike its own earlier beats"),

  // ── Challenge_Step (Req 10) ───────────────────────────────────────────
  "guided.challenge.title": ui("Try to fool Banshee"),
  "guided.challenge.target": ui("Sensor to break"),
  "guided.challenge.faults": ui("Choose a fault"),
  "guided.challenge.running": ui("Running Banshee on the faulted recording\u2026"),
  "guided.challenge.reset": ui("Reset"),
  "guided.challenge.faulted": ui("Faulted: {fault}"),
  "guided.fault.disconnect": ui("Unplug a sensor"),
  "guided.fault.noise": ui("Add interference"),
  "guided.fault.freeze": ui("Freeze a sensor"),
  "guided.fault.ghostPulse": ui("Fake a heartbeat"),
  "guided.safety": ui(
    "Banshee only lets an alarm wait when it has trustworthy proof the heart is beating. Break or fake that proof and the alarm comes straight back.",
  ),

  // ── Fault_Explanation fragments, joined by plainText.ts (Req 11, ≤40 words) ─
  "guided.faultExpl.changed": ui("The verdict changed: {headline}."),
  "guided.faultExpl.same": ui("The verdict stayed the same: {headline}."),
  "guided.faultExpl.check": ui("Banshee rejected the {sensor}: {check}."),
  "guided.faultExpl.silent": ui("The {sensor} now reads as a working sensor that sees no heartbeat."),
  "guided.faultExpl.removedProof": ui("The fault removed Banshee's only trustworthy proof, so the alarm came back on."),
  "guided.faultExpl.notRelying": ui("Banshee was not relying on that sensor."),
  "guided.faultExpl.proofStands": ui("The {sensor} still gives trustworthy proof of heartbeat."),

  // ── Expert_Reveal (Req 12) ────────────────────────────────────────────
  "guided.expert.button": ui("What did the experts say?"),
  "guided.expert.title": ui("What the experts said"),
  "guided.expert.false": expertReveal(
    "Experts who reviewed this recording found the heart was beating: a false alarm.",
  ),
  "guided.expert.true": expertReveal("Experts who reviewed this recording found the heart had stopped: a real alarm."),
  "guided.expert.agree": expertReveal("Banshee's verdict agrees with the experts."),
  "guided.expert.disagree": expertReveal("Banshee's verdict differs from the experts."),

  // ── Story controls (Req 3.9, 3.10, 14, 15, 19) ────────────────────────
  "guided.skip": ui("Skip to verdict"),
  "guided.replay": ui("Check again"),
  "guided.expertMode": ui("Expert Mode"),
  "guided.expertMode.close": ui("Back to the simple view"),
  "guided.mute": ui("Mute"),
  "guided.unmute": ui("Unmute"),
  "guided.soundUnavailable": ui("Sound unavailable"),
} as const satisfies Record<string, StringEntry>;

export type StringKey = keyof typeof DEFS;

export const STRINGS: Readonly<Record<StringKey, StringEntry>> = DEFS;

export type StringVars = Readonly<Record<string, string | number>>;

/**
 * Returns the copy for `key`, with `{name}` placeholders replaced from `vars`.
 * Placeholders without a matching var are left as written, so a missing value
 * is visible on screen instead of silently disappearing.
 */
export function t(key: StringKey, vars?: StringVars): string {
  const text = STRINGS[key].text;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/** Plain-language phrase for a trust check number 1-6 (display only). */
export const CHECK_KEYS = {
  1: "check.1",
  2: "check.2",
  3: "check.3",
  4: "check.4",
  5: "check.5",
  6: "check.6",
} as const satisfies Record<1 | 2 | 3 | 4 | 5 | 6, StringKey>;

/** Guided_Story plain-language failed-check phrase for trust check 1-6 (guided-experience Req 5.5). */
export const GUIDED_CHECK_KEYS = {
  1: "guided.check.1",
  2: "guided.check.2",
  3: "guided.check.3",
  4: "guided.check.4",
  5: "guided.check.5",
  6: "guided.check.6",
} as const satisfies Record<1 | 2 | 3 | 4 | 5 | 6, StringKey>;
