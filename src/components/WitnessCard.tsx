import type { ChannelReport, Role } from "../engine/index";
import { t } from "../strings";
import { witnessCardModel, type WitnessClass } from "../ui/witness";

const ROLE_CLASS: Record<Role, string> = { ECG: "role-ecg", ABP: "role-abp", PLETH: "role-pleth" };

const CLASS_MOD: Record<WitnessClass, string> = {
  "Alibi witness": "is-alibi",
  "Silent witness": "is-silent",
  "No evidence": "is-none",
};

export interface WitnessCardProps {
  /** Engine Channel_Report, shown as-is (Req 4.3). */
  report: ChannelReport;
  /** 1-based statement number in the case file, if shown. */
  index?: number;
  className?: string;
}

/** One witness statement: role, testimony class, failed check, beats, HR, longest gap (Req 4.3). */
export function WitnessCard({ report, index, className }: WitnessCardProps) {
  const m = witnessCardModel(report);
  const roleClass = ROLE_CLASS[m.role];
  const classes = ["witness-card", roleClass, className].filter(Boolean).join(" ");
  return (
    <article className={classes} aria-label={`${m.name} (${t(`role.${m.role}`)}): ${m.witnessClass}`}>
      <header className="witness-head">
        {index !== undefined && <span className="witness-index num">{String(index).padStart(2, "0")}</span>}
        <span className="witness-name num">{m.name}</span>
        <span className="role-chip">{t(`role.${m.role}`)}</span>
        <span className={`witness-badge ${CLASS_MOD[m.witnessClass]}`}>{m.witnessClass}</span>
      </header>
      <dl className="witness-facts">
        <div className="witness-fact witness-fact-wide">
          <dt>{t("witness.failedCheck")}</dt>
          <dd className={m.failedCheck ? "witness-failed" : "num"}>{m.failedCheck ?? t("witness.noValue")}</dd>
        </div>
        <div className="witness-fact">
          <dt>{t("witness.beats")}</dt>
          <dd className="num">{m.beatsFound}</dd>
        </div>
        <div className="witness-fact">
          <dt>{t("witness.hr")}</dt>
          <dd className="num">{m.heartRate}</dd>
        </div>
        <div className="witness-fact">
          <dt>{t("witness.longestGap")}</dt>
          <dd className="num">{m.longestGap}</dd>
        </div>
      </dl>
    </article>
  );
}
