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
  ECG_QRS_BAND_LOW_HZ: t(5, "Hz", "ECG QRS band lower edge; outside the band counts as noise"),
  ECG_QRS_BAND_HIGH_HZ: t(15, "Hz", "ECG QRS band upper edge"),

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
});

export type ThresholdName = keyof typeof THRESHOLDS;
