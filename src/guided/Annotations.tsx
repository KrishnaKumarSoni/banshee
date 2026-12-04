// Waveform Annotation overlay (guided-experience Req 7.2-7.7, 7.9).
// HTML, absolutely positioned over MonitorCanvas, using the canvas's own
// geometry (`monitorLayout`, `timeToX`) so each Annotation sits ON the trace it
// describes. Every Annotation is text plus a shape (label bar, marker, dashed
// span, dashed line, ticks), so meaning never rests on colour alone. Display
// only: positions and text come from annotationModel, which reads the engine.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { monitorLayout, timeToX, type MonitorLayout } from "../components/MonitorCanvas";
import type { Role } from "../engine/index";
import { MAX_ANNOTATIONS, type Annotation } from "./annotationModel";

export interface AnnotationsProps {
  /** Channels in canvas row order (the record's channel order). */
  channels: readonly { readonly name: string; readonly role: Role }[];
  annotations: readonly Annotation[];
  /** Row to highlight (the sensor being questioned); others are dimmed. */
  activeChannel?: string | null;
}

interface Box {
  w: number;
  h: number;
}

/**
 * The summary label sits on the row's top band (where the canvas draws the
 * channel name and beat ticks), just after the channel name, so it covers as
 * little of the waveform as possible.
 */
const SUMMARY_INSET = 128;

/** Measures the overlay's own box, matching MonitorCanvas's floor() sizing. */
function useBox(): [React.RefObject<HTMLDivElement>, Box | null] {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

/** Places a label beside a vertical line: to its right, or to its left near the right edge. */
function besideLine(x: number, layout: MonitorLayout): CSSProperties {
  const room = layout.traceRight - x;
  return room > 280 ? { insetInlineStart: x + 10 } : { insetInlineEnd: layout.width - x + 10 };
}

function renderOne(a: Annotation, i: number, layout: MonitorLayout, rowOf: (name: string | null) => number, roles: Role[]) {
  const key = `${a.kind}-${a.channel ?? "all"}-${i}`;
  const row = layout.rows[rowOf(a.channel)];
  const tracesBottom = layout.height - layout.axisH;
  switch (a.shape) {
    case "label": {
      if (!row) return null;
      const role = roles[rowOf(a.channel)];
      return (
        <div
          key={key}
          className="ann ann-label"
          data-kind={a.kind}
          data-role={role}
          style={{ insetInlineStart: layout.traceLeft + SUMMARY_INSET, top: row.top + 4 }}
        >
          <span className="ann-text">{a.text}</span>
        </div>
      );
    }
    case "marker": {
      if (!row || a.startSec === null) return null;
      const x = timeToX(a.startSec, layout);
      return (
        <div key={key} className="ann-group" data-kind={a.kind}>
          <div className="ann-vline ann-vline-marker" style={{ insetInlineStart: x, top: row.top + 4, height: row.height - 8 }} />
          <div className="ann-marker-head" style={{ insetInlineStart: x, top: row.top + 4 }} />
          <div className="ann ann-tag" style={{ ...besideLine(x, layout), top: row.top + row.height - 44 }}>
            <span className="ann-text">{a.text}</span>
          </div>
        </div>
      );
    }
    case "span": {
      if (!row || a.startSec === null || a.endSec === null) return null;
      const x0 = timeToX(a.startSec, layout);
      const x1 = timeToX(a.endSec, layout);
      const top = row.top + row.height * 0.2;
      const height = row.height * 0.74;
      const wide = x1 - x0 > 300;
      return (
        <div key={key} className="ann-group" data-kind={a.kind}>
          <div className="ann-span" style={{ insetInlineStart: x0, top, width: Math.max(2, x1 - x0), height }} />
          <div
            className="ann ann-tag"
            style={{
              ...(wide ? { insetInlineStart: x0 + 8 } : { insetInlineEnd: layout.width - x0 + 10 }),
              top: top + height - 40,
            }}
          >
            <span className="ann-text">{a.text}</span>
          </div>
        </div>
      );
    }
    case "line": {
      if (a.startSec === null) return null;
      const x = timeToX(a.startSec, layout);
      return (
        <div key={key} className="ann-group" data-kind={a.kind}>
          <div className="ann-vline ann-vline-onset" style={{ insetInlineStart: x, top: layout.headerH, height: tracesBottom - layout.headerH }} />
          <div className="ann ann-onset" style={{ insetInlineEnd: layout.width - x - 1 }}>
            <span className="ann-text">{a.text}</span>
            <svg className="ann-onset-arrow" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
              <path d="M0 0h10L5 8z" fill="currentColor" />
            </svg>
          </div>
        </div>
      );
    }
    case "ticks": {
      if (!row || a.startSec === null) return null;
      const x0 = timeToX(a.startSec, layout);
      return (
        <div key={key} className="ann-group" data-kind={a.kind}>
          {a.ticks.map((b) => (
            <div key={b} className="ann-tick" style={{ insetInlineStart: timeToX(b, layout), top: row.traceTop - 12 }} />
          ))}
          <div className="ann ann-tag ann-proof" style={{ insetInlineStart: x0 + 8, top: row.top + 26 }}>
            <span className="ann-text">{a.text}</span>
          </div>
        </div>
      );
    }
  }
}

export function Annotations({ channels, annotations, activeChannel = null }: AnnotationsProps) {
  const [ref, box] = useBox();
  const layout = box ? monitorLayout(box.w, box.h, channels.length) : null;
  const rowOf = (name: string | null): number => (name === null ? -1 : channels.findIndex((c) => c.name === name));
  const roles = channels.map((c) => c.role);
  const shown = annotations.slice(0, MAX_ANNOTATIONS);
  return (
    <div ref={ref} className="ann-layer" aria-hidden="true">
      {layout === null
        ? null
        : (
            <>
              {activeChannel !== null
                ? layout.rows.map((r, i) =>
                    channels[i]?.name === activeChannel ? (
                      <div key={`row-${i}`} className="ann-row-active" style={{ top: r.top, height: r.height, width: layout.numLeft }} />
                    ) : (
                      <div key={`row-${i}`} className="ann-row-dim" style={{ top: r.top, height: r.height, width: layout.numLeft }} />
                    ),
                  )
                : null}
              {shown.map((a, i) => renderOne(a, i, layout, rowOf, roles))}
            </>
          )}
    </div>
  );
}
