// Horde counterexample → Possession_Lab hand-off (haunted-ward Req 9.7).
// Pure: turns one reported counterexample into the existing app actions that
// select its record and set the Lab's possession to the same parameters.

import type { AppAction } from "../state";
import type { PossessionFamily } from "../data/possessionTypes";
import { LAB_FAMILIES } from "../ui/possessionConfig";
import type { HordeCounterexample } from "./hordeTypes";

/** The Lab offers only the four grid possessions; pulse-shaped noise is Horde-only. */
export function canOpenInLab(cx: Pick<HordeCounterexample, "family">): boolean {
  return (LAB_FAMILIES as readonly string[]).includes(cx.family);
}

/** Actions that open `cx` in the Lab, in dispatch order. Empty when the Lab cannot show its family. */
export function labHandoffActions(cx: HordeCounterexample): AppAction[] {
  if (!canOpenInLab(cx)) return [];
  const actions: AppAction[] = [
    { type: "selectRecord", id: cx.recordId, autoplay: false },
    { type: "possession/channel", channel: cx.channel },
    { type: "possession/family", family: cx.family as PossessionFamily },
    { type: "possession/start", sec: cx.startSec },
    { type: "possession/strength", value: cx.strength },
    { type: "possession/seed", seed: cx.seed },
  ];
  // Rate and jitter are drawn for every attack but only ghostPulse reads them.
  const ghost = cx.family === "ghostPulse";
  if (ghost && cx.rate !== undefined) actions.push({ type: "possession/rate", bpm: cx.rate });
  if (ghost && cx.jitter !== undefined) actions.push({ type: "possession/jitter", value: cx.jitter });
  actions.push({ type: "setView", view: "lab" });
  return actions;
}
