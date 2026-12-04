// MonitorCanvas: the bedside monitor (Req 3.1, 3.2, 3.4-3.9; design "MonitorCanvas").
//
// One <canvas>, one requestAnimationFrame loop that runs only while playing and
// stops on pause, at Onset and on unmount. Two cached layers per size/record:
//   bg     – black ground, graticule, Reference_Segment / Evidence_Window fills
//            and labels, row labels, numerics panel, time axis;
//   traces – every channel's Path2D stroked once with a phosphor glow pass then
//            a crisp pass.
// Per frame: blit bg, draw Long_Gap highlights reached by the Sweep, blit the
// trace layer clipped to x ≤ cursor, beat ticks ≤ cursor, sweep head, live
// "HR (display)" numerics. Display only: beat times come from the engine's
// detectBeats (via analysis.ts), gaps and HR from monitorGeometry over them.

import { useEffect, useMemo, useRef, useState } from "react";
import { FS_HZ, GAP_LIMIT_SEC, ONSET_SEC, EVIDENCE_WINDOW, REFERENCE_SEGMENT } from "../engine/index";
import type { ProcessedRecord, Role } from "../engine/index";
import {
  decimateMinMax,
  displayHr,
  longGaps,
  visibleGaps,
  visibleTicks,
  type GapInterval,
} from "../ui/monitorGeometry";
import { t } from "../strings";

// ---------------------------------------------------------------------------
// Props

export interface PossessedSegment {
  /** Channel name being possessed. */
  channel: string;
  /** Possession start, seconds from record start (0-30). */
  startSec: number;
}

export interface MonitorCanvasProps {
  record: ProcessedRecord;
  /** Engine beat times (s from record start) per channel name, from `analyse`. */
  beats: Readonly<Record<string, readonly number[]>>;
  /** Sweep runs while true. */
  playing: boolean;
  /** Replay speed multiplier (1, 2, 3, 6). */
  speed: number;
  /** Changing this restarts the Sweep at 0 s. */
  resetKey?: number | string;
  /** When set, the cursor is pinned here (e.g. Skip → 30) and the loop is off. */
  cursorOverride?: number | null;
  /** Possessed channel and start time: that Trace is stroked violet from startSec to Onset. */
  possessed?: PossessedSegment | null;
  /** Cursor position for React state, called at most every 100 ms and on every stop. */
  onCursor?: (sec: number) => void;
  /** Called once per sweep when the running Sweep reaches Onset. */
  onOnset?: () => void;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests; no DOM)

export const CURSOR_COMMIT_MS = 100;
/** Longest frame step honoured, so a background tab does not jump the Sweep. */
export const MAX_FRAME_MS = 100;

export interface RowRect {
  top: number;
  height: number;
  /** Trace band inside the row (padding for labels and ticks). */
  traceTop: number;
  traceBottom: number;
}

export interface MonitorLayout {
  width: number;
  height: number;
  headerH: number;
  axisH: number;
  traceLeft: number;
  traceRight: number;
  numLeft: number;
  rows: RowRect[];
}

/** Screen layout in CSS px: header strip, stacked rows, time axis, numerics panel on the right. */
export function monitorLayout(width: number, height: number, channels: number): MonitorLayout {
  const headerH = 26;
  const axisH = 22;
  const numW = Math.round(Math.min(220, Math.max(150, width * 0.12)));
  const numLeft = Math.max(0, width - numW);
  const traceLeft = 14;
  const traceRight = Math.max(traceLeft + 1, numLeft - 14);
  const top = headerH;
  const bottom = Math.max(top, height - axisH);
  const n = Math.max(0, channels);
  const rowH = n > 0 ? (bottom - top) / n : 0;
  const rows: RowRect[] = [];
  for (let i = 0; i < n; i++) {
    const rTop = top + i * rowH;
    rows.push({
      top: rTop,
      height: rowH,
      traceTop: rTop + rowH * 0.24,
      traceBottom: rTop + rowH * 0.9,
    });
  }
  return { width, height, headerH, axisH, traceLeft, traceRight, numLeft, rows };
}

