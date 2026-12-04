// Possession_Lab (scene 3). Req 7.3, 7.4, 7.5, 7.6, 7.7, 10.4.
//
// Corrupt one channel of the current record with an engine Grid_Possession and
// compare the Naive_Filter with Banshee on the clean and the possessed record.
// Every verdict, report and beat comes from analysis.ts (i.e. the engine); the
// possession itself is the engine's GRID_POSSESSIONS function. This view only
// loads the record, wires the controls and decides what to show and play.
//
// Verdicts are revealed immediately (no step-by-step sequence), so the
// Expert_Label is shown together with them and never before.

import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioEngine } from "../audio/AudioEngine";
import { MonitorCanvas, type PossessedSegment } from "../components/MonitorCanvas";
import { PossessionControls } from "../components/PossessionControls";
import { RecordPicker } from "../components/RecordPicker";
import { VerdictMatrix, type MatrixCell } from "../components/VerdictMatrix";
import { WitnessCard } from "../components/WitnessCard";
import { analyse, analysePossessed, type AnalysisResult, type PossessedAnalysis } from "../data/analysis";
import { loadManifest, loadRecord, type DataStore } from "../data/dataStore";
import type { Manifest } from "../data/manifest";
import { manifestUrl } from "../data/paths";
import type { ProcessedRecord, Verdict } from "../engine/index";
import type { AppAction } from "../state";
import { t } from "../strings";
import { shouldWailLab } from "../ui/labGate";
import { toPossessionConfig, type LabPossession } from "../ui/possessionConfig";
import { ONSET_CURSOR_SEC } from "../ui/replay";
import { useReducedMotion } from "../ui/useReducedMotion";

/** The audio the Lab needs. playWail is optional so shell stand-ins stay valid. */
export type LabAudio = Pick<AudioEngine, "stopAll"> & Partial<Pick<AudioEngine, "playWail">>;

export interface PossessionLabProps {
  selectedRecordId: string | null;
  possession: LabPossession;
  dispatch: (action: AppAction) => void;
  audio: LabAudio;
  /** Defaults to the session store; tests pass their own. */
  store?: DataStore;
}

const sessionStore: DataStore = { loadManifest, loadRecord };
const NO_BEATS: Readonly<Record<string, readonly number[]>> = Object.freeze({});
const reasonOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "reason" in e && typeof (e as { reason: unknown }).reason === "string"
    ? (e as { reason: string }).reason
    : e instanceof Error
      ? e.message
      : String(e);

const PENDING: MatrixCell = { kind: "pending" };

const verdictToken = (v: Verdict | null): string =>
  v === null ? t("witness.noValue") : t(v === "RETAIN" ? "verdict.retain" : "verdict.suppress");

function cellsOf(result: AnalysisResult | PossessedAnalysis | null): { naive: MatrixCell; banshee: MatrixCell } {
  if (result === null) return { naive: PENDING, banshee: PENDING };
  if (!result.ok) {
    const err: MatrixCell = { kind: "error", message: result.message };
    return { naive: err, banshee: err };
  }
  return {
    naive: { kind: "verdict", verdict: result.naive.verdict },
    banshee: { kind: "verdict", verdict: result.verdict },
  };
}

