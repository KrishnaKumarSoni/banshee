// Shared engine types. Pure TypeScript, no UI or browser globals.

export type Role = "ECG" | "ABP" | "PLETH";

export type Verdict = "RETAIN" | "SUPPRESS";

export type Split = "dev" | "test";

/** One decoded signal. Physical units; NaN marks a missing sample. */
export interface Channel {
  name: string;
  role: Role;
  samples: Float64Array;
}

/**
 * A decoded Processed_Record: 30 s before Onset at 125 Hz, 3750 samples per channel.
 * Carries label and split for the benchmark and tests only. The Decision_Engine
 * never sees them: it takes an EngineInput (Req 7.10, P5).
 */
export interface ProcessedRecord {
  recordId: string;
  label: boolean;
  split: Split;
  fs: 125;
  channels: Channel[];
}

/** What decide() sees. Deliberately has no label and no split (Req 7.10, P5). */
export interface EngineInput {
  recordId: string;
  channels: Channel[];
}

/** Trust check numbers, 1-6 as in safety.md. */
export type TrustCheckNumber = 1 | 2 | 3 | 4 | 5 | 6;

export interface ChannelReport {
  name: string;
  role: Role;
  /** Alibi witness: passed all six trust checks. */
  trusted: boolean;
  /** Silent witness: passed checks 1-3 and Longest_Gap >= 4.0 s. */
  silentWitness: boolean;
  failedCheck: number | null;
  failedCheckName: string | null;
  beatsFound: number;
  heartRateBpm: number | null;
  longestGapSec: number;
}

export interface DecisionRule {
  id: string;
  text: string;
}

export interface Explanation {
  channelReports: ChannelReport[];
  rule: DecisionRule;
}
