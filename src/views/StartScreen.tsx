import { t } from "../strings";

interface StartScreenProps {
  /** Must call audio unlock() synchronously, inside the click gesture (Req 1.2). */
  onEnter: () => void;
}

// Decorative ECG trace: a few sinus beats, then the line goes flat. Static geometry.
const TRACE_W = 1200;
const TRACE_H = 120;
const BASE_Y = 72;
const BEATS_END_X = 560;
const BEAT_SPACING = 110;

function beat(x: number): string {
  // P wave, PR segment, QRS complex, ST segment, T wave.
  return [
    `L${x} ${BASE_Y}`,
    `Q${x + 8} ${BASE_Y - 6} ${x + 16} ${BASE_Y}`,
    `L${x + 24} ${BASE_Y}`,
    `L${x + 27} ${BASE_Y + 8}`,
    `L${x + 32} ${BASE_Y - 52}`,
    `L${x + 37} ${BASE_Y + 14}`,
    `L${x + 41} ${BASE_Y}`,
    `L${x + 52} ${BASE_Y}`,
    `Q${x + 62} ${BASE_Y - 14} ${x + 72} ${BASE_Y}`,
  ].join(" ");
}

const TRACE_PATH = (() => {
  const parts = [`M0 ${BASE_Y}`];
  for (let x = 40; x + 72 <= BEATS_END_X; x += BEAT_SPACING) parts.push(beat(x));
  parts.push(`L${TRACE_W} ${BASE_Y}`);
  return parts.join(" ");
})();

/** The "Enter the ward" screen shown first on load (Req 1.1, 1.5). */
export function StartScreen({ onEnter }: StartScreenProps) {
  return (
    <main className="start" aria-labelledby="start-wordmark">
      <div className="start-grid" aria-hidden="true" />

      <div className="start-content">
        <h1 id="start-wordmark" className="wordmark wordmark-hero start-wordmark">
          {t("brand.wordmark")}
        </h1>
        <p className="start-tagline">{t("brand.tagline")}</p>
      </div>

      <div className="start-trace" aria-hidden="true">
        <span className="start-trace-label num">{t("role.ECG")}</span>
        <svg viewBox={`0 0 ${TRACE_W} ${TRACE_H}`} className="start-trace-svg">
          <path className="start-trace-glow" d={TRACE_PATH} pathLength={1} />
          <path className="start-trace-line" d={TRACE_PATH} pathLength={1} />
        </svg>
      </div>

      <div className="start-content start-lower">
        <p className="start-intro">{t("start.intro")}</p>
        {/* A native button: Tab focuses it, Enter and Space activate it (Req 1.5). */}
        <button type="button" className="btn-enter" onClick={onEnter} autoFocus>
          {t("start.enter")}
        </button>
        <p className="start-hint">{t("start.audioHint")}</p>
      </div>

      <footer className="start-footer">
        <p className="start-disclaimer">
          <span className="footer-flag" aria-hidden="true" />
          {t("disclaimer.short")}
        </p>
        <p className="start-attribution">
          {t("attribution.prefix")}{" "}
          <a href={t("attribution.licenseUrl")} target="_blank" rel="noopener noreferrer">
            {t("attribution.licenseLink")}
          </a>
          .{" "}
          <a href={t("attribution.datasetUrl")} target="_blank" rel="noopener noreferrer">
            {t("attribution.datasetLink")}
          </a>
        </p>
      </footer>
    </main>
  );
}
