// Every numeric constant and threshold the engine uses (Req 5.10).
//
// SPEC holds values fixed by safety.md and the requirements. They are not tunable.
// THRESHOLDS holds initial values from the design's threshold table. Each one is
// tagged tunedOn: "dev": it may only ever be tuned on dev records, never on test.

/** Fixed by the spec. Changing these changes the safety rules, not the tuning. */
export const SPEC = Object.freeze({
  /** Onset = end of the Processed_Record, in seconds from record start. */
  ONSET_SEC: 30.0,
  /** Sample rate of every Processed_Record channel. */
  FS_HZ: 125,
  /** Samples per channel: 125 Hz x 30 s. */
  SAMPLES_PER_CHANNEL: 3750,
  /** Evidence_Window [14.0, 30.0): the last 16.0 s before Onset. */
  EVIDENCE_WINDOW_START_SEC: 14.0,
  EVIDENCE_WINDOW_END_SEC: 30.0,
  EVIDENCE_WINDOW_SEC: 16.0,
  /** Reference_Segment [0.0, 10.0): the first 10 s of the record. */
  REFERENCE_START_SEC: 0.0,
  REFERENCE_END_SEC: 10.0,
  /** Minimum beats in the Reference_Segment for a channel to be an alibi witness. */
  REFERENCE_MIN_BEATS: 5,
  /** Full_Coverage requires Longest_Gap < 4.0 s; Silent_Witness has Longest_Gap >= 4.0 s. */
  GAP_LIMIT_SEC: 4.0,
  /** Beat detector refractory period (200 bpm cap). */
  REFRACTORY_SEC: 0.3,
  /** Plausible heart rate range for trust check 4. */
  MIN_RATE_BPM: 30,
  MAX_RATE_BPM: 200,
  /** Ghost_Pulse jitter range (beat-to-beat interval variation). */
  GHOST_MAX_JITTER: 0.2,
});

export interface Threshold {
  value: number;
  unit: string;
  /** Tuning provenance: dev records only. Never test. */
  tunedOn: "dev";
  note: string;
}

const t = (value: number, unit: string, note: string): Threshold =>
  Object.freeze({ value, unit, tunedOn: "dev" as const, note });

