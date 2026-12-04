import type { Verdict } from "../engine/index";
import { engineErrorTitle } from "../data/analysis";
import { t } from "../strings";
import { VerdictBanner } from "./VerdictBanner";

/** One matrix cell: an engine verdict, an engine error, or nothing yet (loading / no channel). */
export type MatrixCell = { kind: "verdict"; verdict: Verdict } | { kind: "error"; message: string } | { kind: "pending" };

export interface VerdictMatrixProps {
  naiveClean: MatrixCell;
  bansheeClean: MatrixCell;
  naivePossessed: MatrixCell;
  bansheePossessed: MatrixCell;
  /** Short description of the possession under the Possessed heading, e.g. "noise on ABP from T−15.0 s". */
  possessedCaption?: string;
  className?: string;
}

/**
 * 2×2 comparison (Req 7.3): Naive_Filter and Banshee × clean and possessed
 * record. Every verdict is an engine verdict passed in by the caller; text is
 * the engine display label via VerdictBanner. The possessed column carries the
 * violet accent. An engine error shows the error, never a verdict banner.
 */
export function VerdictMatrix(props: VerdictMatrixProps) {
  const { naiveClean, bansheeClean, naivePossessed, bansheePossessed, possessedCaption, className } = props;
  const rows = [
    { key: "naive", title: t("lab.matrixNaive"), clean: naiveClean, possessed: naivePossessed },
    { key: "banshee", title: t("lab.matrixBanshee"), clean: bansheeClean, possessed: bansheePossessed },
  ] as const;
  return (
    <table className={["matrix", "panel", className].filter(Boolean).join(" ")}>
      <thead>
        <tr>
          <td className="matrix-corner" />
          <th scope="col" className="matrix-col dossier-heading">
            {t("lab.matrixClean")}
          </th>
          <th scope="col" className="matrix-col matrix-col-possessed dossier-heading">
            <span>{t("lab.matrixPossessed")}</span>
            {possessedCaption && <span className="matrix-caption num">{possessedCaption}</span>}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} data-filter={r.key}>
            <th scope="row" className={`matrix-row dossier-heading matrix-row-${r.key}`}>
              {r.title}
            </th>
            <td className="matrix-cell" data-condition="clean">
              <Cell cell={r.clean} />
            </td>
            <td className="matrix-cell matrix-cell-possessed" data-condition="possessed">
              <Cell cell={r.possessed} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Cell({ cell }: { cell: MatrixCell }) {
  if (cell.kind === "verdict") return <VerdictBanner verdict={cell.verdict} className="matrix-banner" />;
  if (cell.kind === "error") {
    return (
      <div className="case-error matrix-error" role="alert">
        <p className="case-error-title">{engineErrorTitle()}</p>
        <p className="case-error-detail">{cell.message}</p>
      </div>
    );
  }
  return <div className="matrix-pending num">{t("witness.noValue")}</div>;
}
