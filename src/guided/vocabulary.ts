// The Vocabulary (guided-experience Req 5.1): one table mapping each Technical_Term
// to its Plain_Term and Term_Definition. All text lives in strings.ts (term.*), so
// the wording scan covers it. Display only: decides nothing.

import { GAP_LIMIT_SEC, type Role, type Verdict } from "../engine/index";
import { t, type StringKey } from "../strings";

export type TermId =
  | "asystole"
  | "ECG"
  | "PLETH"
  | "ABP"
  | "alibi"
  | "silent"
  | "noEvidence"
  | "RETAIN"
  | "SUPPRESS";

export interface Term {
  readonly id: TermId;
  /** Primary plain-English text. */
  readonly plain: string;
  /** Secondary scientific or engine name. */
  readonly tech: string;
  /** Term_Definition, at most 25 words. */
  readonly def: string;
}

export const TERM_IDS: readonly TermId[] = [
  "asystole",
  "ECG",
  "PLETH",
  "ABP",
  "alibi",
  "silent",
  "noEvidence",
  "RETAIN",
  "SUPPRESS",
];

function buildTerm(id: TermId): Term {
  const key = (part: "plain" | "tech" | "def") => `term.${id}.${part}` as StringKey;
  return Object.freeze({
    id,
    plain: t(key("plain")),
    tech: t(key("tech")),
    // The silent-witness definition names the engine's gap limit, never a copy of it.
    def: t(key("def"), { gap: GAP_LIMIT_SEC.toFixed(1) }),
  });
}

export const VOCABULARY: Readonly<Record<TermId, Term>> = Object.freeze(
  Object.fromEntries(TERM_IDS.map((id) => [id, buildTerm(id)])) as Record<TermId, Term>,
);

export function term(id: TermId): Term {
  return VOCABULARY[id];
}

/** Term for a channel role (ECG, PLETH, ABP). */
export function roleTerm(role: Role): Term {
  return VOCABULARY[role];
}

/** Term for an engine Verdict: RETAIN → "Alarm stays on", SUPPRESS → "Alarm can wait". */
export function verdictTerm(verdict: Verdict): Term {
  return VOCABULARY[verdict];
}

export interface SensorRef {
  readonly name: string;
  readonly role: Role;
}

export interface SensorName {
  /** Role Plain_Term, plus the channel name when the role repeats in the record. */
  readonly plain: string;
  /** Role Technical_Term, shown as the secondary label. */
  readonly tech: string;
}

/**
 * Names a sensor by its role's Plain_Term, followed by the channel name when the
 * record has more than one channel of that role (Req 5.4), e.g.
 * "heart's electrical signal, lead II". ECG channels are leads.
 */
export function sensorName(channel: SensorRef, channels: readonly SensorRef[]): SensorName {
  const role = roleTerm(channel.role);
  const repeats = channels.filter((c) => c.role === channel.role).length > 1;
  if (!repeats) return { plain: role.plain, tech: role.tech };
  const key: StringKey = channel.role === "ECG" ? "guided.sensor.lead" : "guided.sensor.channel";
  return { plain: t(key, { plain: role.plain, channel: channel.name }), tech: role.tech };
}
