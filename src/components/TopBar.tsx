import type { ReactNode } from "react";
import { SHELL_VIEWS, type ShellView, type View } from "../state";
import { t, type StringKey } from "../strings";

const TAB_LABEL: Record<ShellView, StringKey> = {
  ward: "nav.ward",
  lab: "nav.lab",
  grid: "nav.grid",
  horde: "nav.horde",
};

interface TopBarProps {
  view: View;
  onSelect: (view: ShellView) => void;
  /** Right-hand slot, e.g. the mute indicator (task 1.5). */
  trailing?: ReactNode;
}

export function TopBar({ view, onSelect, trailing }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span className="wordmark">{t("brand.wordmark")}</span>
        <span className="topbar-tagline">{t("brand.tagline")}</span>
      </div>
      <nav className="tabs" aria-label={t("nav.label")}>
        {SHELL_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            className="tab"
            aria-current={view === v ? "page" : undefined}
            onClick={() => onSelect(v)}
          >
            {t(TAB_LABEL[v])}
          </button>
        ))}
      </nav>
      <div className="topbar-trailing">{trailing}</div>
    </header>
  );
}
