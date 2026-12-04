import { useEffect, useId } from "react";
import type { Role } from "../engine/index";
import { t } from "../strings";
import {
  LAB_FAMILIES,
  POSSESSION_RANGES as R,
  type LabPossession,
  type PossessionAction,
} from "../ui/possessionConfig";
import { ONSET_CURSOR_SEC } from "../ui/replay";

export interface PossessionControlsProps {
  /** Channels of the current record (name and role), in record order. Empty when none is loaded. */
  channels: readonly { name: string; role: Role }[];
  config: LabPossession;
  dispatch: (action: PossessionAction) => void;
}

const pct = (x: number): number => Math.round(x * 100);

/**
 * Possession_Lab controls (Req 7.1): channel of the current record, one of the
 * four GRID_POSSESSIONS, start time, strength, ghost pulse rate and jitter,
 * and the shown seed with a reroll. Values are clamped by the reducer; this
 * component only reports raw input.
 */
export function PossessionControls({ channels, config, dispatch }: PossessionControlsProps) {
  const uid = useId();
  const names = channels.map((c) => c.name);
  const namesKey = names.join("\u0000");

  // Keep the chosen channel valid for the current record. While no record is
  // loaded (e.g. the Lab remounting) the choice is kept, not cleared.
  useEffect(() => {
    if (namesKey === "") return;
    dispatch({ type: "possession/channels", names: namesKey.split("\u0000") });
  }, [namesKey, dispatch]);

  const noRecord = channels.length === 0;
  const isGhost = config.family === "ghostPulse";
  const id = (s: string) => `${uid}-${s}`;

  return (
    <section className="possess panel" aria-labelledby={id("title")}>
      <h2 id={id("title")} className="dossier-heading">
        {t("lab.controls")}
      </h2>

      {noRecord && <p className="picker-note">{t("lab.noRecord")}</p>}

      <fieldset className="possess-body" disabled={noRecord}>
        <label className="picker-select possess-channel">
          <span>{t("lab.channel")}</span>
          <select
            value={config.channel ?? ""}
            onChange={(e) => dispatch({ type: "possession/channel", channel: e.target.value })}
          >
            {noRecord && <option value="">—</option>}
            {channels.map((c) => (
              <option key={c.name} value={c.name}>
                {t("lab.channelOption", { name: c.name, role: t(`role.${c.role}`) })}
              </option>
            ))}
          </select>
        </label>

        <div className="possess-field">
          <span className="possess-label" id={id("family")}>
            {t("lab.possession")}
          </span>
          <div className="ctl-group possess-families" role="group" aria-labelledby={id("family")}>
            {LAB_FAMILIES.map((family) => (
              <button
                key={family}
                type="button"
                className="ctl ctl-seg"
                aria-pressed={config.family === family}
                onClick={() => dispatch({ type: "possession/family", family })}
              >
                {t(`possession.${family}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="possess-pair">
          <Slider
            id={id("start")}
            label={t("lab.start")}
            value={config.startSec}
            range={R.startSec}
            readout={t("lab.startValue", { sec: (ONSET_CURSOR_SEC - config.startSec).toFixed(1) })}
            onInput={(sec) => dispatch({ type: "possession/start", sec })}
          />
          <Slider
            id={id("strength")}
            label={t("lab.strength")}
            value={config.strength}
            range={R.strength}
            readout={t("lab.strengthValue", { pct: pct(config.strength) })}
            onInput={(value) => dispatch({ type: "possession/strength", value })}
          />
        </div>

        <fieldset className="possess-ghost" disabled={noRecord || !isGhost}>
          <legend className="possess-label">{t("lab.ghostParams")}</legend>
          <div className="possess-pair">
            <Slider
              id={id("rate")}
              label={t("lab.rate")}
              value={config.ghost.rateBpm}
              range={R.rateBpm}
              readout={t("lab.rateValue", { bpm: Math.round(config.ghost.rateBpm) })}
              onInput={(bpm) => dispatch({ type: "possession/rate", bpm })}
            />
            <Slider
              id={id("jitter")}
              label={t("lab.jitter")}
              value={config.ghost.jitter}
              range={R.jitter}
              readout={t("lab.jitterValue", { pct: pct(config.ghost.jitter) })}
              onInput={(value) => dispatch({ type: "possession/jitter", value })}
            />
          </div>
        </fieldset>

        <div className="possess-seed">
          <span className="possess-label">{t("lab.seed")}</span>
          <output className="num possess-seed-value" aria-live="polite">
            {config.seed}
          </output>
          <button
            type="button"
            className="ctl ctl-small"
            title={t("lab.rerollHint")}
            onClick={() => dispatch({ type: "possession/reroll" })}
          >
            {t("lab.reroll")}
          </button>
        </div>
      </fieldset>
    </section>
  );
}

interface SliderProps {
  id: string;
  label: string;
  value: number;
  range: { readonly min: number; readonly max: number; readonly step: number };
  readout: string;
  onInput: (value: number) => void;
}

function Slider({ id, label, value, range, readout, onInput }: SliderProps) {
  return (
    <div className="possess-field possess-slider">
      <label className="possess-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        aria-valuetext={readout}
        onChange={(e) => onInput(Number(e.target.value))}
      />
      <output className="num possess-readout" htmlFor={id}>
        {readout}
      </output>
    </div>
  );
}