export function PossessionLab({ selectedRecordId, possession, dispatch, audio, store = sessionStore }: PossessionLabProps) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [manifestAttempt, setManifestAttempt] = useState(0);
  const [shown, setShown] = useState<ProcessedRecord | null>(null);
  const [loadError, setLoadError] = useState<{ id: string; reason: string } | null>(null);

  const shownRef = useRef<ProcessedRecord | null>(shown);
  shownRef.current = shown;

  // ── Manifest ──────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    setManifestError(null);
    store.loadManifest().then(
      (m) => alive && setManifest(m),
      (e: unknown) => alive && setManifestError(reasonOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [store, manifestAttempt]);

  // No record chosen yet: start on the first true asystole record (the Lab's
  // point), else the first record. The label is used for picking only.
  useEffect(() => {
    if (selectedRecordId !== null || !manifest) return;
    const first = manifest.records.find((r) => r.label) ?? manifest.records[0];
    if (first) dispatch({ type: "selectRecord", id: first.recordId, autoplay: false });
  }, [manifest, selectedRecordId, dispatch]);

  // ── Lazy record load; a failure keeps the previous record usable ──
  useEffect(() => {
    if (selectedRecordId === null || shownRef.current?.recordId === selectedRecordId) return;
    const id = selectedRecordId;
    let alive = true;
    store.loadRecord(id).then(
      (rec) => {
        if (alive) setShown(rec);
      },
      (e: unknown) => {
        if (!alive) return;
        setLoadError({ id, reason: reasonOf(e) });
        const prev = shownRef.current;
        if (prev && prev.recordId !== id) dispatch({ type: "selectRecord", id: prev.recordId, autoplay: false });
      },
    );
    return () => {
      alive = false;
    };
  }, [selectedRecordId, store, dispatch]);

  // ── Engine analysis (memoized in analysis.ts) ─────────────────────
  const config = toPossessionConfig(possession);
  const validConfig = shown && config && shown.channels.some((c) => c.name === config.channel) ? config : null;
  const clean = shown ? analyse(shown) : null;
  const possessed = shown && validConfig ? analysePossessed(shown, validConfig) : null;

  const entry = manifest?.records.find((r) => r.recordId === shown?.recordId) ?? null;
  const label = entry ? entry.label : null;
  const naivePossessed = possessed?.ok ? possessed.naive.verdict : null;
  const bansheePossessed = possessed?.ok ? possessed.verdict : null;
  const headline = shouldWailLab(label, naivePossessed, bansheePossessed);
  const verdictShown = clean?.ok === true || possessed?.ok === true;
  const reducedMotion = useReducedMotion();

  // ── Audio (Req 7.6, 10.4, 10.6) ───────────────────────────────────
  // The wail plays once per transition into the headline state for a record
  // and possession family (so scene 3's noise step and ghost-pulse step each
  // wail), not on every rerender or slider step that keeps the state. Leaving
  // the state silences it; leaving the view silences it.
  const headlineKey = headline && shown && validConfig ? `${shown.recordId}|${validConfig.family}` : null;
  const wailedFor = useRef<string | null>(null);
  useEffect(() => {
    if (headlineKey === null) {
      if (wailedFor.current !== null) {
        wailedFor.current = null;
        audio.stopAll();
      }
      return;
    }
    if (wailedFor.current !== headlineKey) {
      wailedFor.current = headlineKey;
      audio.stopAll();
      audio.playWail?.();
    }
  }, [headlineKey, audio]);
  useEffect(() => () => audio.stopAll(), [audio]);

  const onSelect = useCallback(
    (id: string) => {
      setLoadError(null);
      dispatch({ type: "selectRecord", id, autoplay: false });
    },
    [dispatch],
  );

  // ── Monitor: the possessed record when there is one, else the clean record ──
  const monitorRecord = possessed?.possessed ?? shown;
  const monitorBeats =
    possessed?.possessed != null
      ? possessed.ok
        ? possessed.beats
        : NO_BEATS
      : clean?.ok
        ? clean.beats
        : NO_BEATS;
  const segment: PossessedSegment | null =
    validConfig && possessed?.possessed ? { channel: validConfig.channel, startSec: validConfig.startSec } : null;

  const caption = validConfig
    ? `${t(`possession.${validConfig.family}`)} · ${validConfig.channel} · ${t("lab.startValue", {
        sec: (ONSET_CURSOR_SEC - validConfig.startSec).toFixed(1),
      })}`
    : undefined;

  const cleanCells = cellsOf(clean);
  const possessedCells = cellsOf(possessed);
  const possessedReport =
    possessed?.ok && validConfig
      ? (possessed.explanation.channelReports.find((r) => r.name === validConfig.channel) ?? null)
      : null;

  return (
    <div className="lab" data-headline={headline ? "true" : "false"} data-motion={reducedMotion ? "reduced" : "full"}>
      {/* Red edge and headline: pulse and reveal only with motion allowed; static colour under Reduced_Motion. */}
      <div
        className={reducedMotion ? "ward-edge" : "ward-edge is-pulsing"}
        data-edge={headline ? "retain" : "none"}
        aria-hidden="true"
      />

      {headline && (
        <div className={reducedMotion ? "lab-headline" : "lab-headline is-revealing"} role="alert">
          <span className="lab-headline-dot" aria-hidden="true" />
          <p className="lab-headline-text">{t("lab.headline")}</p>
          <span className="lab-headline-chips num">
            <span className="lab-headline-chip is-naive">
              {t("tooltip.naive", { verdict: verdictToken(naivePossessed) })}
            </span>
            <span className="lab-headline-chip is-banshee">
              {t("tooltip.banshee", { verdict: verdictToken(bansheePossessed) })}
            </span>
          </span>
        </div>
      )}

      <aside className="lab-side">
        {/* Controls first: they stay above the fold on short screens; the record list takes the rest and scrolls. */}
        <PossessionControls channels={shown?.channels ?? []} config={possession} dispatch={dispatch} />
        {manifestError !== null ? (
          <section className="panel ward-error" role="alert">
            <p className="ward-error-title dossier-heading">{t("error.title")}</p>
            <p className="ward-error-detail">{t("error.manifest", { url: manifestUrl(), reason: manifestError })}</p>
            <button type="button" className="ctl" onClick={() => setManifestAttempt((n) => n + 1)}>
              {t("error.retry")}
            </button>
          </section>
        ) : (
          <RecordPicker manifest={manifest} selectedId={selectedRecordId} onSelect={onSelect} />
        )}
      </aside>

      <section className="lab-centre" aria-label={t("nav.lab")}>
        <header className="ward-status">
          <div className="ward-bed">
            <span className="ward-bed-id num">{shown?.recordId ?? t("witness.noValue")}</span>
            {shown && (
              <span className="ward-bed-roles">
                {shown.channels.map((ch) => (
                  <span
                    key={ch.name}
                    className={`role-chip role-${ch.role.toLowerCase()}${segment?.channel === ch.name ? " is-possessed" : ""}`}
                  >
                    {ch.name}
                  </span>
                ))}
              </span>
            )}
          </div>
          {caption && segment && <span className="lab-status-possession num">{caption}</span>}
        </header>

        {loadError && (
          <div className="ward-banner" role="alert">
            <span>{t("error.record", { id: loadError.id, reason: loadError.reason })}</span>
            <button type="button" className="ctl ctl-small" onClick={() => setLoadError(null)}>
              {t("error.dismiss")}
            </button>
          </div>
        )}

        <div className="ward-monitor">
          {monitorRecord ? (
            <MonitorCanvas
              record={monitorRecord}
              beats={monitorBeats}
              playing={false}
              speed={1}
              cursorOverride={ONSET_CURSOR_SEC}
              possessed={segment}
            />
          ) : (
            <div className="monitor ward-monitor-empty">
              <p className="case-note">
                {selectedRecordId ? t("ward.loadingRecord", { id: selectedRecordId }) : t("picker.loading")}
              </p>
            </div>
          )}
          {shown && shown.recordId !== selectedRecordId && selectedRecordId && (
            <p className="ward-loading num" aria-live="polite">
              {t("ward.loadingRecord", { id: selectedRecordId })}
            </p>
          )}
        </div>

        <VerdictMatrix
          naiveClean={cleanCells.naive}
          bansheeClean={cleanCells.banshee}
          naivePossessed={possessedCells.naive}
          bansheePossessed={possessedCells.banshee}
          possessedCaption={caption}
        />
      </section>

      <aside className="lab-report">
        <section className="case-file panel" aria-label={t("lab.possessedWitness")}>
          <header className="case-head">
            <span className="dossier-heading">{t("lab.possessedWitness")}</span>
            <h2 className="case-number num">
              {t("report.caseNumber", { id: shown?.recordId ?? selectedRecordId ?? t("witness.noValue") })}
            </h2>
          </header>
          <div className="case-body">
            {possessed === null && <p className="case-note">{shown ? t("lab.intro") : t("lab.noRecord")}</p>}
            {possessed !== null && !possessed.ok && (
              <div className="case-error" role="alert">
                <p className="case-error-title">{t("verdict.engineError")}</p>
                <p className="case-error-detail">{possessed.message}</p>
              </div>
            )}
            {possessed?.ok && (
              <>
                {possessedReport && (
                  <section className="case-section" aria-label={t("report.witnesses")}>
                    <h3 className="dossier-heading">{t("report.witnesses")}</h3>
                    <WitnessCard report={possessedReport} className="is-possessed" />
                  </section>
                )}
                <section className="case-section" aria-label={t("report.rule")}>
                  <h3 className="dossier-heading">{t("report.rule")}</h3>
                  <p className="case-rule-text">{possessed.explanation.rule.text}</p>
                  <p className="case-rule-id num">{t("report.ruleId", { id: possessed.explanation.rule.id })}</p>
                </section>
              </>
            )}
          </div>
          {/* The expert label is the answer key: shown only together with a verdict. */}
          {label !== null && verdictShown && (
            <footer className="case-label">{t(label ? "label.expertTrue" : "label.expertFalse")}</footer>
          )}
        </section>
      </aside>
    </div>
  );
}