/** Time (s from record start) to x in CSS px. */
export function timeToX(sec: number, layout: Pick<MonitorLayout, "traceLeft" | "traceRight">): number {
  const f = Math.min(1, Math.max(0, sec / ONSET_SEC));
  return layout.traceLeft + f * (layout.traceRight - layout.traceLeft);
}

/** Advance the cursor by one frame, clamped to [0, ONSET_SEC]. */
export function advanceCursor(cursor: number, dtMs: number, speed: number): number {
  const dt = Math.min(MAX_FRAME_MS, Math.max(0, dtMs));
  return Math.min(ONSET_SEC, Math.max(0, cursor + (dt / 1000) * speed));
}

/** True when at least CURSOR_COMMIT_MS have passed since the last commit. */
export function shouldCommitCursor(lastCommitMs: number, nowMs: number): boolean {
  return nowMs - lastCommitMs >= CURSOR_COMMIT_MS;
}

/** Robust display range (1st-99th percentile of finite samples) with padding. Flat or empty → centred unit span. */
export function displayRange(samples: ArrayLike<number>): { lo: number; hi: number } {
  const finite: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]!;
    if (Number.isFinite(v)) finite.push(v);
  }
  if (finite.length === 0) return { lo: -0.5, hi: 0.5 };
  finite.sort((a, b) => a - b);
  const q = (p: number): number => finite[Math.min(finite.length - 1, Math.round(p * (finite.length - 1)))]!;
  const lo = q(0.01);
  const hi = q(0.99);
  const span = hi - lo;
  if (!(span > 1e-9)) return { lo: lo - 0.5, hi: lo + 0.5 };
  const pad = span * 0.08;
  return { lo: lo - pad, hi: hi + pad };
}

/**
 * Long_Gap highlights to draw at this cursor: the reached part of each gap,
 * shown only once the reached part is itself GAP_LIMIT_SEC long, so the
 * display never hints at a gap the Sweep has not yet lived through.
 */
export function gapsToHighlight(gaps: readonly GapInterval[], cursor: number): GapInterval[] {
  return visibleGaps(gaps, cursor).filter((g) => g.endSec - g.startSec >= GAP_LIMIT_SEC);
}

/** Minimal path sink so the path builder is testable without Path2D. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
}

/** Index of the possessed channel in `record`, or -1 when none is possessed or the name is absent. */
export function possessedIndex(
  record: Pick<ProcessedRecord, "channels">,
  possessed: PossessedSegment | null | undefined,
): number {
  if (!possessed) return -1;
  return record.channels.findIndex((ch) => ch.name === possessed.channel);
}

/** True when time `sec` on channel `name` lies in the possessed segment [startSec, Onset]. */
export function inPossessedSegment(
  name: string,
  sec: number,
  possessed: PossessedSegment | null | undefined,
): boolean {
  return !!possessed && possessed.channel === name && sec >= possessed.startSec;
}

/**
 * Write one channel's min/max-decimated trace into `sink`, one column per
 * device pixel. Each NaN run starts a new subpath (moveTo), Req 3.8.
 */
export function buildTracePath(
  sink: PathSink,
  samples: ArrayLike<number>,
  layout: Pick<MonitorLayout, "traceLeft" | "traceRight">,
  row: Pick<RowRect, "traceTop" | "traceBottom">,
  range: { lo: number; hi: number },
  dpr: number,
): void {
  const widthCss = layout.traceRight - layout.traceLeft;
  const columns = Math.max(1, Math.round(widthCss * dpr));
  const colW = widthCss / columns;
  const span = range.hi - range.lo;
  const yOf = (v: number): number => {
    const f = Math.min(1.04, Math.max(-0.04, (v - range.lo) / span));
    return row.traceBottom - f * (row.traceBottom - row.traceTop);
  };
  for (const seg of decimateMinMax(samples, columns)) {
    const first = seg[0]!;
    const x0 = layout.traceLeft + first.col * colW;
    sink.moveTo(x0, yOf(first.max));
    if (seg.length === 1 && first.min === first.max) {
      sink.lineTo(x0 + colW, yOf(first.max));
      continue;
    }
    for (const c of seg) {
      const x = layout.traceLeft + c.col * colW;
      sink.lineTo(x, yOf(c.max));
      if (c.min !== c.max) sink.lineTo(x, yOf(c.min));
    }
  }
}

