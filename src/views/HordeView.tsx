// Horde_View (scene 4b). haunted-ward Req 9.1-9.10, 11.2, 11.3, 13.
//
// Self-contained: the runner is injected (`startHorde`, see hordeClientTypes.ts),
// so this file never imports the engine's runHorde. Every displayed count and
// result sentence comes from hordeModel.ts (foldProgress, finalText,
// counterexampleCards), which copies the reported HordeProgress / HordeResult.
// hordeFormat.ts only formats. The view measures its own elapsed wall time.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Swarm, type SwarmSpawn } from "../components/Swarm";
import { ATTACK_FAMILIES } from "../engine";
import type { HordeHandle, HordeLoading, StartHorde } from "../horde/hordeClientTypes";
import {
  familyText,
  formatCount,
  formatElapsed,
  formatPercent,
  formatRate,
  formatStart,
  labelText,
  progressFraction,
} from "../horde/hordeFormat";
import {
  attacksPerGhost,
  counterexampleCards,
  finalText,
  foldProgress,
  initialHordeDisplay,
  type CounterexampleCard,
  type HordeDisplay,
} from "../horde/hordeModel";
import type { HordeCounterexample } from "../horde/hordeTypes";
import { canOpenInLab } from "../horde/labHandoff";
import { t } from "../strings";
import { useReducedMotion } from "../ui/useReducedMotion";
import "./HordeView.css";

export interface HordeViewProps {
  /** The runner. Null shows the view with Unleash disabled and a note. */
  startHorde: StartHorde | null;
  /** Offered budgets (attack counts). */
  budgets: readonly number[];
  defaultBudget: number;
  /** The shown seed passed to the runner. */
  seed: number;
  /** Expert label lookup (manifest, display only). */
  labelOf?: (recordId: string) => boolean | undefined;
  onOpenInLab: (cx: HordeCounterexample) => void;
  /** Clock for elapsed time; tests inject one. */
  now?: () => number;
}

type Status = "idle" | "loading" | "running" | "stopping" | "done" | "error";

const TICK_MS = 100;
const defaultNow = () => performance.now();

