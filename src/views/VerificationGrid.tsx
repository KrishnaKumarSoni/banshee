// Verification_Grid (scene 4a). Req 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 13.7.
//
// Self-contained: loads results/benchmark.json itself (or through the injected
// `loadBenchmark`), takes the manifest for record order only, and reports cell
// activation through `onOpenRecord`. It fills its container and assumes nothing
// about the shell around it, so other views can mount it unchanged.
//
// Every number comes from the grid view model (gridModel.ts), which copies
// benchmark.json. This file only formats: percent / fixed-point text and
// `metric.notApplicable` for stored nulls. No metric arithmetic happens here.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  cellsPerLine,
  displayCells,
  groupCells,
  lineCount,
  lineSegments,
  RecordStrip,
  type ActivateVia,
} from "../components/RecordStrip";
import { loadBenchmark as defaultLoadBenchmark, type BenchmarkGridCondition, type BenchmarkState } from "../data/benchmark";
import type { Manifest } from "../data/manifest";
import type { Split } from "../engine/index";
import { t } from "../strings";
import {
  FILTERS,
  gridView,
  type Filter,
  type GridCell,
  type GridMetrics,
  type GridModel,
  type GridRow,
  type MissedEntry,
} from "../ui/gridModel";

export interface VerificationGridProps {
  /** Orders the strips like the Record_Picker. Null (still loading) keeps benchmark order. */
  manifest: Manifest | null;
  /** Called with a record id when a cell or banner entry is activated. */
  onOpenRecord: (recordId: string) => void;
  /** Defaults to fetching results/benchmark.json; tests inject a fixture. Must not reject. */
  loadBenchmark?: () => Promise<BenchmarkState>;
}

const EMPTY_MANIFEST: Manifest = {
  generatedWith: "",
  records: [],
  counts: { trueDev: 0, falseDev: 0, trueTest: 0, falseTest: 0 },
};

const SPLIT_ORDER: readonly Split[] = ["dev", "test"];

// ── Formatting only ───────────────────────────────────────────────────

const PERCENT = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const PERCENT_WHOLE = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

const formatPercent = (v: number | null): string => (v === null ? t("metric.notApplicable") : PERCENT.format(v));
const formatScore = (v: number | null): string => (v === null ? t("metric.notApplicable") : v.toFixed(3));

const filterText = (f: Filter): string => t(f === "banshee" ? "grid.filterBanshee" : "grid.filterNaive");
const splitText = (s: Split): string => t(s === "dev" ? "grid.dev" : "grid.test");

function paramsText(g: BenchmarkGridCondition): string {
  const base = t("grid.params", {
    sec: g.startBeforeOnsetSec,
    strength: PERCENT_WHOLE.format(g.strength),
    seed: g.seed,
    rate: g.ghost ? g.ghost.rateBpm : t("metric.notApplicable"),
    jitter: g.ghost ? PERCENT_WHOLE.format(g.ghost.jitter) : t("metric.notApplicable"),
  });
  return g.target ? `${base} ${t("grid.paramsTarget", { target: g.target })}` : base;
}

// ── Tooltip state ─────────────────────────────────────────────────────

interface Active {
  strip: number;
  index: number;
  via: ActivateVia;
  left: number;
  bottom: number;
}

const TOOLTIP_WIDTH = 380;
/** Strip label column (140 px) plus its gap (12 px); see .strip in styles.css. */
const STRIP_LABEL_PX = 152;
/** 24 px minimum cell hit area plus the 2 px gap between cells. */
const CELL_PITCH_PX = 26;
/** Up to four group gaps of 12 px per line (three between groups, one before the end-of-line pad). */
const GROUP_GAPS_PX = 48;

