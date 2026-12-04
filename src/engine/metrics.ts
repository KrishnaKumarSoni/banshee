// Metrics_Calculator (Req 11). A true alarm is a positive.
//   TP = true alarm RETAIN     FN = true alarm SUPPRESS
//   TN = false alarm SUPPRESS  FP = false alarm RETAIN
// Pure TypeScript: no DOM, no React, no randomness.

import type { Verdict } from "./types";

export interface Metrics {
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  /** TN / (TN + FP); null when there are no false alarms. */
  falseAlarmsCaught: number | null;
  /** FN. Must be 0. */
  trueAlarmsMissed: number;
  /** (TP + TN) / (TP + TN + FP + 5 * FN); null when the denominator is 0. */
  physionetScore: number | null;
}

/**
 * Count the confusion matrix and derived metrics.
 * `labels[i]` is true for a true alarm, false for a false alarm; `verdicts[i]` is
 * Banshee's (or the Naive_Filter's) verdict for the same record.
 * Throws if the two lists differ in length, so a misaligned call cannot
 * silently report wrong numbers.
 */
export function computeMetrics(labels: readonly boolean[], verdicts: readonly Verdict[]): Metrics {
  if (labels.length !== verdicts.length) {
    throw new Error(
      `computeMetrics: labels (${labels.length}) and verdicts (${verdicts.length}) differ in length`,
    );
  }

  let tp = 0;
  let fn = 0;
  let tn = 0;
  let fp = 0;
  for (let i = 0; i < labels.length; i++) {
    const retained = verdicts[i] === "RETAIN";
    if (labels[i]) {
      if (retained) tp++;
      else fn++;
    } else if (retained) {
      fp++;
    } else {
      tn++;
    }
  }

  const caughtDenom = tn + fp;
  const scoreDenom = tp + tn + fp + 5 * fn;
  return {
    tp,
    fn,
    tn,
    fp,
    falseAlarmsCaught: caughtDenom === 0 ? null : tn / caughtDenom,
    trueAlarmsMissed: fn,
    physionetScore: scoreDenom === 0 ? null : (tp + tn) / scoreDenom,
  };
}
