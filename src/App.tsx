import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { audioEngine as sharedAudio, type AudioEngine } from "./audio/AudioEngine";
import { Footer } from "./components/Footer";
import { MuteIndicator, type IndicatorStatus } from "./components/MuteIndicator";
import { TopBar } from "./components/TopBar";
import { loadManifest } from "./data/dataStore";
import type { Manifest } from "./data/manifest";
import { appReducer, initialState, type AppAction, type AppState, type ShellView } from "./state";
import { t, type StringKey } from "./strings";
import { hotkeyFor } from "./ui/hotkeys";
import { sessionCases, type CaseStore } from "./guided/caseStore";
import { ExpertMode, ExpertModeControl } from "./guided/ExpertMode";
import { GuidedStory } from "./guided/GuidedStory";
import { sceneActions, sceneKeyFor, sceneNeeds, type Scene } from "./guided/sceneHotkeys";
import { StartScreen } from "./views/StartScreen";
import { PossessionLab } from "./views/PossessionLab";
import { VerificationGrid } from "./views/VerificationGrid";
import { WardView } from "./views/WardView";
import { HordeView } from "./views/HordeView";
import { HORDE_BUDGETS, HORDE_ENABLED } from "./horde/hordeConfig";
import type { StartHorde } from "./horde/hordeClientTypes";
import type { HordeCounterexample } from "./horde/hordeTypes";
import { labHandoffActions } from "./horde/labHandoff";

/**
 * The parts of the Audio_Engine the shell uses; tests pass a stand-in.
 * The play calls are optional so a stand-in without them stays silent.
 */
export type ShellAudio = Pick<AudioEngine, "unlock" | "setMuted" | "status" | "stopAll"> &
  Partial<Pick<AudioEngine, "playAlarmTone" | "playWail">>;

interface AppProps {
  /** For tests and scene presets; defaults to the start screen. */
  initial?: AppState;
  /** Defaults to the app-wide Audio_Engine. */
  audio?: ShellAudio;
  /** Verified Story_Cases; defaults to the session cache. Tests pass their own. */
  cases?: CaseStore;
  /** Horde runner (task 9.1 worker client). Absent: the Horde view shows Unleash disabled. */
  startHorde?: StartHorde | null;
}

/**
 * "Enter the ward" click handler (Req 1.2, 1.3). unlock() runs first and
 * synchronously, so the AudioContext is created inside the user gesture.
 * The view switches at once; the indicator status follows when unlock settles.
 */
export function enterWardWith(
  audio: ShellAudio,
  dispatch: (action: AppAction) => void,
  setStatus: (status: IndicatorStatus) => void,
): Promise<void> {
  const unlocked = audio.unlock();
  dispatch({ type: "enterWard" });
  return unlocked.then(() => setStatus(audio.status));
}

/** Calls unlock() synchronously (inside the current gesture) and reports the status when it settles. */
export function unlockWith(audio: ShellAudio, setStatus: (status: IndicatorStatus) => void): Promise<void> {
  return audio.unlock().then(() => setStatus(audio.status));
}

/**
 * "Check this alarm" handler (guided-experience Req 1.3, A4.2). Replaces the "Enter the
 * ward" gate: unlock() runs first and synchronously inside the click gesture,
 * then the Replay_Step starts. Unavailable audio never blocks the story (Req 19.5).
 */
export function playStoryWith(
  audio: ShellAudio,
  dispatch: (action: AppAction) => void,
  setStatus: (status: IndicatorStatus) => void,
): Promise<void> {
  const unlocked = unlockWith(audio, setStatus);
  dispatch({ type: "guided/advance" });
  return unlocked;
}

