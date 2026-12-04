// Witness classification and the Witness_Card view model (Req 4.3, Assumption 3).
//
// Display only: reads engine ChannelReport fields and maps them to copy from
// strings.ts. It decides nothing and re-implements no trust check.

import type { ChannelReport, Role } from "../engine/index";
import { CHECK_KEYS, t } from "../strings";

export type WitnessClass = "Alibi witness" | "Silent witness" | "No evidence";

/** trusted → "Alibi witness"; else silentWitness → "Silent witness"; else "No evidence". */
export function witnessClass(r: Pick<ChannelReport, "trusted" | "silentWitness">): WitnessClass {
  if (r.trusted) return t("witness.alibi") as WitnessClass;
  if (r.silentWitness) return t("witness.silent") as WitnessClass;
  return t("witness.none") as WitnessClass;
}

type CheckNumber = keyof typeof CHECK_KEYS;

function isCheckNumber(n: number): n is CheckNumber {
  return Object.prototype.hasOwnProperty.call(CHECK_KEYS, n);
}

/**
 * Plain-language phrase for trust check 1-6. The engine types `failedCheck` as
 * `number`, so other numbers return null and the caller falls back.
 */
export function checkPhrase(n: number): string | null {
  return isCheckNumber(n) ? t(CHECK_KEYS[n]) : null;
}

export interface WitnessCardModel {
  name: string;
  role: Role;
  witnessClass: WitnessClass;
  /** Plain-language failed check, or null when `failedCheck` is null. */
  failedCheck: string | null;
  beatsFound: string;
  /** "{bpm} bpm", or "—" when the engine reports no heart rate. */
  heartRate: string;
  /** Longest gap in seconds to one decimal place, e.g. "4.0 s". */
  longestGap: string;
}

export function witnessCardModel(r: ChannelReport): WitnessCardModel {
  let failedCheck: string | null = null;
  if (r.failedCheck !== null) {
    // An empty or blank engine name must not render as a blank failed check.
    const name = r.failedCheckName?.trim() ? r.failedCheckName : null;
    failedCheck = checkPhrase(r.failedCheck) ?? name ?? t("witness.noValue");
  }
  return {
    name: r.name,
    role: r.role,
    witnessClass: witnessClass(r),
    failedCheck,
    beatsFound: String(r.beatsFound),
    heartRate:
      r.heartRateBpm === null ? t("witness.noValue") : t("witness.hrValue", { bpm: Math.round(r.heartRateBpm) }),
    longestGap: t("witness.gapValue", { sec: r.longestGapSec.toFixed(1) }),
  };
}
