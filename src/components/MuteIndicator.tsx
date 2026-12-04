import type { AudioStatus } from "../audio/AudioEngine";
import { t, type StringKey } from "../strings";

/** Status shown before unlock() settles is "pending": the indicator reports the mute flag. */
export type IndicatorStatus = AudioStatus | "pending";

/** Text key for the TopBar mute indicator (Req 10.5; design "Error Handling": unavailable). */
export function muteLabelKey(status: IndicatorStatus, muted: boolean): StringKey {
  // "locked" after unlock settled means the browser refused to resume the context.
  if (status === "unavailable" || status === "locked") return "mute.unavailable";
  return muted ? "mute.muted" : "mute.on";
}

interface MuteIndicatorProps {
  status: IndicatorStatus;
  muted: boolean;
  onToggle: () => void;
}

export function MuteIndicator({ status, muted, onToggle }: MuteIndicatorProps) {
  const key = muteLabelKey(status, muted);
  const unavailable = key === "mute.unavailable";
  return (
    <button
      type="button"
      className="mute-indicator"
      data-state={unavailable ? "unavailable" : muted ? "muted" : "on"}
      aria-pressed={unavailable ? undefined : muted}
      disabled={unavailable}
      title={unavailable ? undefined : t("mute.toggleHint")}
      onClick={onToggle}
    >
      <SpeakerIcon crossed={unavailable || muted} />
      <span className="mute-indicator-text">{t(key)}</span>
      {unavailable ? null : (
        <kbd className="mute-indicator-key" aria-hidden="true">
          M
        </kbd>
      )}
    </button>
  );
}

function SpeakerIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg className="mute-indicator-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" />
      {crossed ? (
        <path d="M11 6l4 4M15 6l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      ) : (
        <path d="M11 5.5a3.5 3.5 0 0 1 0 5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}