export function App({ initial = initialState, audio = sharedAudio, cases = sessionCases, startHorde = null }: AppProps) {
  const [state, dispatch] = useReducer(appReducer, initial);
  // "pending" until unlock() settles; then whatever the engine reports.
  const [audioStatus, setAudioStatus] = useState<IndicatorStatus>(
    audio.status === "locked" ? "pending" : audio.status,
  );

  const toggleMute = useCallback(() => dispatch({ type: "toggleMute" }), []);

  // Latest view and scene step for the async scene hotkeys.
  const sceneRef = useRef({ view: state.view, sceneStep: state.sceneStep });
  sceneRef.current = { view: state.view, sceneStep: state.sceneStep };

  // Scene hotkeys: unlock audio inside the key gesture, then open the scene on
  // its runtime-verified record (no record id is stored for a scene).
  const openScene = useCallback(
    async (scene: Scene) => {
      void unlockWith(audio, setAudioStatus);
      audio.stopAll();
      const need = sceneNeeds(scene);
      const outcome =
        need === null ? null : await (need === "default" ? cases.defaultCase() : cases.firstAsystoleCase());
      const record = outcome?.status === "ready" ? outcome.verified.record : null;
      for (const action of sceneActions(scene, sceneRef.current, record)) dispatch(action);
    },
    [audio, cases],
  );

  // Keep the engine's master gain in step with the mute flag (Req 10.5).
  useEffect(() => {
    audio.setMuted(state.muted);
  }, [audio, state.muted]);

  // The app's only keydown listener. Ignores editable targets (Req 12.7).
  const view = state.view;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // 1-4 open Expert_Mode at the matching scene (guided-experience Req 15.6).
      const scene = sceneKeyFor(event);
      if (scene !== null) {
        event.preventDefault();
        void openScene(scene);
        return;
      }
      const action = hotkeyFor(event);
      if (action === "toggleMute") {
        event.preventDefault();
        toggleMute();
      } else if (action === "togglePlay" && view === "ward") {
        // Space toggles the Sweep in the Ward_View only (Req 12.6).
        event.preventDefault();
        dispatch({ type: "replay/toggle" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleMute, view, openScene]);

  const enterWard = () => enterWardWith(audio, dispatch, setAudioStatus);

  if (state.view === "guided") {
    return (
      <GuidedStory
        guided={state.guided}
        dispatch={dispatch}
        audioStatus={audioStatus}
        muted={state.muted}
        onToggleMute={toggleMute}
        onPlay={() => playStoryWith(audio, dispatch, setAudioStatus)}
        onOpenExpert={(recordId) => {
          void unlockWith(audio, setAudioStatus);
          audio.stopAll();
          dispatch({ type: "openExpert", view: "ward", recordId, autoplay: false });
        }}
        cases={cases}
        audio={audio}
      />
    );
  }

  if (state.view === "start") {
    return <StartScreen onEnter={enterWard} />;
  }

  const closeExpert = () => {
    audio.stopAll();
    dispatch({ type: "closeExpert" });
  };

  return (
    <ExpertMode>
    <div className="shell" data-view={state.view}>
      <TopBar
        view={state.view}
        onSelect={(view) => {
          audio.stopAll();
          dispatch({ type: "setView", view });
        }}
        trailing={
          <>
            <MuteIndicator status={audioStatus} muted={state.muted} onToggle={toggleMute} />
            <ExpertModeControl open onToggle={closeExpert} />
          </>
        }
      />
      <main className="shell-main" id="main">
        {state.view === "ward" ? (
          <WardView
            selectedRecordId={state.selectedRecordId}
            replay={state.replay}
            dispatch={dispatch}
            audio={audio}
          />
        ) : state.view === "lab" ? (
          <PossessionLab
            selectedRecordId={state.selectedRecordId}
            possession={state.possession}
            dispatch={dispatch}
            audio={audio}
          />
        ) : state.view === "grid" ? (
          <GridRoute
            onOpenRecord={(id) => {
              audio.stopAll();
              dispatch({ type: "selectRecord", id, autoplay: false });
              dispatch({ type: "setView", view: "ward" });
            }}
          />
        ) : HORDE_ENABLED ? (
          <HordeRoute
            startHorde={startHorde}
            seed={state.horde.seed}
            onOpenInLab={(cx) => {
              audio.stopAll();
              for (const action of labHandoffActions(cx)) dispatch(action);
            }}
          />
        ) : (
          <ViewSwitch view={state.view} />
        )}
      </main>
      <Footer />
    </div>
    </ExpertMode>
  );
}

/** Loads the manifest (record order only) for the Verification_Grid, which loads its own results. */
function GridRoute({ onOpenRecord }: { onOpenRecord: (id: string) => void }) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => {
    let alive = true;
    // A failed manifest only loses the record order; the grid still shows benchmark order.
    loadManifest().then(
      (m) => alive && setManifest(m),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  return <VerificationGrid manifest={manifest} onOpenRecord={onOpenRecord} />;
}

/** Loads the manifest for Expert_Label lookup (display only) and mounts the Horde_View. */
function HordeRoute({
  startHorde,
  seed,
  onOpenInLab,
}: {
  startHorde: StartHorde | null;
  seed: number;
  onOpenInLab: (cx: HordeCounterexample) => void;
}) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => {
    let alive = true;
    // A failed manifest only loses the label lookup; cards then show "unknown" unless the engine echoes it.
    loadManifest().then(
      (m) => alive && setManifest(m),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  const labelOf = useCallback(
    (id: string) => manifest?.records.find((r) => r.recordId === id)?.label,
    [manifest],
  );
  return (
    <HordeView
      startHorde={startHorde}
      budgets={HORDE_BUDGETS.budgets}
      defaultBudget={HORDE_BUDGETS.defaultBudget}
      seed={seed}
      labelOf={labelOf}
      onOpenInLab={onOpenInLab}
    />
  );
}

function ViewSwitch({ view }: { view: Exclude<ShellView, "ward" | "lab" | "grid"> }) {
  // Replaced by the real Horde view in 9.4.
  switch (view) {
    case "horde":
      return <ViewPlaceholder titleKey="horde.title" bodyKey="horde.intro" />;
  }
}

function ViewPlaceholder({ titleKey, bodyKey }: { titleKey: StringKey; bodyKey: StringKey }) {
  return (
    <section className="view-placeholder panel" aria-labelledby="view-title">
      <div className="flatline" aria-hidden="true" />
      <h1 id="view-title" className="dossier-heading">
        {t(titleKey)}
      </h1>
      <p className="view-placeholder-body">{t(bodyKey)}</p>
    </section>
  );
}
