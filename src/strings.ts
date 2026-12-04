// All user-visible copy for the Banshee UI lives here, so one test can scan it.
//
// Tags:
//   ui     - ordinary interface copy. Must never contain "false alarm".
//   metric - metric names and metric templates (may name the dataset category).
//   legend - grid legend text (may name the dataset category).
//
// Rules (Requirement 6, checked by Property 4):
//   - "false alarm" only in `metric` or `legend` entries.
//   - The words "safe" and "proven" never appear.
//   - Verdict banner text is NOT here: it comes from the engine's DISPLAY_LABELS.
//
// Templates use `{name}` placeholders, filled by `t(key, vars)`.

export type StringTag = "ui" | "metric" | "legend";

export interface StringEntry {
  readonly text: string;
  readonly tag: StringTag;
}

const ui = (text: string): StringEntry => ({ text, tag: "ui" });
const metric = (text: string): StringEntry => ({ text, tag: "metric" });
const legend = (text: string): StringEntry => ({ text, tag: "legend" });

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
  "hotkeys.scene1": ui("Scene 1: alibi confirmed"),
  "hotkeys.scene2": ui("Scene 2: true asystole"),
  "hotkeys.scene3": ui("Scene 3: possession (press again for ghost pulse)"),
  "hotkeys.scene4": ui("Scene 4: verification grid (press again for the Horde)"),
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
  "horde.error": ui("The Horde run failed: {message}"),
  "horde.counterexamples": ui("COUNTEREXAMPLES"),
  "horde.cx.record": ui("Record"),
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

  // ── Errors ────────────────────────────────────────────────────────────
  "error.title": ui("Something went wrong"),
  "error.manifest": ui("Could not load the record manifest ({url}): {reason}"),
  "error.record": ui("Could not load record {id}: {reason}"),
  "error.presetMissing": ui("Scene preset {preset} names record {id}, which is not in the manifest."),
  "error.presetMismatch": ui("Scene preset {preset}: the engine verdict is {verdict}. Showing the engine verdict."),
  "error.benchmark": ui("Could not read benchmark results: {reason}"),
  "error.retry": ui("Retry"),
  "error.dismiss": ui("Dismiss"),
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