/** Initial values from design.md. Tune on dev records only (Req 16.1). */
export const THRESHOLDS = Object.freeze({
  // Check 1: flat / disconnected
  FLAT_PTP_REL: t(0.01, "fraction of Reference_Segment peak-to-peak",
    "Evidence_Window peak-to-peak below this fraction of the reference fails check 1"),
  FLAT_PTP_ABS_ECG: t(0.05, "mV", "Absolute peak-to-peak floor for ECG"),
  FLAT_PTP_ABS_ABP: t(2.0, "mmHg", "Absolute peak-to-peak floor for ABP"),
  FLAT_PTP_ABS_PLETH: t(0.01, "NU", "Absolute peak-to-peak floor for PLETH"),

  // Check 2: clipped / frozen
  CLIP_FRAC: t(0.05, "fraction of samples",
    "At least this fraction of samples at a constant extreme fails check 2"),
  FREEZE_RUN_SEC: t(0.5, "s", "A run of identical samples this long (62 samples) fails check 2"),

  // Check 3: noise-dominated
  NOISE_RATIO: t(0.5, "energy ratio",
    "Out-of-band energy / total energy above this fails check 3"),
  NOISE_CUTOFF_PULSE_HZ: t(15, "Hz", "Pulse channels: energy above this counts as noise"),
  ECG_QRS_BAND_LOW_HZ: t(5, "Hz",
    "ECG QRS band lower edge. Not used by check 3: energy below 5 Hz is baseline wander and " +
    "T/P waves, which a connected asystolic lead legitimately shows (see trust.ts)"),
  ECG_QRS_BAND_HIGH_HZ: t(15, "Hz", "ECG QRS band upper edge"),
  NOISE_CUTOFF_ECG_HZ: t(15, "Hz", "ECG: energy above this (above the QRS band) counts as noise"),
  NOISE_FLOOR_REL: t(0.02, "fraction of Reference_Segment robust amplitude",
    "Check 3 fails only if high-frequency RMS is also at least this fraction of the channel's " +
    "reference amplitude: smaller noise cannot hide the channel's own beats"),
  AMP_PERCENTILE: t(0.01, "fraction",
    "Robust amplitude = value at (1 - p) quantile minus value at p quantile of a segment"),

  // Check 5: implausible beat-to-beat variation
  RR_MIN_COV: t(0.01, "coefficient of variation",
    "RR CoV below this is machine-perfect regularity (ghost pulse). Task 10.3 (dev): kept at 0.01. " +
    "Lowering it suppresses dev true alarm a653l (machine-regular ECG reference, likely pacing): FN at 0.006"),
  RR_MIN_SD_SEC: t(0.008, "s (1 sample at 125 Hz)",
    "RR standard deviation below this is machine-perfect regularity, at any rate. Task 10.3 (dev): " +
    "a jitter-0 ghost detected at 125 Hz has RR SD of at most 0.587 samples (0.0047 s) over 33,030 " +
    "cleanly detected dev ghosts at 30-200 bpm, but its CoV reaches 0.0121 at 175 bpm, above " +
    "RR_MIN_COV, so the CoV floor alone let it through at high rates. 1 sample is 1.7x the worst " +
    "ghost. Dev cost: 3 false alarms (a171l ABP, a363l PLETH, a599l PLETH; real RR SD 0.86-0.97 " +
    "samples) lose their alibi. 0.006 s would keep 2 of them at only 1.28x margin: not taken"),
  RR_MAX_COV: t(0.35, "coefficient of variation", "RR CoV above this is implausible"),
  AMP_MIN_COV: t(0.02, "coefficient of variation",
    "Beat-amplitude CoV (peak-to-trough per complete beat span) below this is machine-identical " +
    "(ghost pulse). Judged on the Evidence_Window and, through check 6, the Reference_Segment. " +
    "Task 11.3 (dev, scripts/diag-check5.ts): a jitter-0 ghost reaches at most 0.0093 (ECG), " +
    "0.0036 (PLETH), 0.0002 (ABP), so 0.02 rejects it with 2x margin independently of the RR " +
    "floors. Dev cost: 1 false alarm (a288s, only alibi ABP at 0.0129); 0.01 costs 0 but leaves " +
    "a 1.07x margin over the ECG jitter-0 ghost. Jittered ghosts that also fill the " +
    "Reference_Segment are rejected on every role at <= 100 bpm (ABP), <= 80 bpm (PLETH), " +
    "<= 170 bpm (ECG); faster ones overlap their neighbours' tails, which varies their amplitude " +
    "by up to 0.06-0.09 CoV. Rejecting all of them needs >= 0.07, costing 15 of 36 dev false " +
    "alarms caught: not taken (see scripts/tune-after-11.3.md)"),
  SHAPE_MIN_VAR: t(0.001, "mean over beats of 1 - r^2 against the segment's mean beat shape",
    "Morphology spread below this is machine-identical (ghost pulse). Task 11.3 (dev): the " +
    "lowest real dev alibi is 0.00116 (a556s ABP); a jitter-0 ghost reaches 0.0027 (ABP) and " +
    "0.0020 (PLETH), because beat shapes are not sub-sample aligned (identical 60 ms beats at " +
    "random sub-sample phases give about 0.001). So this floor is a secondary guard only: " +
    "AMP_MIN_COV does the work. 0.002 would cost no dev false alarm but rejects only 6% more " +
    "Onset-30 s ghosts at AMP_MIN_COV 0.02"),

  TEMPLATE_PRE_SEC: t(0.4, "s", "Superposition template (superpos.ts) starts this long before each beat"),
  TEMPLATE_POST_SEC: t(0.8, "s", "Superposition template ends this long after each beat"),
  TEMPLATE_SHIFT_SEC: t(0.08, "s", "Superposition fit may move each beat by up to this much per round"),
  TEMPLATE_MIN_SEP_SEC: t(0.2, "s", "Superposition fit keeps beat times at least this far apart"),
  TEMPLATE_ADD_GAIN: t(0.5, "fraction of one template copy's energy",
    "Superposition fit adds a beat where one copy removes at least this fraction of its own energy"),
  TEMPLATE_COARSE_PRE_SEC: t(0.1, "s", "Coarse superposition rounds: short template starts this long before each beat"),
  TEMPLATE_COARSE_POST_SEC: t(0.15, "s", "Coarse superposition rounds: short template ends this long after each beat"),
  TEMPLATE_COARSE_ROUNDS: t(3, "rounds", "Coarse (short-template) rounds before the full-template rounds"),
  TEMPLATE_ROUNDS: t(6, "rounds", "Superposition fit alternates template fit and beat-time refinement this many times"),
  TEMPLATE_SCORE_SKIP_SEC: t(0.8, "s",
    "Superposition residual is scored from this long after the segment start (tails of earlier beats)"),
  TEMPLATE_EARLY_EXIT_RESIDUAL: t(0.05, "residual energy / segment energy",
    "Speed only: the superposition fit stops after its first full-template round when the " +
    "residual is already above this (20x TEMPLATE_MIN_RESIDUAL); the channel passes. " +
    "Checked: identical verdicts and explanations on the 122 clean records, ghost tests unchanged"),
  TEMPLATE_MIN_RESIDUAL: t(0.0025, "residual energy / segment energy",
    "Check 5 fails when one repeated beat template, summed at the beat times with overlap " +
    "(superpos.ts), leaves less than this fraction of the segment's energy unexplained: " +
    "the channel is a copy of one waveform (ghost pulse). Judged on the Evidence_Window " +
    "and, through check 6, the Reference_Segment. Task 11.3 follow-up (dev, scripts/diag-check5.ts " +
    "--superpos --quick): trusted covering ghosts (rates 50-200 bpm, jitter 0.05-0.20, starts " +
    "Onset-30 s and Onset-16 s, every dev channel) reach at most 0.00144 (PLETH), 0.00066 (ABP), " +
    "0.00003 (ECG); the lowest real dev alibi is 0.00346 (a558s PLETH). 0.0025 sits 1.7x above " +
    "the worst ghost and 1.4x below the lowest real alibi. Dev cost: 0 false alarms (35 of 70 " +
    "caught at every value from 0 to 0.004). Hybrid ghosts that start inside the Evidence_Window " +
    "(real beats, then ghost) are not caught: the real beats carry the residual"),

  // Check 6: shape inconsistent with the Reference_Segment
  SHAPE_CORR: t(0.7, "mean correlation",
    "Mean Evidence_Window beat correlation with the reference template below this fails check 6"),
  SHAPE_PRE_SEC: t(0.2, "s", "Beat shape span starts this long before each beat time"),
  SHAPE_POST_SEC: t(0.3, "s", "Beat shape span ends this long after each beat time"),

  // Beat_Detector (beats.ts). Rough initial values; refined in task 10 on dev only.
  DETECT_MIN_RUN_SEC: t(1.0, "s",
    "Contiguous finite runs shorter than this are not searched for beats (NaN gaps split runs)"),
  DETECT_LEARN_SEC: t(3.0, "s",
    "Initial adaptive-threshold estimates come from the first this-many seconds of each run"),
  DETECT_THRESHOLD_FRAC: t(0.25, "fraction",
    "Adaptive threshold = noise level + this fraction of (signal level - noise level)"),
  DETECT_LEVEL_ALPHA: t(0.125, "fraction",
    "Update weight of each new peak in the running signal/noise level estimates"),
  DETECT_ECG_BAND_LOW_HZ: t(5, "Hz", "ECG QRS bandpass lower edge (Pan-Tompkins)"),
  DETECT_ECG_BAND_HIGH_HZ: t(15, "Hz", "ECG QRS bandpass upper edge (Pan-Tompkins)"),
  DETECT_ECG_MWI_SEC: t(0.15, "s", "ECG moving-window integration width"),
  DETECT_ECG_MIN_QRS_MV: t(0.05, "mV",
    "Absolute floor on the 5-15 Hz bandpassed R-peak amplitude. The adaptive threshold is " +
    "relative, so without a floor it fires on the low-level noise of a connected asystolic " +
    "lead, and a truly silent ECG could never become a Silent_Witness. Fewer ECG beats can " +
    "only weaken an ECG alibi or create a Silent_Witness: the conservative direction"),
  DETECT_ECG_SEARCHBACK_ENABLED: t(1, "flag (1 on, 0 off)",
    "ECG QRS detector refinements from task 10.2: Pan-Tompkins search-back, median-of-block-maxima " +
    "initial signal level, and DETECT_ECG_LEVEL_CLAMP. Kept as a threshold so tune.ts can compare on/off"),
  DETECT_ECG_SEARCHBACK_RR_FACTOR: t(1.66, "x mean RR",
    "Search-back triggers when the time since the last QRS exceeds this multiple of the mean recent RR"),
  DETECT_ECG_SEARCHBACK_THRESHOLD_FRAC: t(0.5, "fraction of current threshold",
    "A rejected peak in the gap is accepted by search-back if it exceeds this fraction of the current threshold"),
  DETECT_ECG_SEARCHBACK_RR_HISTORY: t(8, "RR intervals", "Search-back RR mean uses this many most recent intervals"),
  DETECT_ECG_SEARCHBACK_MIN_RR: t(2, "RR intervals",
    "Search-back needs at least this many RR intervals so the RR mean reflects a rhythm"),
  DETECT_ECG_SEARCHBACK_LEVEL_ALPHA: t(0.25, "fraction",
    "Signal-level update weight for a beat recovered by search-back (Pan-Tompkins)"),
  DETECT_ECG_LEVEL_CLAMP: t(2, "x current signal level",
    "ECG: a detected peak's contribution to the running signal level is capped at this multiple " +
    "of the current level, so one artifact spike cannot hide every later QRS"),
  DETECT_ECG_LOCATE_SEC: t(0.075, "s",
    "Half-width of the search for the R peak around each integrated-energy peak"),
  DETECT_PULSE_LOWPASS_HZ: t(10, "Hz", "ABP/PLETH lowpass cutoff before slope analysis"),
  DETECT_PULSE_SSF_SEC: t(0.128, "s", "ABP/PLETH slope-sum window (positive slopes only)"),
  DETECT_PULSE_PEAK_BACK_SEC: t(0.05, "s",
    "Pulse peak search starts this long before each slope-sum peak"),
  DETECT_PULSE_PEAK_FWD_SEC: t(0.15, "s",
    "Pulse peak search ends this long after each slope-sum peak"),
});

export type ThresholdName = keyof typeof THRESHOLDS;
