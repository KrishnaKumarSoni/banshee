// Ward_View: bedside monitor replay, the alibi check and the verdict (scenes 1-2).
// Req 2.1, 2.5, 3.2, 3.3, 4.1, 4.2, 4.4-4.8, 10.4, 10.6, 12.6.
//
// The sequence state lives in the App reducer (src/ui/replay.ts); this view
// owns the timers that advance it, the record loading, and the audio side
// effects. Every verdict, rule, report and beat comes from analysis.ts, i.e.
// from the engine. This view decides nothing.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioEngine } from "../audio/AudioEngine";
import { AlibiReport } from "../components/AlibiReport";
import { BansheeFigure, type BansheePose } from "../components/BansheeFigure";
import { MonitorCanvas } from "../components/MonitorCanvas";
import { RecordPicker } from "../components/RecordPicker";
import { analyse } from "../data/analysis";
import { loadManifest, loadRecord, type DataStore } from "../data/dataStore";
import type { Manifest } from "../data/manifest";
import { manifestUrl } from "../data/paths";
import type { ProcessedRecord } from "../engine/index";
import type { AppAction } from "../state";
import { t } from "../strings";
import {
  alarmRaised,
  nextSequenceStep,
  ONSET_CURSOR_SEC,
  REPLAY_SPEEDS,
  reportVisibility,
  type ReplayState,
} from "../ui/replay";
import { useReducedMotion } from "../ui/useReducedMotion";

/** The audio the Ward needs. Play calls are optional so shell stand-ins stay valid. */
export type WardAudio = Pick<AudioEngine, "stopAll"> & Partial<Pick<AudioEngine, "playAlarmTone" | "stopAlarmTone" | "playWail">>;

export interface WardViewProps {
  selectedRecordId: string | null;
  replay: ReplayState;
  dispatch: (action: AppAction) => void;
  audio: WardAudio;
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

export function WardView({ selectedRecordId, replay, dispatch, audio, store = sessionStore }: WardViewProps) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [manifestAttempt, setManifestAttempt] = useState(0);
  const [shown, setShown] = useState<ProcessedRecord | null>(null);
  const [loadError, setLoadError] = useState<{ id: string; reason: string } | null>(null);

  const shownRef = useRef<ProcessedRecord | null>(shown);
  shownRef.current = shown;
  const runRef = useRef(replay.run);
  runRef.current = replay.run;

  // ── Manifest (Req 2.1) ────────────────────────────────────────────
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

  // First entry: pick the first manifest record so the screen is never empty.
  useEffect(() => {
    const first = manifest?.records[0];
    if (selectedRecordId === null && first) {
      dispatch({ type: "selectRecord", id: first.recordId, autoplay: false });
    }
  }, [manifest, selectedRecordId, dispatch]);

