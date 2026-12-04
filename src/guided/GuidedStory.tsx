// Guided_Story (guided-experience Req 1, 3). The default landing experience.
// Owns no state of its own beyond loaded data: the step, phase, case and fault
// live in AppState.guided and change only through guided/* actions. Each step
// is a component chosen by the switch below; tasks 5-7 fill in the later steps.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { audioEngine, type AudioEngine } from "../audio/AudioEngine";
import { Footer } from "../components/Footer";
import { MuteIndicator, type IndicatorStatus } from "../components/MuteIndicator";
import { GRID_CONDITION, ONSET_SEC, type Explanation, type ProcessedRecord } from "../engine/index";
import { analysePossessed, possessionKey, type Analysis, type PossessionConfig, type PossessionFamily } from "../data/analysis";
import type { AppAction, GuidedState, GuidedStep } from "../state";
import { isPostVerdict } from "../state";
import { t, type StringKey } from "../strings";
import { annotationsFor, channelEvidence, faultedLabel, type Annotation, type ChannelEvidence } from "./annotationModel";
import { faultTarget } from "./alibiChannel";
import { sessionCases, type CaseOutcome, type CaseStore } from "./caseStore";
import { ExpertModeControl } from "./ExpertMode";
import { LiveRegion, useAnnouncer } from "./LiveRegion";
import { liveTiming } from "./liveTiming";
import {
  faultExplanation,
  problemStatistic,
  reasonLine,
  summaryAnnotation,
  verdictHeadline,
  type ProblemStatistic,
} from "./plainText";
import { RecordPicker, type PickerEntry } from "./RecordPicker";
import { STORY_TIMELINE } from "./storyTimeline";
import { ChallengeStep, faultName } from "./steps/ChallengeStep";
import { InvestigationStep } from "./steps/InvestigationStep";
import { MonitorStage } from "./steps/MonitorStage";
import { ProblemStep } from "./steps/ProblemStep";
import { REPLAY_PHASE, ReplayStep } from "./steps/ReplayStep";
import { VerdictScreen } from "./steps/VerdictScreen";
import { sensorName } from "./vocabulary";
import "./guided.css";

/** The sounds the story plays. Play calls are optional so a stand-in can stay silent. */
export type GuidedAudio = Pick<AudioEngine, "stopAll"> & Partial<Pick<AudioEngine, "playAlarmTone" | "stopAlarmTone" | "playWail">>;

export interface GuidedStoryProps {
  guided: GuidedState;
  dispatch: (action: AppAction) => void;
  audioStatus: IndicatorStatus;
  muted: boolean;
  onToggleMute: () => void;
  /** Unlocks audio inside the gesture, then starts the Replay_Step (Req 1.3). */
  onPlay: () => void;
  /** Opens Expert_Mode; after the verdict, on the current Story_Case (Req 15.5). */
  onOpenExpert: (recordId: string | null) => void;
  /** Defaults to the session cache; tests pass their own. */
  cases?: CaseStore;
  /** Defaults to the app-wide Audio_Engine; tests pass a stand-in. */
  audio?: GuidedAudio;
}

/** Plain error text for a failed load (Req 21.5). */
export function caseErrorText(outcome: Extract<CaseOutcome, { status: "error" }>): string {
  const key: StringKey =
    outcome.kind === "manifest" ? "guided.error.manifest" : outcome.kind === "engine" ? "guided.error.engine" : "guided.error.record";
  return t(key, { reason: outcome.reason });
}