// ---------------------------------------------------------------------------
// Colours and fonts (read from theme.css tokens, with fallbacks)

interface Palette {
  bg: string;
  text: string;
  textDim: string;
  grid: string;
  gridMajor: string;
  rowLine: string;
  evidence: string;
  reference: string;
  gap: string;
  numPanel: string;
  trace: Record<Role, string>;
  glow: Record<Role, string>;
  possessed: string;
  possessedGlow: string;
  mono: string;
  ui: string;
}

const FALLBACK: Palette = {
  bg: "#000000",
  text: "#d8dde3",
  textDim: "#8b95a1",
  grid: "#0f1a12",
  gridMajor: "#17291c",
  rowLine: "#141a20",
  evidence: "rgba(216, 221, 227, 0.05)",
  reference: "rgba(63, 216, 255, 0.04)",
  gap: "rgba(216, 221, 227, 0.12)",
  numPanel: "#040506",
  trace: { ECG: "#39ff6a", ABP: "#ff7a7a", PLETH: "#3fd8ff" },
  glow: { ECG: "rgba(57, 255, 106, 0.6)", ABP: "rgba(255, 122, 122, 0.45)", PLETH: "rgba(63, 216, 255, 0.6)" },
  possessed: "#a66bff",
  possessedGlow: "rgba(166, 107, 255, 0.6)",
  mono: '"JetBrains Mono", ui-monospace, Menlo, monospace',
  ui: '"Inter", system-ui, sans-serif',
};

function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el);
  const v = (name: string, fb: string): string => cs.getPropertyValue(name).trim() || fb;
  return {
    ...FALLBACK,
    bg: v("--bg", FALLBACK.bg),
    text: v("--text", FALLBACK.text),
    textDim: v("--text-dim", FALLBACK.textDim),
    grid: v("--grid-line", FALLBACK.grid),
    evidence: v("--evidence-fill", FALLBACK.evidence),
    reference: v("--reference-fill", FALLBACK.reference),
    gap: v("--gap-fill", FALLBACK.gap),
    trace: { ECG: v("--ecg", FALLBACK.trace.ECG), ABP: v("--abp", FALLBACK.trace.ABP), PLETH: v("--pleth", FALLBACK.trace.PLETH) },
    glow: {
      ECG: v("--ecg-glow", FALLBACK.glow.ECG),
      ABP: v("--abp-glow", FALLBACK.glow.ABP),
      PLETH: v("--pleth-glow", FALLBACK.glow.PLETH),
    },
    possessed: v("--possessed", FALLBACK.possessed),
    possessedGlow: v("--possessed-glow", FALLBACK.possessedGlow),
    mono: v("--font-mono", FALLBACK.mono),
    ui: v("--font-ui", FALLBACK.ui),
  };
}

// ---------------------------------------------------------------------------
// Layer building (DOM)

interface Layers {
  bg: HTMLCanvasElement;
  traces: HTMLCanvasElement;
  layout: MonitorLayout;
  dpr: number;
  palette: Palette;
  /** Display y range per channel index, for the sweep-head dot. */
  ranges: { lo: number; hi: number }[];
  /** Possessed segment this layer set was built for (null when clean). */
  possessed: PossessedSegment | null;
}

