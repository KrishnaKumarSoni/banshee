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
    "RR CoV below this is machine-perfect regularity (ghost pulse)"),
  RR_MAX_COV: t(0.35, "coefficient of variation", "RR CoV above this is implausible"),
  AMP_MIN_COV: t(0.01, "coefficient of variation",
    "Beat-amplitude CoV below this is machine-identical (ghost pulse)"),
  SHAPE_MIN_VAR: t(0.005, "variance of beat-to-template correlation",
    "Morphology spread below this is machine-identical (ghost pulse)"),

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