export function HordeView({
  startHorde,
  budgets,
  defaultBudget,
  seed,
  labelOf,
  onOpenInLab,
  now = defaultNow,
}: HordeViewProps) {
  const reducedMotion = useReducedMotion();
  const [budget, setBudget] = useState(defaultBudget);
  const [status, setStatus] = useState<Status>("idle");
  const [display, setDisplay] = useState<HordeDisplay>(() => initialHordeDisplay(defaultBudget));
  const [loading, setLoading] = useState<HordeLoading | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spawn, setSpawn] = useState<SwarmSpawn | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  const handle = useRef<HordeHandle | null>(null);
  const runId = useRef(0);

  const active = status === "loading" || status === "running" || status === "stopping";

  // Stop the runner if the view unmounts mid-run.
  useEffect(
    () => () => {
      runId.current++;
      handle.current?.stop();
      handle.current = null;
    },
    [],
  );

  // Elapsed-time ticker while a run is active.
  useEffect(() => {
    if (!active) return;
    setClock(now());
    const id = setInterval(() => setClock(now()), TICK_MS);
    return () => clearInterval(id);
  }, [active, now]);

  const unleash = useCallback(() => {
    if (!startHorde || active) return;
    const id = ++runId.current;
    const live = () => runId.current === id;
    const t0 = now();
    setStatus("loading");
    setDisplay(initialHordeDisplay(budget));
    setLoading(null);
    // `current` (below) is the fold state for this run; display mirrors it.
    setPartial(false);
    setError(null);
    setSpawn(null);
    setStartedAt(t0);
    setEndedAt(null);
    setClock(t0);
    let seq = 0;
    let current = initialHordeDisplay(budget);
    const fold = (p: Parameters<typeof foldProgress>[1]) => {
      current = foldProgress(current, p);
      seq += 1;
      setDisplay(current);
      setSpawn({ seq, count: current.lastSpawn, alarm: current.lastBatchHadCounterexample });
    };
    try {
      handle.current = startHorde({
        budget,
        seed,
        onLoading: (p) => {
          if (live()) setLoading({ loaded: p.loaded, total: p.total });
        },
        onProgress: (p) => {
          if (!live()) return;
          setStatus((s) => (s === "loading" ? "running" : s));
          fold(p);
        },
        onDone: ({ result, partial: wasPartial }) => {
          if (!live()) return;
          fold(result);
          setPartial(wasPartial);
          setStatus("done");
          setEndedAt(now());
          handle.current = null;
        },
        onError: (message) => {
          if (!live()) return;
          setError(message);
          setStatus("error");
          setEndedAt(now());
          handle.current = null;
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
      setEndedAt(now());
    }
  }, [startHorde, active, budget, seed, now]);

  const stop = useCallback(() => {
    if (!handle.current || status === "stopping") return;
    setStatus("stopping");
    handle.current.stop();
  }, [status]);

  const counters = display.counters;
  const cards = useMemo(() => counterexampleCards(display.counterexamples, labelOf), [display.counterexamples, labelOf]);
  const final = status === "done" && counters ? finalText(counters, partial) : null;

  const elapsedMs = startedAt === null ? 0 : (endedAt ?? clock) - startedAt;
  const silenced = counters?.trueAlarmsSilenced ?? null;
  const shownBudget = status === "idle" ? budget : display.budget;
  const attacks = counters?.attacksTried ?? 0;
  const perFamily = counters?.perFamily ?? null;
  const familyRows = perFamily ? ATTACK_FAMILIES.map((f) => f.family).filter((f) => perFamily[f] !== undefined) : [];

  const statusLine =
    status === "error"
      ? t("horde.error", { message: error ?? "" })
      : status === "loading"
        ? loading
          ? t("horde.loading", { loaded: loading.loaded, total: loading.total })
          : t("horde.loading", { loaded: 0, total: t("horde.noValue") })
        : status === "running"
          ? t("horde.running")
          : status === "stopping"
            ? t("horde.stopping")
            : status === "done"
              ? null
              : startHorde
                ? t("horde.idle")
                : t("horde.unavailable");

  const value = (n: number | null | undefined) => (n === null || n === undefined ? t("horde.noValue") : formatCount(n));

  return (
    <section className="horde" aria-labelledby="horde-title" data-status={status}>
      <header className="horde-head">
        <div className="horde-head-title">
          <h1 id="horde-title" className="dossier-heading horde-title">
            {t("horde.title")}
          </h1>
          <p className="horde-intro">{t("horde.intro")}</p>
        </div>
        <div className="horde-controls">
          <div className="ctl-group horde-budgets" role="group" aria-label={t("horde.budgetGroup")}>
            <span className="ctl-group-label">{t("horde.budget")}</span>
            {budgets.map((b) => (
              <button
                key={b}
                type="button"
                className="ctl ctl-seg horde-hit num"
                aria-pressed={budget === b}
                disabled={active}
                onClick={() => setBudget(b)}
              >
                {t("horde.budgetValue", { count: formatCount(b) })}
              </button>
            ))}
          </div>
          <span className="horde-seed">
            <span className="ctl-group-label">{t("horde.seed")}</span>
            <span className="num" data-testid="horde-seed">
              {seed}
            </span>
          </span>
          <button
            type="button"
            className="ctl ctl-primary horde-unleash horde-hit"
            disabled={!startHorde || active}
            onClick={unleash}
          >
            {t("horde.unleash")}
          </button>
          <button
            type="button"
            className="ctl horde-stop horde-hit"
            disabled={!(status === "loading" || status === "running")}
            onClick={stop}
          >
            {t("horde.stop")}
          </button>
        </div>
      </header>

      <div className="horde-body">
        <div className="horde-stage panel">
          <Swarm
            spawn={spawn}
            reducedMotion={reducedMotion}
            fraction={progressFraction(attacks, shownBudget)}
            progressText={t("horde.progressValue", { attacks: formatCount(attacks), budget: formatCount(shownBudget) })}
            attacksPerGhost={formatCount(attacksPerGhost(shownBudget))}
          />
        </div>

        <aside className="horde-file panel" aria-label={t("horde.title")}>
          <div className="horde-silenced" data-alarm={silenced !== null && silenced > 0 ? "true" : "false"}>
            <span className="horde-silenced-name">{t("horde.trueAlarmsSilenced")}</span>
            <span className="horde-silenced-value num" data-testid="horde-silenced">
              {value(silenced)}
            </span>
            <span className="horde-silenced-rule">{t("horde.silencedRule")}</span>
          </div>

          <dl className="horde-counts">
            <div className="horde-count">
              <dt>{t("horde.attacksThrown")}</dt>
              <dd className="num" data-testid="horde-attacks">
                {value(counters?.attacksTried)}
              </dd>
            </div>
            <div className="horde-count">
              <dt>{t("horde.alibisCreated")}</dt>
              <dd className="num" data-testid="horde-p2" data-alarm={(counters?.p2Violations ?? 0) > 0 ? "true" : "false"}>
                {value(counters?.p2Violations)}
              </dd>
            </div>
          </dl>

          {familyRows.length > 0 && perFamily ? (
            <div className="horde-families">
              <h2 className="dossier-heading horde-subhead">{t("horde.perFamily")}</h2>
              <dl className="horde-family-list">
                {familyRows.map((f) => (
                  <div key={f} className="horde-family">
                    <dt>{familyText(f)}</dt>
                    <dd className="num" data-testid={`horde-family-${f}`}>
                      {formatCount(perFamily[f] ?? 0)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <dl className="horde-facts">
            <div className="horde-fact">
              <dt>{t("horde.budget")}</dt>
              <dd className="num" data-testid="horde-budget">
                {t("horde.budgetValue", { count: formatCount(shownBudget) })}
              </dd>
            </div>
            <div className="horde-fact">
              <dt>{t("horde.seed")}</dt>
              <dd className="num">{seed}</dd>
            </div>
            <div className="horde-fact">
              <dt>{t("horde.elapsed")}</dt>
              <dd className="num" data-testid="horde-elapsed">
                {formatElapsed(elapsedMs)}
              </dd>
            </div>
          </dl>

          <div className="horde-status" role="status" aria-live="polite">
            {statusLine ? <p className="horde-status-line">{statusLine}</p> : null}
            {final ? (
              <>
                <p className="horde-final num" data-clean={final.clean ? "true" : "false"} data-testid="horde-final">
                  {final.headline}
                </p>
                {final.partialLabel ? (
                  <p className="horde-partial" data-testid="horde-partial">
                    {final.partialLabel}
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        </aside>
      </div>

      {cards.length > 0 ? (
        <section className="horde-cx" aria-labelledby="horde-cx-title">
          <h2 id="horde-cx-title" className="dossier-heading horde-subhead">
            {t("horde.counterexamples")}
          </h2>
          <ol className="horde-cx-list">
            {cards.map((card, i) => (
              <CounterexampleCardView
                key={i}
                index={i}
                card={card}
                onOpen={() => {
                  const cx = display.counterexamples[i];
                  if (cx) onOpenInLab(cx);
                }}
                openable={canOpenInLab(card)}
              />
            ))}
          </ol>
        </section>
      ) : null}
    </section>
  );
}

function CounterexampleCardView({
  card,
  index,
  onOpen,
  openable,
}: {
  card: CounterexampleCard;
  index: number;
  onOpen: () => void;
  openable: boolean;
}) {
  const noteId = `horde-cx-note-${index}`;
  return (
    <li className="horde-cx-card panel" data-testid="horde-cx-card">
      <div className="horde-cx-head">
        <span className="horde-cx-title">{t("horde.cx.title", { n: index + 1 })}</span>
        <span className="horde-cx-property">{t(card.property === "P1" ? "horde.cx.p1" : "horde.cx.p2")}</span>
      </div>
      <dl className="horde-cx-facts">
        <Fact name={t("horde.cx.record")} value={card.recordId} field="record" />
        <Fact name={t("horde.cx.label")} value={labelText(card.label)} field="label" />
        <Fact name={t("horde.cx.family")} value={familyText(card.family)} field="family" />
        <Fact name={t("horde.cx.channel")} value={card.channel} field="channel" />
        <Fact name={t("horde.cx.start")} value={formatStart(card.startSec)} field="start" />
        <Fact name={t("horde.cx.strength")} value={formatPercent(card.strength)} field="strength" />
        {card.rate !== null ? <Fact name={t("horde.cx.rate")} value={formatRate(card.rate)} field="rate" /> : null}
        {card.jitter !== null ? (
          <Fact name={t("horde.cx.jitter")} value={formatPercent(card.jitter)} field="jitter" />
        ) : null}
        <Fact name={t("horde.cx.seed")} value={String(card.seed)} field="seed" />
        <Fact name={t("horde.cx.property")} value={card.property} field="property" />
      </dl>
      <button
        type="button"
        className="ctl horde-hit horde-cx-open"
        onClick={onOpen}
        disabled={!openable}
        aria-describedby={openable ? undefined : noteId}
      >
        {t("horde.cx.open")}
      </button>
      {openable ? null : (
        <p id={noteId} className="horde-cx-note">
          {t("horde.cx.labOnly")}
        </p>
      )}
    </li>
  );
}

function Fact({ name, value, field }: { name: string; value: string; field: string }) {
  return (
    <div className="horde-cx-fact">
      <dt>{name}</dt>
      <dd className="num" data-field={field}>
        {value}
      </dd>
    </div>
  );
}