function makeLayer(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function buildLayers(
  record: ProcessedRecord,
  cssW: number,
  cssH: number,
  dpr: number,
  palette: Palette,
  possessedIn: PossessedSegment | null,
): Layers {
  const W = Math.max(1, Math.round(cssW * dpr));
  const H = Math.max(1, Math.round(cssH * dpr));
  const layout = monitorLayout(cssW, cssH, record.channels.length);
  const { traceLeft, traceRight, headerH, axisH, numLeft, rows } = layout;
  const tracesBottom = cssH - axisH;
  const x = (s: number): number => timeToX(s, layout);
  const pIdx = possessedIndex(record, possessedIn);
  const possessed = pIdx >= 0 ? possessedIn : null;
  const pX = possessed ? x(possessed.startSec) : 0;

  // ── Background layer ────────────────────────────────────────────────
  const bg = makeLayer(W, H);
  const g = bg.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = palette.bg;
  g.fillRect(0, 0, cssW, cssH);

  // Window fills (behind the graticule), full trace height.
  g.fillStyle = palette.reference;
  g.fillRect(x(REFERENCE_SEGMENT.startSec), headerH, x(REFERENCE_SEGMENT.endSec) - x(REFERENCE_SEGMENT.startSec), tracesBottom - headerH);
  g.fillStyle = palette.evidence;
  g.fillRect(x(EVIDENCE_WINDOW.startSec), headerH, x(EVIDENCE_WINDOW.endSec) - x(EVIDENCE_WINDOW.startSec), tracesBottom - headerH);

  // Possessed segment: a faint violet wash over that row from start time to Onset.
  if (possessed) {
    const r = rows[pIdx]!;
    g.save();
    g.fillStyle = palette.possessed;
    g.globalAlpha = 0.07;
    g.fillRect(pX, r.top, traceRight - pX, r.height);
    g.restore();
  }

  // Graticule: 1 s minor, 5 s major. Crisp on device pixels.
  const crisp = (v: number): number => Math.round(v * dpr) / dpr + 0.5 / dpr;
  g.lineWidth = 1 / dpr;
  for (let s = 0; s <= ONSET_SEC; s++) {
    g.strokeStyle = s % 5 === 0 ? palette.gridMajor : palette.grid;
    g.beginPath();
    g.moveTo(crisp(x(s)), headerH);
    g.lineTo(crisp(x(s)), tracesBottom);
    g.stroke();
  }
  // Faint horizontal graticule: quarters of each row.
  g.strokeStyle = palette.grid;
  for (const r of rows) {
    for (let k = 1; k < 4; k++) {
      const y = crisp(r.top + (r.height * k) / 4);
      g.beginPath();
      g.moveTo(traceLeft, y);
      g.lineTo(traceRight, y);
      g.stroke();
    }
  }
  // Row separators across the full width.
  g.strokeStyle = palette.rowLine;
  for (let i = 0; i <= rows.length; i++) {
    const y = crisp(i < rows.length ? rows[i]!.top : tracesBottom);
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(cssW, y);
    g.stroke();
  }

  // Header: window labels with hairline brackets.
  const bracket = (from: number, to: number, label: string, color: string): void => {
    const x0 = x(from);
    const x1 = x(to);
    const y = headerH - 5;
    g.strokeStyle = color;
    g.globalAlpha = 0.55;
    g.beginPath();
    g.moveTo(crisp(x0), y + 4);
    g.lineTo(crisp(x0), y);
    g.lineTo(crisp(x1), y);
    g.lineTo(crisp(x1), y + 4);
    g.stroke();
    g.globalAlpha = 1;
    g.font = `600 10px ${palette.mono}`;
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    const tw = g.measureText(label).width;
    g.fillStyle = palette.bg;
    g.fillRect(x0 + 6, y - 11, tw + 8, 13);
    g.fillStyle = color;
    g.fillText(label, x0 + 10, y - 1);
  };
  g.save();
  g.letterSpacing = "0.08em";
  bracket(REFERENCE_SEGMENT.startSec, REFERENCE_SEGMENT.endSec, t("monitor.referenceSegment"), palette.trace.PLETH);
  bracket(EVIDENCE_WINDOW.startSec, EVIDENCE_WINDOW.endSec, t("monitor.evidenceWindow"), palette.text);
  g.restore();

  // Onset marker: dashed line and label.
  g.save();
  g.strokeStyle = palette.textDim;
  g.setLineDash([3, 4]);
  g.lineWidth = 1 / dpr;
  g.beginPath();
  g.moveTo(crisp(traceRight), headerH);
  g.lineTo(crisp(traceRight), tracesBottom);
  g.stroke();
  g.restore();

  // Time axis.
  g.save();
  g.font = `500 10px ${palette.mono}`;
  g.fillStyle = palette.textDim;
  g.textBaseline = "middle";
  for (let s = 0; s < ONSET_SEC; s += 5) {
    g.textAlign = s === 0 ? "left" : "center";
    g.fillText(t("monitor.timeToOnset", { sec: ONSET_SEC - s }), x(s), tracesBottom + axisH / 2);
  }
  g.textAlign = "right";
  g.fillStyle = palette.text;
  g.font = `700 10px ${palette.mono}`;
  g.letterSpacing = "0.12em";
  g.fillText(t("monitor.onset"), traceRight, tracesBottom + axisH / 2);
  g.restore();

  // Numerics panel.
  g.fillStyle = palette.numPanel;
  g.fillRect(numLeft, headerH, cssW - numLeft, tracesBottom - headerH);
  g.strokeStyle = palette.rowLine;
  g.beginPath();
  g.moveTo(crisp(numLeft), 0);
  g.lineTo(crisp(numLeft), cssH);
  g.stroke();

  // Row labels: channel name in trace colour, role dimmed; HR label in the panel.
  record.channels.forEach((ch, i) => {
    const r = rows[i]!;
    const isPossessed = i === pIdx;
    const color = isPossessed ? palette.possessed : palette.trace[ch.role];
    const labelY = r.top + 16;
    g.save();
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    g.font = `700 12px ${palette.mono}`;
    g.letterSpacing = "0.06em";
    g.fillStyle = color;
    g.fillText(ch.name, traceLeft + 2, labelY);
    const nameW = g.measureText(ch.name).width;
    g.font = `500 10px ${palette.mono}`;
    g.letterSpacing = "0.1em";
    g.fillStyle = palette.textDim;
    const roleText = t(`role.${ch.role}`);
    g.fillText(roleText, traceLeft + 2 + nameW + 10, labelY);
    if (isPossessed) {
      // Violet tag after the role, and a violet start marker across the row.
      const roleW = g.measureText(roleText).width;
      g.font = `700 10px ${palette.mono}`;
      g.letterSpacing = "0.14em";
      g.fillStyle = palette.possessed;
      g.fillText(t("lab.matrixPossessed").toUpperCase(), traceLeft + 2 + nameW + 10 + roleW + 12, labelY);
      g.strokeStyle = palette.possessed;
      g.lineWidth = 1 / dpr;
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(crisp(pX), r.top + 2);
      g.lineTo(crisp(pX), r.top + r.height - 2);
      g.stroke();
      g.setLineDash([]);
    }

    g.font = `600 10px ${palette.mono}`;
    g.fillStyle = color;
    g.globalAlpha = 0.85;
    g.fillText(t("monitor.hrDisplay"), numLeft + 14, labelY);
    g.globalAlpha = 1;
    g.font = `500 10px ${palette.mono}`;
    g.letterSpacing = "0.04em";
    g.fillStyle = palette.textDim;
    g.textAlign = "right";
    g.fillText(ch.name, cssW - 14, labelY);
    g.restore();
  });

  // ── Trace layer ─────────────────────────────────────────────────────
  const traces = makeLayer(W, H);
  const tg = traces.getContext("2d")!;
  tg.setTransform(dpr, 0, 0, dpr, 0, 0);
  tg.lineJoin = "round";
  tg.lineCap = "round";
  const ranges = record.channels.map((ch) => displayRange(ch.samples));
  const paths = record.channels.map((ch, i) => {
    const p = new Path2D();
    buildTracePath(p, ch.samples, layout, rows[i]!, ranges[i]!, dpr);
    return p;
  });
  // Glow pass, then crisp pass. The possessed channel is stroked in its role
  // colour before the start time and in violet from the start time to Onset.
  const strokeChannel = (i: number, role: Role, glow: boolean, violet: boolean): void => {
    tg.save();
    if (glow) {
      const c = violet ? palette.possessedGlow : palette.glow[role];
      tg.strokeStyle = c;
      tg.shadowColor = c;
      tg.shadowBlur = 8 * dpr;
      tg.lineWidth = violet ? 2 : role === "ABP" ? 1.6 : 2;
    } else {
      tg.strokeStyle = violet ? palette.possessed : palette.trace[role];
      tg.lineWidth = violet ? 1.5 : 1.25;
    }
    tg.stroke(paths[i]!);
    tg.restore();
  };
  const clipX = (from: number, to: number): void => {
    tg.beginPath();
    tg.rect(from, 0, Math.max(0, to - from), cssH);
    tg.clip();
  };
  for (const glow of [true, false]) {
    record.channels.forEach((ch, i) => {
      if (i !== pIdx) {
        strokeChannel(i, ch.role, glow, false);
        return;
      }
      tg.save();
      clipX(0, pX);
      strokeChannel(i, ch.role, glow, false);
      tg.restore();
      tg.save();
      clipX(pX, cssW);
      strokeChannel(i, ch.role, glow, true);
      tg.restore();
    });
  }

  return { bg, traces, layout, dpr, palette, ranges, possessed };
}

// ---------------------------------------------------------------------------
// Frame drawing (DOM)

function drawFrame(
  ctx: CanvasRenderingContext2D,
  L: Layers,
  record: ProcessedRecord,
  beats: Readonly<Record<string, readonly number[]>>,
  gaps: readonly (readonly GapInterval[])[],
  cursor: number,
  reducedMotion: boolean,
): void {
  const { layout, dpr, palette } = L;
  const { rows } = layout;
  const cx = timeToX(cursor, layout);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(L.bg, 0, 0);

  // Long_Gap highlights under the traces.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  record.channels.forEach((_ch, i) => {
    const r = rows[i]!;
    for (const gap of gapsToHighlight(gaps[i] ?? [], cursor)) {
      const x0 = timeToX(gap.startSec, layout);
      const x1 = timeToX(gap.endSec, layout);
      ctx.fillStyle = palette.gap;
      ctx.fillRect(x0, r.top + 1, x1 - x0, r.height - 1);
      ctx.fillStyle = palette.textDim;
      ctx.fillRect(x0, r.top + r.height - 3, x1 - x0, 2);
    }
  });

  // Traces up to the cursor.
  const cxDev = Math.max(0, Math.min(L.traces.width, Math.ceil(cx * dpr)));
  if (cxDev > 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(L.traces, 0, 0, cxDev, L.traces.height, 0, 0, cxDev, L.traces.height);
    if (!reducedMotion && cursor > 0 && cursor < ONSET_SEC) {
      // Fresh phosphor: the last ~48 px re-blended additively, fading out.
      const freshW = Math.min(cxDev, Math.round(48 * dpr));
      ctx.globalCompositeOperation = "lighter";
      const steps = 4;
      for (let k = 0; k < steps; k++) {
        const w = Math.round((freshW * (steps - k)) / steps);
        ctx.globalAlpha = 0.12;
        ctx.drawImage(L.traces, cxDev - w, 0, w, L.traces.height, cxDev - w, 0, w, L.traces.height);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Beat ticks (engine beats the Sweep has passed). Violet inside the possessed segment.
  record.channels.forEach((ch, i) => {
    const r = rows[i]!;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.9;
    const y0 = r.top + r.height * 0.15;
    const y1 = r.top + r.height * 0.21;
    for (const violet of [false, true]) {
      ctx.strokeStyle = violet ? palette.possessed : palette.trace[ch.role];
      ctx.beginPath();
      for (const b of visibleTicks(beats[ch.name] ?? [], cursor)) {
        if (inPossessedSegment(ch.name, b, L.possessed) !== violet) continue;
        const bx = timeToX(b, layout);
        ctx.moveTo(bx, y0);
        ctx.lineTo(bx, y1);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });

  // Sweep head.
  if (cursor > 0 && cursor < ONSET_SEC) {
    ctx.fillStyle = "rgba(216, 221, 227, 0.28)";
    ctx.fillRect(cx, layout.headerH, 1, layout.height - layout.axisH - layout.headerH);
    record.channels.forEach((ch, i) => {
      const idx = Math.min(ch.samples.length - 1, Math.floor(cursor * FS_HZ));
      const v = ch.samples[idx];
      if (v === undefined || !Number.isFinite(v)) return;
      const r = rows[i]!;
      const rg = L.ranges[i]!;
      const f = Math.min(1.04, Math.max(-0.04, (v - rg.lo) / (rg.hi - rg.lo)));
      const y = r.traceBottom - f * (r.traceBottom - r.traceTop);
      const violet = inPossessedSegment(ch.name, cursor, L.possessed);
      ctx.save();
      ctx.fillStyle = violet ? palette.possessed : palette.trace[ch.role];
      if (!reducedMotion) {
        ctx.shadowColor = violet ? palette.possessedGlow : palette.glow[ch.role];
        ctx.shadowBlur = 10 * dpr;
      }
      ctx.beginPath();
      ctx.arc(cx, y, 2.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  // Live numerics: big HR (display) per row, monospace.
  const panelW = layout.width - layout.numLeft;
  record.channels.forEach((ch, i) => {
    const r = rows[i]!;
    const hr = displayHr(beats[ch.name] ?? [], cursor);
    const text = hr === null ? t("witness.noValue") : String(hr);
    const size = Math.round(Math.min(64, Math.max(22, r.height * 0.46, 0)));
    const sizeCapped = Math.min(size, Math.round(panelW * 0.4));
    const baseY = r.top + r.height * 0.5 + sizeCapped * 0.36 + 6;
    const violet = inPossessedSegment(ch.name, cursor, L.possessed);
    ctx.save();
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.font = `600 ${sizeCapped}px ${palette.mono}`;
    ctx.fillStyle = violet ? palette.possessed : palette.trace[ch.role];
    ctx.shadowColor = violet ? palette.possessedGlow : palette.glow[ch.role];
    ctx.shadowBlur = 6 * dpr;
    ctx.globalAlpha = hr === null ? 0.55 : 1;
    ctx.fillText(text, layout.width - 14, baseY);
    ctx.restore();
    ctx.save();
    ctx.textAlign = "right";
    ctx.font = `500 10px ${palette.mono}`;
    ctx.fillStyle = palette.textDim;
    ctx.fillText(t("monitor.bpm"), layout.width - 14, Math.min(r.top + r.height - 8, baseY + 14));
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// Component

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = (): void => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

interface Size {
  w: number;
  h: number;
  dpr: number;
}

export function MonitorCanvas(props: MonitorCanvasProps): JSX.Element {
  const { record, beats, playing, speed, resetKey, cursorOverride = null, possessed = null, onCursor, onOnset } = props;
  const possessedChannel = possessed?.channel ?? null;
  const possessedStart = possessed?.startSec ?? null;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layersRef = useRef<Layers | null>(null);
  const cursorRef = useRef(0);
  const onsetFiredRef = useRef(false);
  const lastCommitRef = useRef(-Infinity);
  const [size, setSize] = useState<Size | null>(null);
  const [fontsTick, setFontsTick] = useState(0);
  const reducedMotion = usePrefersReducedMotion();

  // Latest values for the rAF loop without restarting it.
  const live = useRef({ record, beats, speed, onCursor, onOnset, reducedMotion });
  live.current = { record, beats, speed, onCursor, onOnset, reducedMotion };

  const gaps = useMemo(() => record.channels.map((ch) => longGaps(beats[ch.name] ?? [])), [record, beats]);
  const gapsRef = useRef(gaps);
  gapsRef.current = gaps;

  const paint = (): void => {
    const canvas = canvasRef.current;
    const L = layersRef.current;
    if (!canvas || !L) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const v = live.current;
    drawFrame(ctx, L, v.record, v.beats, gapsRef.current, cursorRef.current, v.reducedMotion);
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;

  const commit = (force: boolean): void => {
    const now = performance.now();
    if (force || shouldCommitCursor(lastCommitRef.current, now)) {
      lastCommitRef.current = now;
      live.current.onCursor?.(cursorRef.current);
    }
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // DPR-aware sizing.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = (): void => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      setSize((s) => (s && s.w === w && s.h === h && s.dpr === dpr ? s : { w, h, dpr }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Rebuild cached layers once web fonts are ready (canvas text uses them).
  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) setFontsTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Build static layers on size / record change.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size) return;
    canvas.width = Math.max(1, Math.round(size.w * size.dpr));
    canvas.height = Math.max(1, Math.round(size.h * size.dpr));
    const seg =
      possessedChannel !== null && possessedStart !== null ? { channel: possessedChannel, startSec: possessedStart } : null;
    layersRef.current = buildLayers(record, size.w, size.h, size.dpr, readPalette(canvas), seg);
    paintRef.current();
  }, [record, size, fontsTick, possessedChannel, possessedStart]);

  // Restart. A pinned cursor (Skip, the static Lab monitor) survives a record change.
  const overrideRef = useRef(cursorOverride);
  overrideRef.current = cursorOverride;
  useEffect(() => {
    const pin = overrideRef.current;
    cursorRef.current = pin === null ? 0 : Math.min(ONSET_SEC, Math.max(0, pin));
    onsetFiredRef.current = false;
    commitRef.current(true);
    paintRef.current();
  }, [resetKey, record]);

  // Pinned cursor (Skip, static views).
  useEffect(() => {
    if (cursorOverride === null) return;
    cursorRef.current = Math.min(ONSET_SEC, Math.max(0, cursorOverride));
    commitRef.current(true);
    paintRef.current();
  }, [cursorOverride]);

  // Repaint on beats or motion-preference change while paused.
  useEffect(() => {
    paintRef.current();
  }, [beats, reducedMotion]);

  // The single rAF loop: runs only while playing and not pinned.
  useEffect(() => {
    if (!playing || cursorOverride !== null) return;
    let raf = 0;
    let last: number | null = null;
    const step = (ts: number): void => {
      const dt = last === null ? 0 : ts - last;
      last = ts;
      cursorRef.current = advanceCursor(cursorRef.current, dt, live.current.speed);
      paintRef.current();
      const done = cursorRef.current >= ONSET_SEC;
      commitRef.current(done);
      if (done) {
        if (!onsetFiredRef.current) {
          onsetFiredRef.current = true;
          live.current.onOnset?.();
        }
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      commitRef.current(true);
    };
  }, [playing, cursorOverride, resetKey, record]);

  const ariaLabel = record.channels.map((ch) => `${ch.name} ${t(`role.${ch.role}`)}`).join(", ");

  return (
    <div className="monitor" ref={wrapRef}>
      <canvas ref={canvasRef} className="monitor-canvas" role="img" aria-label={ariaLabel} />
    </div>
  );
}

export default MonitorCanvas;