export function GuidedStory({
  guided,
  dispatch,
  audioStatus,
  muted,
  onToggleMute,
  onPlay,
  onOpenExpert,
  cases = sessionCases,
  audio = audioEngine,
}: GuidedStoryProps) {
  const [statistic, setStatistic] = useState<ProblemStatistic | null>(null);
  const [pickerRecords, setPickerRecords] = useState<readonly PickerEntry[] | null>(null);
  // The outcome is tagged with the caseId it was asked for and the record it
  // resolved to, so a new selection never shows the previous record.
  const [loaded, setLoaded] = useState<{ key: string | null; recordId: string | null; outcome: CaseOutcome } | null>(
    null,
  );
  const { message, announce } = useAnnouncer();

  // Problem_Statistic and the Recording_Picker list from manifest.json, as soon as it arrives (Req 1.2, 9.2, A2.2).
  useEffect(() => {
    let alive = true;
    cases.manifest().then(
      (m) => {
        if (!alive) return;
        setStatistic(problemStatistic(m));
        // Only id and sensors reach the picker: never label or split (A2.2).
        setPickerRecords(m.records.map((r) => ({ recordId: r.recordId, channels: r.channels })));
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [cases]);

  // Load and analyse the Selected_Record with the engine every session (Req 2.2, 2.8, A3.1).
  // Before the first selection (caseId null) this is the runtime-verified Default_Case (A2.4).
  const { caseId } = guided;
  useEffect(() => {
    let alive = true;
    const p = caseId === null ? cases.defaultCase() : cases.recordCase(caseId);
    p.then((o) => {
      if (!alive) return;
      const recordId = o.status === "ready" ? o.verified.record.recordId : null;
      setLoaded({ key: caseId, recordId, outcome: o });
      dispatch(
        o.status === "error"
          ? { type: "guided/case", status: "error", message: caseErrorText(o) }
          : { type: "guided/case", status: o.status, recordId },
      );
    });
    return () => {
      alive = false;
    };
  }, [cases, caseId, dispatch]);

  const outcome =
    loaded !== null && (loaded.key === caseId || (caseId !== null && loaded.recordId === caseId)) ? loaded.outcome : null;
  // Only a complete engine Analysis can drive the monitor; anything else shows the plain placeholder.
  const story = outcome?.status === "ready" && outcome.verified.analysis?.ok === true ? outcome.verified : null;
  const caseRecordId = story?.record.recordId ?? null;
  const evidence = useMemo(
    () => (story ? channelEvidence(story.record, story.analysis.explanation, story.analysis.beats) : []),
    [story],
  );
  // Live proof of analysis (Req A5): measured once per record in this session, the first time it is shown.
  const timing = useMemo(() => (story ? liveTiming(story.record) : null), [story]);

  // Challenge_Step: the faulted record, built and judged by the engine through the
  // adapter (Req 10.4). The clean record is never mutated (Req 10.8).
  const { fault } = guided;
  const faultedRun = useMemo(
    () =>
      story && fault && story.record.channels.some((c) => c.name === fault.channel)
        ? analysePossessed(story.record, fault)
        : null,
    [story, fault],
  );
  const faultedOk = faultedRun?.ok ? faultedRun : null;
  const faultTiming = useMemo(
    () => (faultedOk && fault ? liveTiming(faultedOk.possessed, possessionKey(fault)) : null),
    [faultedOk, fault],
  );
  const faultText = useMemo(
    () =>
      story && faultedOk && fault
        ? faultExplanation({
            clean: { verdict: story.analysis.verdict, explanation: story.analysis.explanation },
            faulted: { verdict: faultedOk.verdict, explanation: faultedOk.explanation },
            target: fault.channel,
          }).text
        : null,
    [story, faultedOk, fault],
  );
  const faultError = faultedRun && !faultedRun.ok ? t("guided.error.engine", { reason: faultedRun.detail }) : null;
  const faultedEvidence = useMemo(
    () => (faultedOk ? channelEvidence(faultedOk.possessed, faultedOk.explanation, faultedOk.beats) : null),
    [faultedOk],
  );

  const { step, phase } = guided;

  // The original monitor alarm, once per run: tone plus "Alarm: heart stopped" (Req 3.4, 16.4).
  const onOnset = useCallback(() => {
    if (step !== "replay" || phase !== REPLAY_PHASE.sweep) return;
    dispatch({ type: "guided/phase", phase: REPLAY_PHASE.alarm });
    audio.playAlarmTone?.();
    announce(t("guided.alarm.announce"));
  }, [step, phase, dispatch, audio, announce]);

  // Skip reaches the Verdict_Step with nothing still sounding; the verdict's own
  // audio then plays exactly as after an unskipped run (Req 3.9, 19.3).
  const onSkip = useCallback(() => {
    audio.stopAll();
    dispatch({ type: "guided/skipToVerdict" });
  }, [audio, dispatch]);

  // Verdict_Headline and Reason_Line, announced once per arrival at the verdict (Req 16.3).
  // Keyed only by the arrival: a new audio or announcer identity must never replay the wail.
  const explanation = story?.analysis.explanation ?? null;
  const verdict = story?.analysis.verdict ?? null;
  const arrivalSinks = useRef({ audio, announce });
  arrivalSinks.current = { audio, announce };
  useEffect(() => {
    if (step !== "verdict" || explanation === null || verdict === null) return;
    const sinks = arrivalSinks.current;
    sinks.announce(t("guided.verdict.announce", { headline: verdictHeadline(verdict), reason: reasonLine(explanation).text }));
    // The Banshee_Wail sounds only on RETAIN (Req 4.9, 19.2); SUPPRESS ends the alarm tone, as in the Ward.
    if (verdict === "RETAIN") sinks.audio.playWail?.();
    else sinks.audio.stopAlarmTone?.();
  }, [step, explanation, verdict]);

  // "Check again" restarts the same recording from the replay, in silence (Req 3.10, A4.4, 19.3).
  const onReplay = useCallback(() => {
    audio.stopAll();
    dispatch({ type: "guided/replay" });
  }, [audio, dispatch]);

  // Choose a recording: back to the landing for it, in silence (A2.2, A2.3, 19.3).
  const onSelectRecord = useCallback(
    (id: string) => {
      audio.stopAll();
      dispatch({ type: "guided/selectRecord", id });
    },
    [audio, dispatch],
  );

  // A Guided_Fault: GRID_CONDITION start, strength, seed and ghost parameters (Req 10.4,
  // Assumption 5). The engine runs at once, so the result, its announcement and the
  // wail on RETAIN follow inside the same click (Req 10.5, 10.9, 11.10, 19.3).
  const onApplyFault = useCallback(
    (family: PossessionFamily, channel: string) => {
      if (!story) return;
      audio.stopAll();
      const config: PossessionConfig = {
        channel,
        family,
        startSec: GRID_CONDITION.startSec,
        strength: GRID_CONDITION.strength,
        seed: GRID_CONDITION.seed,
        ghost: { rateBpm: GRID_CONDITION.ghost.rateBpm, jitter: GRID_CONDITION.ghost.jitter },
      };
      dispatch({ type: "guided/applyFault", fault: config });
      const run = analysePossessed(story.record, config);
      if (!run.ok) return;
      const text = faultExplanation({
        clean: { verdict: story.analysis.verdict, explanation: story.analysis.explanation },
        faulted: { verdict: run.verdict, explanation: run.explanation },
        target: channel,
      }).text;
      // The Fault_Explanation names the new or unchanged Verdict_Headline itself.
      announce(text);
      if (run.verdict === "RETAIN") audio.playWail?.();
      else audio.stopAlarmTone?.();
    },
    [story, audio, dispatch, announce],
  );

  // Reset restores the clean recording, verdict and explanation, in silence (Req 10.7, 19.3).
  const onResetFault = useCallback(() => {
    audio.stopAll();
    dispatch({ type: "guided/resetFault" });
    if (story) {
      announce(
        t("guided.verdict.announce", {
          headline: verdictHeadline(story.analysis.verdict),
          reason: reasonLine(story.analysis.explanation).text,
        }),
      );
    }
  }, [story, audio, dispatch, announce]);

  // The Expert_Label is looked up only while the Expert_Reveal is open (Req 12.1).
  const expertLabel =
    guided.expertReveal && isPostVerdict(step) && outcome?.status === "ready" && caseRecordId !== null
      ? (outcome.manifest.records.find((r) => r.recordId === caseRecordId)?.label ?? null)
      : null;

  return (
    <div className="guided" data-step={guided.step}>
      <header className="guided-chrome">
        <div className="guided-chrome-brand">
          {guided.step === "problem" ? null : <span className="wordmark guided-chrome-wordmark">{t("brand.wordmark")}</span>}
        </div>
        <div className="guided-chrome-controls">
          <MuteIndicator status={audioStatus} muted={muted} onToggle={onToggleMute} />
          <ExpertModeControl
            open={false}
            onToggle={() => onOpenExpert(isPostVerdict(guided.step) ? caseRecordId : null)}
          />
        </div>
      </header>
      <main className="guided-main" id="main">
        {renderStep(guided, {
          problem: () => (
            <ProblemStep
              statistic={statistic}
              caseStatus={guided.caseStatus}
              caseMessage={guided.caseMessage}
              record={outcome?.status === "ready" ? outcome.verified.record : null}
              onPlay={onPlay}
              picker={picker(false)}
            />
          ),
          ...(story
            ? {
                replay: () => renderStage(story, evidence),
                investigation: () => renderStage(story, evidence),
                verdict: () => renderVerdict(story, evidence),
                reasoning: () => renderVerdict(story, evidence),
              }
            : {}),
        })}
      </main>
      <LiveRegion message={message} />
      <Footer />
    </div>
  );

  /** The Recording_Picker over every manifest record (A2.2, A2.3). */
  function picker(compact: boolean): ReactNode {
    return (
      <RecordPicker
        records={pickerRecords}
        selectedId={caseId ?? caseRecordId}
        onSelect={onSelectRecord}
        compact={compact}
      />
    );
  }

  /** Verdict_Step and Reasoning_Step share one screen, so the headline keeps its place and focus. */
  function renderVerdict(s: { record: ProcessedRecord; analysis: Analysis }, ev: readonly ChannelEvidence[]): ReactNode {
    const clean = s.analysis;
    // While a Guided_Fault is applied, the screen shows the engine's result on the faulted record (Req 10.5).
    const shown = faultedOk ?? clean;
    const shownRecord = faultedOk?.possessed ?? s.record;
    const shownEv = faultedEvidence ?? ev;
    const ex = shown.explanation;
    const annotations = annotationsFor({ step: "verdict" }, shownEv, ex);
    const applied = fault && faultedRun ? { family: fault.family, channel: fault.channel } : null;
    return (
      <VerdictScreen
        step={step === "reasoning" ? "reasoning" : "verdict"}
        record={shownRecord}
        beats={shown.beats}
        verdict={shown.verdict}
        cleanVerdict={clean.verdict}
        explanation={ex}
        annotations={
          faultedOk && fault ? [faultedLabel(fault.channel, faultName(fault.family)), ...annotations] : annotations
        }
        altText={canvasAlt(shownEv, ex, shownEv.length - 1)}
        expertLabel={expertLabel}
        expertOpen={guided.expertReveal}
        onToggleExpert={() => dispatch({ type: "guided/toggleExpertReveal" })}
        onReplay={onReplay}
        onAdvance={() => dispatch({ type: "guided/advance" })}
        timing={faultedOk ? faultTiming : timing}
        possessed={faultedOk && fault ? { channel: fault.channel, startSec: fault.startSec } : null}
        picker={picker(true)}
        challenge={
          <ChallengeStep
            key={s.record.recordId}
            channels={s.record.channels}
            defaultTarget={faultTarget(clean.explanation, s.record)}
            applied={applied}
            explanation={faultText}
            error={faultError}
            onApply={onApplyFault}
            onReset={onResetFault}
          />
        }
      />
    );
  }

  /** Replay and investigation share one stage element, so the monitor stays mounted between them. */
  function renderStage(s: { record: ProcessedRecord; analysis: Analysis }, ev: readonly ChannelEvidence[]): ReactNode {
    const replaying = step === "replay";
    const alarm = !replaying || phase >= REPLAY_PHASE.alarm;
    const current = replaying ? null : (ev[Math.min(phase, ev.length - 1)] ?? null);
    const annotations: Annotation[] = replaying
      ? alarm
        ? annotationsFor({ step: "replay" }, ev, s.analysis.explanation)
        : []
      : current
        ? annotationsFor({ step: "investigation", channel: current.report.name }, ev, s.analysis.explanation)
        : [];
    return (
      <MonitorStage
        record={s.record}
        beats={s.analysis.beats}
        playing={replaying}
        speed={STORY_TIMELINE.replaySpeed}
        cursorOverride={replaying ? null : ONSET_SEC}
        onOnset={onOnset}
        annotations={annotations}
        activeChannel={current?.report.name ?? null}
        alarm={alarm}
        altText={canvasAlt(ev, s.analysis.explanation, replaying ? -1 : phase)}
        onSkip={onSkip}
      >
        {replaying ? (
          <ReplayStep phase={phase} onDone={() => dispatch({ type: "guided/advance" })} />
        ) : (
          <InvestigationStep
            evidence={ev}
            explanation={s.analysis.explanation}
            phase={phase}
            onPhase={(p) => dispatch({ type: "guided/phase", phase: p })}
            onDone={() => dispatch({ type: "guided/advance" })}
          />
        )}
      </MonitorStage>
    );
  }
}

/**
 * Canvas text alternative (Req 16.8): per channel, the summary Annotation once
 * that sensor has been questioned (index ≤ `shownUpTo`), otherwise its name.
 */
export function canvasAlt(evidence: readonly ChannelEvidence[], explanation: Explanation, shownUpTo: number): string {
  const parts = evidence.map((ev, i) => {
    const sensor = sensorName(ev.report, explanation.channelReports).plain;
    return i <= shownUpTo ? t("guided.canvas.channelAlt", { sensor, annotation: summaryAnnotation(ev.report) }) : `${sensor}.`;
  });
  return t("guided.canvas.alt", { summary: parts.join(" ") });
}

type StepRenderers = Partial<Record<GuidedStep, () => ReactNode>>;

/** Heading shown by a step that is not built yet (tasks 5-7 replace these). */
const PLACEHOLDER_KEY: Record<GuidedStep, StringKey> = {
  problem: "guided.play",
  replay: "guided.provenance.pending",
  investigation: "guided.investigation.heading",
  verdict: "guided.reasoning.title",
  reasoning: "guided.reasoning.title",
};

function renderStep(guided: GuidedState, steps: StepRenderers): ReactNode {
  const render = steps[guided.step];
  if (render) return render();
  return (
    <section className="guided-step-placeholder" data-step={guided.step} aria-labelledby="guided-step-title">
      <h1 id="guided-step-title" className="guided-step-title">
        {t(PLACEHOLDER_KEY[guided.step])}
      </h1>
    </section>
  );
}