  // ── Lazy record load (Req 2.2, 2.5) ───────────────────────────────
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
        // Keep the previously shown record current and usable.
        const prev = shownRef.current;
        if (prev && prev.recordId !== id) dispatch({ type: "selectRecord", id: prev.recordId, autoplay: false });
      },
    );
    return () => {
      alive = false;
    };
  }, [selectedRecordId, store, dispatch]);

  const result = useMemo(() => (shown ? analyse(shown) : null), [shown]);
  const ready = shown !== null && shown.recordId === selectedRecordId;
  const count = result?.ok ? result.explanation.channelReports.length : 0;
  const raised = alarmRaised(replay.phase);

  // ── Alibi check timers ────────────────────────────────────────────
  useEffect(() => {
    if (!ready) return;
    const step = nextSequenceStep(replay, count);
    if (!step) return;
    const id = window.setTimeout(() => dispatch(step.action), step.delayMs);
    return () => window.clearTimeout(id);
    // Only the fields that matter are listed; `replay` changes identity on every cursor commit.
  }, [ready, replay.phase, replay.revealed, replay.run, count, dispatch]);

  // ── Audio (Req 4.1, 4.6, 4.8, 10.4, 10.6) ─────────────────────────
  // A new sequence silences the previous one. Declared before the play effect
  // so it runs first in the same commit.
  useEffect(() => {
    audio.stopAll();
  }, [audio, replay.run]);
  // Leaving the Ward (view change) silences it.
  useEffect(() => () => audio.stopAll(), [audio]);

  // Once per run. Initialised so that returning to the Ward does not replay sound.
  const alarmRun = useRef(raised ? replay.run : -1);
  const verdictRun = useRef(replay.phase === "verdict" ? replay.run : -1);
  useEffect(() => {
    if (!ready) return;
    if (raised && alarmRun.current !== replay.run) {
      alarmRun.current = replay.run;
      audio.playAlarmTone?.();
    }
    if (replay.phase === "verdict" && verdictRun.current !== replay.run) {
      verdictRun.current = replay.run;
      // The wail plays only for a displayed RETAIN verdict (Req 10.4); it also
      // cancels the repeating alarm tone. SUPPRESS ends the alarm tone instead.
      if (result?.ok && result.verdict === "RETAIN") audio.playWail?.();
      else if (result?.ok && result.verdict === "SUPPRESS") audio.stopAlarmTone?.();
    }
  }, [ready, raised, replay.phase, replay.run, result, audio]);

  // ── Handlers ──────────────────────────────────────────────────────
  const onSelect = useCallback(
    (id: string) => {
      setLoadError(null);
      dispatch({ type: "selectRecord", id, autoplay: true });
    },
    [dispatch],
  );
  const onCursor = useCallback((sec: number) => dispatch({ type: "replay/cursor", sec }), [dispatch]);
  const onOnset = useCallback(() => dispatch({ type: "replay/onset", run: runRef.current }), [dispatch]);

  const entry = manifest?.records.find((r) => r.recordId === shown?.recordId) ?? null;
  const vis = reportVisibility(replay);
  const verdictShown = ready && replay.phase === "verdict" && result?.ok === true;
  const edge = verdictShown ? (result.verdict === "RETAIN" ? "retain" : "suppress") : "none";
  const sweeping = replay.phase === "sweeping" && replay.playing;
  // Banshee figure (Req 4.5, 4.6): rises on RETAIN, sinks on SUPPRESS, hidden otherwise.
  const bansheePose: BansheePose = verdictShown ? (result.verdict === "RETAIN" ? "rise" : "sink") : "hidden";
  const reducedMotion = useReducedMotion();
  const remaining = Math.max(0, ONSET_CURSOR_SEC - replay.cursorSec);
  const progress = Math.min(1, Math.max(0, replay.cursorSec / ONSET_CURSOR_SEC));

  return (
    <div className="ward" data-phase={replay.phase} data-edge={edge} data-motion={reducedMotion ? "reduced" : "full"}>
      {/* RETAIN: red edge. It pulses only with motion allowed; Reduced_Motion keeps the static colour (Req 4.9). */}
      <div className={reducedMotion ? "ward-edge" : "ward-edge is-pulsing"} data-edge={edge} aria-hidden="true" />

      <aside className="ward-picker">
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

      <section className="ward-centre" aria-label={t("nav.ward")}>
        <header className="ward-status">
          <div className="ward-bed">
            <span className="ward-bed-id num">{shown?.recordId ?? t("witness.noValue")}</span>
            {shown && (
              <span className="ward-bed-roles">
                {shown.channels.map((ch) => (
                  <span key={ch.name} className={`role-chip role-${ch.role.toLowerCase()}`}>
                    {ch.name}
                  </span>
                ))}
              </span>
            )}
          </div>
          <div className="alarm-slot">
            {ready && raised ? (
              <div className={reducedMotion ? "alarm-indicator" : "alarm-indicator is-flashing"} role="alert">
                <span className="alarm-indicator-dot" aria-hidden="true" />
                {t("alarm.asystole")}
              </div>
            ) : (
              <div className="alarm-indicator is-off" aria-hidden="true" />
            )}
          </div>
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
          {shown ? (
            <MonitorCanvas
              record={shown}
              beats={result?.ok ? result.beats : NO_BEATS}
              playing={ready && sweeping}
              speed={replay.speed}
              resetKey={replay.run}
              cursorOverride={raised ? ONSET_CURSOR_SEC : null}
              onCursor={onCursor}
              onOnset={onOnset}
            />
          ) : (
            <div className="monitor ward-monitor-empty">
              <p className="case-note">
                {selectedRecordId ? t("ward.loadingRecord", { id: selectedRecordId }) : t("picker.loading")}
              </p>
            </div>
          )}
          {shown && (
            <div className="ward-banshee" aria-hidden="true">
              <BansheeFigure key={`${shown.recordId}:${replay.run}`} pose={bansheePose} reducedMotion={reducedMotion} />
            </div>
          )}
          {shown && !ready && selectedRecordId && (
            <p className="ward-loading num" aria-live="polite">
              {t("ward.loadingRecord", { id: selectedRecordId })}
            </p>
          )}
        </div>

        <div className="ward-controls" role="toolbar" aria-label={t("replay.controls")}>
          <button
            type="button"
            className="ctl ctl-primary"
            onClick={() => dispatch({ type: "replay/toggle" })}
            disabled={!ready}
            aria-keyshortcuts="Space"
          >
            <span className={`ctl-icon ${sweeping ? "is-pause" : "is-play"}`} aria-hidden="true" />
            {t(sweeping ? "replay.pause" : "replay.play")}
          </button>
          <button type="button" className="ctl" onClick={() => dispatch({ type: "replay/restart" })} disabled={!ready}>
            <span className="ctl-icon is-restart" aria-hidden="true" />
            {t("replay.restart")}
          </button>

          <div className="ctl-group" role="group" aria-label={t("replay.speed")}>
            <span className="ctl-group-label">{t("replay.speed")}</span>
            {REPLAY_SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className="ctl ctl-seg num"
                aria-pressed={replay.speed === s}
                onClick={() => dispatch({ type: "replay/speed", speed: s })}
              >
                {t("replay.speedValue", { speed: s })}
              </button>
            ))}
          </div>

          <div className="ctl-progress" role="progressbar" aria-label={t("replay.cursor")}
            aria-valuemin={0} aria-valuemax={ONSET_CURSOR_SEC} aria-valuenow={Math.round(replay.cursorSec * 10) / 10}>
            <span className="ctl-progress-fill" style={{ transform: `scaleX(${progress})` }} />
          </div>
          <span className="ctl-time num">{t("monitor.timeToOnset", { sec: remaining.toFixed(1) })}</span>

          <button
            type="button"
            className="ctl"
            onClick={() => dispatch({ type: "replay/skip", count })}
            disabled={!ready || replay.phase === "verdict"}
          >
            {t("replay.skip")}
            <span className="ctl-icon is-skip" aria-hidden="true" />
          </button>
        </div>
      </section>

      <aside className="ward-report">
        <AlibiReport
          recordId={shown?.recordId ?? selectedRecordId ?? t("witness.noValue")}
          label={entry ? entry.label : null}
          result={ready && vis.showResult ? result : null}
          revealCount={vis.revealCount}
          showRule={vis.showRule}
          showVerdict={vis.showVerdict}
        />
      </aside>
    </div>
  );
}
