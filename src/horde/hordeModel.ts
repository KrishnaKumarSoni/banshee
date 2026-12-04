// Pure Horde display model (haunted-ward Req 9.2, 9.4, 9.6, 9.7, 9.8).
//
// Folds HordeProgress events into display counters. Every counter is copied from
// the last event; nothing here re-derives an engine result. No DOM, no React.

import type { AttackFamilyName } from "../engine";
import { t } from "../strings";
import type { HordeCounterexample, HordeProgress, HordeProperty } from "./hordeTypes";

/** Live ghost cap for the Swarm (design: "Swarm"). Excess spawns drop; counters stay exact. */
export const MAX_LIVE_GHOSTS = 300;

/** Attacks represented by one ghost: max(1, budget / 2000). */
export function attacksPerGhost(budget: number): number {
  return Math.max(1, budget / 2000);
}

/** Ghosts requested for one progress event. Zero when no new attacks were reported. */
export function ghostsForDelta(delta: number, budget: number): number {
  if (!(delta > 0)) return 0;
  return Math.ceil(delta / attacksPerGhost(budget));
}

/** Ghosts actually spawned now, given how many are alive (cap 300). */
export function ghostsToSpawn(requested: number, live: number): number {
  return Math.max(0, Math.min(requested, MAX_LIVE_GHOSTS - Math.max(0, live)));
}

export interface HordeCounters {
  attacksTried: number;
  trueAlarmsSilenced: number;
  p2Violations: number;
  counterexampleCount: number;
  /** Null when the engine reports no per-family counts (UI hides the row). */
  perFamily: Partial<Record<AttackFamilyName, number>> | null;
}

export interface HordeDisplay {
  budget: number;
  /** Null until the first event. */
  counters: HordeCounters | null;
  /** Last reported counterexamples (engine list, not recomputed). */
  counterexamples: readonly HordeCounterexample[];
  /** Total ghosts requested over all events: sum of ceil(delta / attacksPerGhost). */
  ghostsRequested: number;
  /** Ghosts requested by the most recent event. */
  lastSpawn: number;
  /** True when the most recent event added counterexamples (ghosts flash red). */
  lastBatchHadCounterexample: boolean;
}

export function initialHordeDisplay(budget: number): HordeDisplay {
  return {
    budget,
    counters: null,
    counterexamples: [],
    ghostsRequested: 0,
    lastSpawn: 0,
    lastBatchHadCounterexample: false,
  };
}

/** Fold one progress event. Last event wins for every counter. */
export function foldProgress(
  state: HordeDisplay,
  p: HordeProgress,
  perFamily?: Partial<Record<AttackFamilyName, number>> | null,
): HordeDisplay {
  const prevAttacks = state.counters?.attacksTried ?? 0;
  const prevCx = state.counters?.counterexampleCount ?? 0;
  const spawn = ghostsForDelta(p.attacksTried - prevAttacks, state.budget);
  const family = p.perFamily ?? perFamily ?? null;
  return {
    budget: state.budget,
    counters: {
      attacksTried: p.attacksTried,
      trueAlarmsSilenced: p.trueAlarmsSilenced,
      p2Violations: p.p2Violations,
      counterexampleCount: p.counterexamples.length,
      perFamily: family ? { ...family } : null,
    },
    counterexamples: p.counterexamples,
    ghostsRequested: state.ghostsRequested + spawn,
    lastSpawn: spawn,
    lastBatchHadCounterexample: p.counterexamples.length > prevCx,
  };
}

/** Fold a whole event sequence from the initial state. */
export function foldAll(budget: number, events: readonly HordeProgress[]): HordeDisplay {
  return events.reduce<HordeDisplay>((s, e) => foldProgress(s, e), initialHordeDisplay(budget));
}

/** True when the reported totals contain any violation. */
export function hasViolations(c: Pick<HordeCounters, "trueAlarmsSilenced" | "p2Violations" | "counterexampleCount">): boolean {
  return c.trueAlarmsSilenced > 0 || c.p2Violations > 0 || c.counterexampleCount > 0;
}

export interface HordeFinalText {
  /** Headline: the clean sentence only when zero violations were reported. */
  headline: string;
  /** "Partial run: stopped after X attacks" when stopped, else null. */
  partialLabel: string | null;
  clean: boolean;
}

/**
 * Final result text from the engine's reported totals (a HordeResult or the last
 * progress event). Clean text only when the run reports zero violations.
 */
export function finalText(result: HordeProgress | HordeCounters, partial: boolean): HordeFinalText {
  const c = toCounters(result);
  const clean = !hasViolations(c);
  const headline = clean
    ? t("horde.clean", { attacks: c.attacksTried })
    : t("horde.found", {
        count: c.counterexampleCount,
        attacks: c.attacksTried,
        silenced: c.trueAlarmsSilenced,
        p2: c.p2Violations,
      });
  return {
    headline,
    partialLabel: partial ? t("horde.partial", { attacks: c.attacksTried }) : null,
    clean,
  };
}

export interface CounterexampleCard {
  recordId: string;
  /** Expert label (true = true asystole). Null when neither engine nor manifest supplies it. */
  label: boolean | null;
  family: AttackFamilyName;
  channel: string;
  startSec: number;
  strength: number;
  rate: number | null;
  jitter: number | null;
  seed: number;
  property: HordeProperty;
}

/** Card data for each reported counterexample. `labelOf` reads the manifest (display only). */
export function counterexampleCards(
  cxs: readonly HordeCounterexample[],
  labelOf: (recordId: string) => boolean | undefined = () => undefined,
): CounterexampleCard[] {
  return cxs.map((cx) => ({
    recordId: cx.recordId,
    label: cx.label ?? labelOf(cx.recordId) ?? null,
    family: cx.family,
    channel: cx.channel,
    startSec: cx.startSec,
    strength: cx.strength,
    // The engine draws rate and jitter for every attack; only ghostPulse reads them.
    rate: cx.family === "ghostPulse" ? (cx.rate ?? null) : null,
    jitter: cx.family === "ghostPulse" ? (cx.jitter ?? null) : null,
    seed: cx.seed,
    property: cx.property,
  }));
}

function toCounters(r: HordeProgress | HordeCounters): HordeCounters {
  if ("counterexampleCount" in r) return r;
  return {
    attacksTried: r.attacksTried,
    trueAlarmsSilenced: r.trueAlarmsSilenced,
    p2Violations: r.p2Violations,
    counterexampleCount: r.counterexamples.length,
    perFamily: r.perFamily ? { ...r.perFamily } : null,
  };
}
