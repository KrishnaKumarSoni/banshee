import type { Verdict } from "../engine/index";
import { bannerText } from "../data/analysis";
import { t } from "../strings";

export interface VerdictBannerProps {
  verdict: Verdict;
  className?: string;
}

/**
 * Verdict_Banner. Text is the engine display label (Req 5.3); colour only
 * repeats what the text says (Req 13.7). RETAIN uses alarm red, SUPPRESS the
 * neutral calm token.
 */
export function VerdictBanner({ verdict, className }: VerdictBannerProps) {
  const mod = verdict === "RETAIN" ? "is-retain" : "is-suppress";
  return (
    <div
      className={["verdict-banner", mod, className].filter(Boolean).join(" ")}
      role="status"
      data-verdict={verdict}
    >
      <span className="verdict-token">{t(verdict === "RETAIN" ? "verdict.retain" : "verdict.suppress")}</span>
      <span className="verdict-label">{bannerText(verdict)}</span>
    </div>
  );
}
