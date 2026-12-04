import { useCallback, useEffect, useReducer, useState } from "react";
import { audioEngine as sharedAudio, type AudioEngine } from "./audio/AudioEngine";
import { Footer } from "./components/Footer";
import { MuteIndicator, type IndicatorStatus } from "./components/MuteIndicator";
import { TopBar } from "./components/TopBar";
import { appReducer, initialState, type AppAction, type AppState, type ShellView } from "./state";
import { t, type StringKey } from "./strings";
import { hotkeyFor } from "./ui/hotkeys";
import { StartScreen } from "./views/StartScreen";
import { PossessionLab } from "./views/PossessionLab";
import { WardView } from "./views/WardView";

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

export function App({ initial = initialState, audio = sharedAudio }: AppProps) {
  const [state, dispatch] = useReducer(appReducer, initial);
  // "pending" until unlock() settles; then whatever the engine reports.
  const [audioStatus, setAudioStatus] = useState<IndicatorStatus>(
    audio.status === "locked" ? "pending" : audio.status,
  );

  const toggleMute = useCallback(() => dispatch({ type: "toggleMute" }), []);

  // Keep the engine's master gain in step with the mute flag (Req 10.5).
  useEffect(() => {
    audio.setMuted(state.muted);
  }, [audio, state.muted]);

  // The app's only keydown listener. Ignores editable targets (Req 12.7).
  const view = state.view;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
  }, [toggleMute, view]);

  const enterWard = () => enterWardWith(audio, dispatch, setAudioStatus);

  if (state.view === "start") {
    return <StartScreen onEnter={enterWard} />;
  }

  return (
    <div className="shell" data-view={state.view}>
      <TopBar
        view={state.view}
        onSelect={(view) => {
          audio.stopAll();
          dispatch({ type: "setView", view });
        }}
        trailing={<MuteIndicator status={audioStatus} muted={state.muted} onToggle={toggleMute} />}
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
        ) : (
          <ViewSwitch view={state.view} />
        )}
      </main>
      <Footer />
    </div>
  );
}

function ViewSwitch({ view }: { view: Exclude<ShellView, "ward" | "lab"> }) {
  // Each case is replaced by its real view: grid 7.6, horde 9.4.
  switch (view) {
    case "grid":
      return <ViewPlaceholder titleKey="grid.title" bodyKey="grid.missing" />;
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
