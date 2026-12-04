// Possession_Lab headline and wail gate (Req 7.6, 10.4). Pure, no DOM.
// The verdicts come from the engine (decide / naiveFilter via analysis.ts);
// this only combines them with the Expert_Label to decide what to *show*.

import type { Verdict } from "../engine/index";

/**
 * True exactly when the record's Expert_Label is true asystole, the naive
 * filter SUPPRESSes the possessed record and Banshee RETAINs it: the naive
 * filter silenced a real cardiac arrest and Banshee kept screaming.
 * Any unknown input (label not loaded, engine error) means false.
 */
export function shouldWailLab(
  label: boolean | null,
  naivePossessed: Verdict | null,
  bansheePossessed: Verdict | null,
): boolean {
  return label === true && naivePossessed === "SUPPRESS" && bansheePossessed === "RETAIN";
}
