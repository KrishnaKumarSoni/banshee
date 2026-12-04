// Display formatting for the Horde_View (haunted-ward task 9.4). Formatting
// only: every count comes from hordeModel.ts, which copies the engine's
// HordeProgress. Nothing here derives a result.

import type { AttackFamilyName } from "../engine";
import { t, type StringKey } from "../strings";
import { ONSET_CURSOR_SEC } from "../ui/replay";

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Attack counts with thousands separators (shown with tabular numerals). */
export const formatCount = (n: number): string => COUNT.format(n);

/** Elapsed wall time in seconds, one decimal place. */
export function formatElapsed(ms: number): string {
  return t("horde.elapsedValue", { sec: (Math.max(0, ms) / 1000).toFixed(1) });
}

/** Share of the budget the reported attacks represent, clamped to [0, 1]. Drives the bar only. */
export function progressFraction(attacksTried: number, budget: number): number {
  if (!(budget > 0) || !(attacksTried > 0)) return 0;
  return Math.min(1, attacksTried / budget);
}

/** Possession start as the Lab shows it: seconds before Onset. */
export function formatStart(startSec: number): string {
  return t("lab.startValue", { sec: (ONSET_CURSOR_SEC - startSec).toFixed(1) });
}

export const formatPercent = (x: number): string => t("lab.jitterValue", { pct: Math.round(x * 100) });

export const formatRate = (bpm: number): string => t("lab.rateValue", { bpm: Math.round(bpm) });

const FAMILY_KEY: Record<AttackFamilyName, StringKey> = {
  disconnect: "possession.disconnect",
  noise: "possession.noise",
  freeze: "possession.freeze",
  ghostPulse: "possession.ghostPulse",
  pulseShapedNoise: "possession.pulseShapedNoise",
};

export const familyText = (f: AttackFamilyName): string => t(FAMILY_KEY[f]);

export function labelText(label: boolean | null): string {
  if (label === null) return t("horde.cx.labelUnknown");
  return t(label ? "label.true" : "label.false");
}
