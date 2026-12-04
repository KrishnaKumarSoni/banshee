// Record_Strip: one row of the Verification_Grid, one cell per record, for one
// condition (Req 8.3, 8.4, 13.7). Every cell is a native button whose accessible
// name carries its state as text; colour and shape are only extra cues.
//
// Cells are shown grouped by Split, then Expert_Label (true asystole first), so
// a column of true alarms reads at a glance. Grouping only reorders the model's
// cells; nothing is counted or computed here.

import type { FocusEvent, KeyboardEvent, MouseEvent } from "react";
import type { GridCell, GridStrip } from "../ui/gridModel";
import { t } from "../strings";

export interface CellGroup {
  key: string;
  split: GridCell["split"];
  label: boolean;
  /** Display index of the group's first cell. */
  start: number;
  cells: GridCell[];
}

const GROUP_ORDER: readonly { split: GridCell["split"]; label: boolean }[] = [
  { split: "dev", label: true },
  { split: "dev", label: false },
  { split: "test", label: true },
  { split: "test", label: false },
];

/** Cells grouped by Split then Expert_Label, keeping model order inside each group. Empty groups are dropped. */
export function groupCells(cells: readonly GridCell[]): CellGroup[] {
  const out: CellGroup[] = [];
  let start = 0;
  for (const g of GROUP_ORDER) {
    const members = cells.filter((c) => c.split === g.split && c.label === g.label);
    if (members.length === 0) continue;
    out.push({ key: `${g.split}-${g.label}`, split: g.split, label: g.label, start, cells: members });
    start += members.length;
  }
  return out;
}

/** The cells in display order (the concatenation of groupCells). */
export const displayCells = (cells: readonly GridCell[]): GridCell[] => groupCells(cells).flatMap((g) => g.cells);

/** Cells per visual line when a strip of `count` cells wraps onto `lines` lines. */
export const cellsPerLine = (count: number, lines: number): number =>
  Math.max(1, Math.ceil(count / Math.max(1, lines)));

export interface LineSegment {
  group: CellGroup;
  /** Display index of the segment's first cell. */
  start: number;
  cells: GridCell[];
}

/**
 * Split the grouped cells into visual lines of `perLine` cells. Each line is a
 * list of group segments, so a group that crosses a line break continues on
 * the next line. Every strip gets the same split, so columns line up.
 */
export function lineSegments(groups: readonly CellGroup[], perLine: number): LineSegment[][] {
  const lines: LineSegment[][] = [];
  for (const g of groups) {
    for (let k = 0; k < g.cells.length;) {
      const index = g.start + k;
      const line = Math.floor(index / perLine);
      const take = Math.min(g.cells.length - k, (line + 1) * perLine - index);
      (lines[line] ??= []).push({ group: g, start: index, cells: g.cells.slice(k, k + take) });
      k += take;
    }
  }
  return lines;
}

/** Number of cells a line holds (for padding a short last line so cell widths match). */
export const lineCount = (line: readonly LineSegment[]): number => line.reduce((n, seg) => n + seg.cells.length, 0);

export type ActivateVia = "hover" | "focus";

export interface RecordStripProps {
  strip: GridStrip;
  stripIndex: number;
  /** Display index of this strip's roving tab stop, or null when the tab stop is on another strip. */
  tabStop: number | null;
  /** Cells per visual line; the strip wraps onto ceil(cells / perLine) lines. */
  perLine: number;
  /** Display index of the cell whose tooltip is open, or null. */
  activeIndex: number | null;
  /** Id of the tooltip element, set as aria-describedby on the active cell. */
  tooltipId: string;
  onActivate: (stripIndex: number, index: number, el: HTMLElement, via: ActivateVia) => void;
  onDeactivate: (via: ActivateVia) => void;
  onOpen: (cell: GridCell) => void;
  onNavigate: (event: KeyboardEvent<HTMLButtonElement>, stripIndex: number, index: number) => void;
}

const CELL_GLYPH: Record<GridCell["state"], string> = {
  correct: "",
  retainedFalseAlarm: "",
  missedTrueAlarm: "!",
};

export function RecordStrip({
  strip,
  stripIndex,
  tabStop,
  perLine,
  activeIndex,
  tooltipId,
  onActivate,
  onDeactivate,
  onOpen,
  onNavigate,
}: RecordStripProps) {
  const lines = lineSegments(groupCells(strip.cells), perLine);
  return (
    <div className="strip" role="row" data-condition={strip.condition}>
      <div className="strip-label" role="rowheader">
        {strip.conditionText}
      </div>
      <div className="strip-cells">
        {lines.map((line, l) => (
          <div key={l} className="strip-line" role="presentation">
            {line.map((seg) => (
              <div
                key={seg.group.key}
                className="strip-group"
                role="presentation"
                style={{
                  flexGrow: seg.cells.length,
                  gridTemplateColumns: `repeat(${seg.cells.length}, minmax(24px, 1fr))`,
                }}
              >
                {seg.cells.map((cell, k) => {
                  const index = seg.start + k;
                  const active = activeIndex === index;
                  return (
                    <span key={cell.recordId} role="gridcell" className="strip-slot">
                      <button
                        type="button"
                        className="strip-cell"
                        data-state={cell.state}
                        data-strip={stripIndex}
                        data-index={index}
                        data-record={cell.recordId}
                        data-active={active ? "true" : undefined}
                        tabIndex={tabStop === index ? 0 : -1}
                        aria-label={t("grid.cellLabel", {
                          record: cell.recordId,
                          condition: strip.conditionText,
                          state: cell.stateText,
                        })}
                        aria-describedby={active ? tooltipId : undefined}
                        onMouseEnter={(e: MouseEvent<HTMLButtonElement>) =>
                          onActivate(stripIndex, index, e.currentTarget, "hover")
                        }
                        onFocus={(e: FocusEvent<HTMLButtonElement>) =>
                          onActivate(stripIndex, index, e.currentTarget, "focus")
                        }
                        onBlur={() => onDeactivate("focus")}
                        onClick={() => onOpen(cell)}
                        onKeyDown={(e) => onNavigate(e, stripIndex, index)}
                      >
                        <span className="strip-glyph" aria-hidden="true">
                          {CELL_GLYPH[cell.state]}
                        </span>
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
            {perLine > lineCount(line) && (
              <span className="strip-pad" aria-hidden="true" style={{ flexGrow: perLine - lineCount(line) }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
