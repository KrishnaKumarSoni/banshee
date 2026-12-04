// Expert_Mode (guided-experience Req 15). The existing haunted-ward shell
// (TopBar, Ward, Possession Lab, Verification Grid, Horde, Footer) is rendered
// unchanged as `children`; this module adds only the one Expert_Mode_Control
// and a labelled region around the shell.

import type { ReactNode } from "react";
import { t } from "../strings";

export const EXPERT_REGION_ID = "expert-mode";

interface ExpertModeControlProps {
  open: boolean;
  onToggle: () => void;
}

/**
 * The single Expert_Mode_Control: a native button labelled "Expert Mode",
 * reachable by Tab, activated by Enter and Space, with its open state exposed
 * through aria-expanded (Req 15.1, 15.7). When open it also says how to go back.
 */
export function ExpertModeControl({ open, onToggle }: ExpertModeControlProps) {
  return (
    <button
      type="button"
      className="expert-toggle"
      aria-expanded={open}
      aria-controls={open ? EXPERT_REGION_ID : undefined}
      data-open={open}
      onClick={onToggle}
    >
      <span className="expert-toggle-label">{t("guided.expertMode")}</span>
      {open ? <span className="expert-toggle-back">{t("guided.expertMode.close")}</span> : null}
    </button>
  );
}

/** Wraps the existing shell. Capability is unchanged: it renders whatever the shell renders. */
export function ExpertMode({ children }: { children: ReactNode }) {
  return (
    <div id={EXPERT_REGION_ID} className="expert-mode">
      {children}
    </div>
  );
}