export function VerificationGrid({ manifest, onOpenRecord, loadBenchmark = defaultLoadBenchmark }: VerificationGridProps) {
  const [state, setState] = useState<BenchmarkState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState(null);
    loadBenchmark().then(
      (s) => alive && setState(s),
      // loadBenchmark never rejects; this keeps an injected loader honest.
      (e: unknown) => alive && setState({ status: "missing", reason: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [loadBenchmark, attempt]);

  const view = useMemo(() => (state === null ? null : gridView(state, manifest ?? EMPTY_MANIFEST)), [state, manifest]);

  if (view === null) {
    return (
      <section className="vgrid vgrid-empty panel" aria-labelledby="vgrid-title" aria-busy="true">
        <div className="flatline" aria-hidden="true" />
        <h1 id="vgrid-title" className="dossier-heading">
          {t("grid.title")}
        </h1>
        <p className="vgrid-empty-body" role="status">
          {t("grid.loading")}
        </p>
      </section>
    );
  }

  if (view.status === "missing") {
    return (
      <section className="vgrid vgrid-empty panel" aria-labelledby="vgrid-title">
        <div className="flatline" aria-hidden="true" />
        <h1 id="vgrid-title" className="dossier-heading">
          {t("grid.title")}
        </h1>
        <p className="vgrid-empty-body" role="status">
          {view.message}
        </p>
        <p className="vgrid-empty-reason num">{t("error.benchmark", { reason: view.reason })}</p>
        <button type="button" className="ctl" onClick={() => setAttempt((n) => n + 1)}>
          {t("grid.retry")}
        </button>
      </section>
    );
  }

  return (
    <LoadedGrid
      model={view}
      gridCondition={state?.status === "loaded" ? state.benchmark.gridCondition : undefined}
      onOpenRecord={onOpenRecord}
    />
  );
}

// ── Loaded grid ───────────────────────────────────────────────────────

function LoadedGrid({
  model,
  gridCondition,
  onOpenRecord,
}: {
  model: GridModel;
  gridCondition: BenchmarkGridCondition | undefined;
  onOpenRecord: (recordId: string) => void;
}) {
  const clean = model.rows.find((r) => r.condition === "clean") ?? model.rows[0];
  return (
    <section className="vgrid" aria-labelledby="vgrid-title">
      <header className="vgrid-head">
        <div className="vgrid-head-title">
          <h1 id="vgrid-title" className="dossier-heading vgrid-title">
            {t("grid.title")}
          </h1>
          <p className="vgrid-subtitle">{t("grid.subtitle", { records: model.recordCount })}</p>
        </div>
        <p className="vgrid-generated num">{model.generatedAtText}</p>
      </header>

      {model.missed.length > 0 && <MissedBanner missed={model.missed} onOpenRecord={onOpenRecord} />}

      {clean && <Headline row={clean} />}

      <MetricsTable rows={model.rows} />

      <Strips model={model} onOpenRecord={onOpenRecord} />

      <footer className="vgrid-facts num">
        <span className="vgrid-fact">{model.vetoDevCostText}</span>
        <span className="vgrid-fact">{model.fnSweep.text}</span>
        {gridCondition && <span className="vgrid-fact vgrid-params">{paramsText(gridCondition)}</span>}
      </footer>
    </section>
  );
}

function MissedBanner({ missed, onOpenRecord }: { missed: MissedEntry[]; onOpenRecord: (id: string) => void }) {
  return (
    <div className="vgrid-missed" role="alert">
      <span className="vgrid-missed-dot" aria-hidden="true" />
      <p className="vgrid-missed-title">{t("grid.missedBanner")}</p>
      <ul className="vgrid-missed-list">
        {missed.map((m, i) => (
          <li key={`${m.source}-${m.recordId}-${m.condition}-${i}`}>
            <button
              type="button"
              className="vgrid-missed-item num"
              aria-label={`${m.text} (${t(m.source === "grid" ? "grid.missedSourceGrid" : "grid.missedSourceSweep")}). ${t(
                "grid.missedOpen",
                { id: m.recordId },
              )}`}
              onClick={() => onOpenRecord(m.recordId)}
            >
              {m.text}
              <span className="vgrid-missed-source">
                {t(m.source === "grid" ? "grid.missedSourceGrid" : "grid.missedSourceSweep")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Headline numbers (clean condition) ────────────────────────────────

function Headline({ row }: { row: GridRow }) {
  return (
    <section className="vgrid-headline" aria-label={t("grid.headline")}>
      <div className="vgrid-headline-note">
        <h2 className="dossier-heading">{t("grid.headline")}</h2>
        <p className="vgrid-headline-sub">{t("grid.headlineNote")}</p>
      </div>
      {FILTERS.map((f) => (
        <div key={f} className="vgrid-card panel" data-filter={f}>
          <h3 className="vgrid-card-title">{filterText(f)}</h3>
          <div className="vgrid-card-splits">
            {SPLIT_ORDER.map((s) => {
              const m = row.metrics[s][f];
              return (
                <dl key={s} className="vgrid-card-split" data-split={s}>
                  <dt className="vgrid-card-split-name">{splitText(s)}</dt>
                  <dd
                    className="vgrid-card-missed num"
                    data-missed={m.trueAlarmsMissed > 0 ? "true" : "false"}
                    data-metric="trueAlarmsMissed"
                  >
                    {m.missedText}
                  </dd>
                  <dd className="vgrid-card-metric">
                    <span className="vgrid-card-metric-name">{t("metric.falseAlarmsCaught")}</span>
                    <span className="vgrid-card-metric-value num" data-metric="falseAlarmsCaught">
                      {formatPercent(m.falseAlarmsCaught)}
                    </span>
                  </dd>
                  <dd className="vgrid-card-metric">
                    <span className="vgrid-card-metric-name">{t("metric.physionetScore")}</span>
                    <span className="vgrid-card-metric-value num" data-metric="physionetScore">
                      {formatScore(m.physionetScore)}
                    </span>
                  </dd>
                </dl>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

// ── Metrics table (every condition) ───────────────────────────────────

function MetricCells({ m }: { m: GridMetrics }) {
  return (
    <>
      <td className="vgrid-td vgrid-td-split-start num" data-metric="falseAlarmsCaught">
        {formatPercent(m.falseAlarmsCaught)}
      </td>
      <td
        className="vgrid-td vgrid-td-missed num"
        data-metric="trueAlarmsMissed"
        data-missed={m.trueAlarmsMissed > 0 ? "true" : "false"}
      >
        {m.missedText}
      </td>
      <td className="vgrid-td num" data-metric="physionetScore">
        {formatScore(m.physionetScore)}
      </td>
    </>
  );
}

function MetricsTable({ rows }: { rows: GridRow[] }) {
  return (
    <section className="vgrid-metrics panel" aria-labelledby="vgrid-metrics-title">
      <h2 id="vgrid-metrics-title" className="dossier-heading vgrid-section-title">
        {t("grid.metricsTitle")}
      </h2>
      <table className="vgrid-table">
        <thead>
          <tr>
            <th rowSpan={3} scope="col" className="vgrid-th vgrid-th-condition">
              {t("grid.condition")}
            </th>
            {FILTERS.map((f) => (
              <th key={f} colSpan={6} scope="colgroup" className="vgrid-th vgrid-th-filter" data-filter={f}>
                {filterText(f)}
              </th>
            ))}
          </tr>
          <tr>
            {FILTERS.flatMap((f) =>
              SPLIT_ORDER.map((s) => (
                <th key={`${f}-${s}`} colSpan={3} scope="colgroup" className="vgrid-th vgrid-th-split">
                  {splitText(s)}
                </th>
              )),
            )}
          </tr>
          <tr>
            {FILTERS.flatMap((f) =>
              SPLIT_ORDER.flatMap((s) => [
                <th key={`${f}-${s}-c`} scope="col" className="vgrid-th vgrid-th-metric vgrid-td-split-start">
                  {t("metric.falseAlarmsCaught")}
                </th>,
                <th key={`${f}-${s}-m`} scope="col" className="vgrid-th vgrid-th-metric">
                  {t("metric.trueAlarmsMissed")}
                </th>,
                <th key={`${f}-${s}-p`} scope="col" className="vgrid-th vgrid-th-metric">
                  {t("metric.physionetScore")}
                </th>,
              ]),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.condition} data-condition={r.condition}>
              <th scope="row" className="vgrid-th vgrid-th-row">
                {r.conditionText}
              </th>
              {FILTERS.flatMap((f) => SPLIT_ORDER.map((s) => <MetricCells key={`${f}-${s}`} m={r.metrics[s][f]} />))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// ── Record strips with roving focus and a tooltip ─────────────────────

function Strips({ model, onOpenRecord }: { model: GridModel; onOpenRecord: (id: string) => void }) {
  const tooltipId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tabStop, setTabStop] = useState({ strip: 0, index: 0 });
  const [active, setActive] = useState<Active | null>(null);

  // Display order per strip (grouped by split, then expert label).
  const ordered = useMemo(() => model.strips.map((s) => displayCells(s.cells)), [model.strips]);
  const groups = useMemo(() => groupCells(model.strips[0]?.cells ?? []), [model.strips]);
  const stripCount = model.strips.length;
  const cellCount = ordered[0]?.length ?? 0;

  // Each cell needs a 24 px hit area (design-quality), so a strip wraps onto
  // as few lines as fit the measured width. Without a measurement (jsdom, first
  // paint) two lines are assumed.
  const [lines, setLines] = useState(2);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === "undefined" || cellCount === 0) return;
    const fit = () => {
      const width = wrap.clientWidth - STRIP_LABEL_PX;
      if (width <= 0) return;
      let n = 1;
      while (n < cellCount && cellsPerLine(cellCount, n) * CELL_PITCH_PX + GROUP_GAPS_PX > width) n++;
      setLines(n);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [cellCount]);
  const perLine = cellsPerLine(cellCount, lines);
  const headLines = useMemo(() => lineSegments(groups, perLine), [groups, perLine]);

  const activate = useCallback((strip: number, index: number, el: HTMLElement, via: ActivateVia) => {
    const wrap = wrapRef.current;
    let left = 0;
    let bottom = 0;
    if (wrap) {
      const w = wrap.getBoundingClientRect();
      const c = el.getBoundingClientRect();
      const centre = c.left - w.left + c.width / 2;
      left = Math.max(0, Math.min(centre - TOOLTIP_WIDTH / 2, w.width - TOOLTIP_WIDTH));
      bottom = w.bottom - c.top + 8;
    }
    if (via === "focus") setTabStop({ strip, index });
    setActive({ strip, index, via, left, bottom });
  }, []);

  const deactivate = useCallback((via: ActivateVia) => {
    setActive((a) => (a && a.via === via ? null : a));
  }, []);

  const focusCell = (strip: number, index: number) => {
    const el = wrapRef.current?.querySelector<HTMLButtonElement>(
      `button[data-strip="${strip}"][data-index="${index}"]`,
    );
    el?.focus();
  };

  const navigate = (e: KeyboardEvent<HTMLButtonElement>, strip: number, index: number) => {
    let s = strip;
    let i = index;
    switch (e.key) {
      case "ArrowRight":
        i = Math.min(cellCount - 1, index + 1);
        break;
      case "ArrowLeft":
        i = Math.max(0, index - 1);
        break;
      // Up/Down move between visual lines: within the strip first, then into
      // the next/previous strip at the same column.
      case "ArrowDown":
        if (index + perLine < cellCount) i = index + perLine;
        else if (strip < stripCount - 1) {
          s = strip + 1;
          i = index % perLine;
        }
        break;
      case "ArrowUp":
        if (index - perLine >= 0) i = index - perLine;
        else if (strip > 0) {
          s = strip - 1;
          const lastLine = Math.ceil(cellCount / perLine) - 1;
          i = Math.min(cellCount - 1, lastLine * perLine + index);
        }
        break;
      case "Home":
        i = 0;
        break;
      case "End":
        i = cellCount - 1;
        break;
      case "Escape":
        setActive(null);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (s !== strip || i !== index) focusCell(s, i);
  };

  const open = useCallback((cell: GridCell) => onOpenRecord(cell.recordId), [onOpenRecord]);

  const activeCell = active ? (ordered[active.strip]?.[active.index] ?? null) : null;
  const activeStrip = active ? model.strips[active.strip] : undefined;

  return (
    <section className="vgrid-strips panel" aria-labelledby="vgrid-strips-title">
      <header className="vgrid-strips-head">
        <h2 id="vgrid-strips-title" className="dossier-heading vgrid-section-title">
          {t("grid.stripsTitle")}
        </h2>
        <ul className="vgrid-legend" aria-label={t("legend.title")}>
          <li className="vgrid-legend-item">
            <span className="strip-cell vgrid-legend-swatch" data-state="correct" aria-hidden="true" />
            {t("legend.correct")}
          </li>
          <li className="vgrid-legend-item">
            <span className="strip-cell vgrid-legend-swatch" data-state="retainedFalseAlarm" aria-hidden="true" />
            {t("legend.retainedFalseAlarm")}
          </li>
          <li className="vgrid-legend-item is-missed">
            <span className="strip-cell vgrid-legend-swatch" data-state="missedTrueAlarm" aria-hidden="true">
              <span className="strip-glyph">!</span>
            </span>
            {t("legend.missedTrueAlarm")}
          </li>
          <li className="vgrid-legend-hint">{t("legend.cellHint")}</li>
        </ul>
      </header>

      <div
        className="vgrid-strips-body"
        ref={wrapRef}
        onMouseLeave={() => deactivate("hover")}
      >
        {/* Column headers repeat each cell's Split and Expert_Label, which the tooltip also gives. */}
        <div className="strip strip-header" aria-hidden="true">
          <div className="strip-label" />
          <div className="strip-cells">
            {headLines.map((line, l) => (
              <div key={l} className="strip-line">
                {line.map((seg) => (
                  <div key={seg.group.key} className="strip-group-head" style={{ flexGrow: seg.cells.length }}>
                    <span className="strip-group-split">{splitText(seg.group.split)}</span>
                    <span className="strip-group-label">{t(seg.group.label ? "label.true" : "label.false")}</span>
                  </div>
                ))}
                {perLine > lineCount(line) && <span className="strip-pad" style={{ flexGrow: perLine - lineCount(line) }} />}
              </div>
            ))}
          </div>
        </div>

        <div className="strip-rows" role="grid" aria-label={t("grid.stripsLabel")}>
          {model.strips.map((strip, s) => (
            <RecordStrip
              key={strip.condition}
              strip={{ ...strip, cells: ordered[s] ?? [] }}
              stripIndex={s}
              tabStop={tabStop.strip === s ? tabStop.index : null}
              perLine={perLine}
              activeIndex={active && active.strip === s ? active.index : null}
              tooltipId={tooltipId}
              onActivate={activate}
              onDeactivate={deactivate}
              onOpen={open}
              onNavigate={navigate}
            />
          ))}
        </div>

        {active && activeCell && (
          <div
            id={tooltipId}
            role="tooltip"
            className="vgrid-tooltip"
            data-state={activeCell.state}
            style={{ left: active.left, bottom: active.bottom, width: TOOLTIP_WIDTH }}
          >
            <div className="vgrid-tooltip-head">
              <span className="vgrid-tooltip-record num">{activeCell.tooltip.record}</span>
              <span className="vgrid-tooltip-state" data-state={activeCell.state}>
                {activeCell.stateText}
              </span>
            </div>
            <p className="vgrid-tooltip-line num">
              {activeStrip?.conditionText} · {activeCell.tooltip.split}
            </p>
            <p className="vgrid-tooltip-line">{activeCell.tooltip.expertLabel}</p>
            <p className="vgrid-tooltip-verdicts num">
              <span data-verdict={activeCell.banshee.verdict}>{activeCell.tooltip.banshee}</span>
              <span data-verdict={activeCell.naive.verdict}>{activeCell.tooltip.naive}</span>
            </p>
            <p className="vgrid-tooltip-rule">{activeCell.tooltip.rule}</p>
            <p className="vgrid-tooltip-ruleid num">{activeCell.tooltip.ruleId}</p>
            <p className="vgrid-tooltip-hint">{t("grid.openHint")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
