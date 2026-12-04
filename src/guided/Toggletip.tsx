// Toggletip (guided-experience Req 6, design-quality "Controls, focus and hit
// areas"). A focusable button that opens a short Term_Definition by click, tap,
// Enter or Space, and also on hover (Req 6.5). Escape, a second activation or
// an activation outside closes it and returns focus to the button (Req 6.3).
// While open, the definition is the button's aria-describedby (Req 6.4).
//
// The bubble is portalled to <body> and placed with fixed coordinates, so it is
// clamped to the viewport even inside a transformed (revealing) ancestor, and it
// is moved off any element marked `data-toggletip-avoid` (the Verdict_Headline,
// the Play_Control) (Req 6.6).

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../strings";

export interface ToggletipProps {
  /** The Technical_Term this button explains; part of the accessible name (Req 6.1). */
  term: string;
  /** Term_Definition text. */
  definition: string;
}

/** Gap between the button and the bubble, and the bubble and the viewport edge. */
const GAP_PX = 8;
const EDGE_PX = 8;
/** Pointer may cross from the button to the bubble within this time without closing it. */
const HOVER_CLOSE_MS = 150;

type OpenBy = "press" | "hover" | null;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Bubble position for a button rect and bubble size inside the viewport:
 * below the button, else above, else whichever side covers no avoided rect,
 * clamped horizontally to the viewport. Pure, exported for tests.
 */
export function placeBubble(
  anchor: Rect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  avoid: readonly Rect[],
): { left: number; top: number } {
  const maxLeft = Math.max(EDGE_PX, viewport.width - size.width - EDGE_PX);
  const left = Math.min(Math.max(EDGE_PX, anchor.left + (anchor.right - anchor.left) / 2 - size.width / 2), maxLeft);
  const below = anchor.bottom + GAP_PX;
  const above = anchor.top - GAP_PX - size.height;
  const fitsBelow = below + size.height <= viewport.height - EDGE_PX;
  const fitsAbove = above >= EDGE_PX;
  const clear = (top: number) =>
    !avoid.some((r) => overlaps({ left, top, right: left + size.width, bottom: top + size.height }, r));
  const candidates = [
    ...(fitsBelow ? [below] : []),
    ...(fitsAbove ? [above] : []),
  ];
  const top =
    candidates.find(clear) ??
    candidates[0] ??
    Math.min(Math.max(EDGE_PX, below), Math.max(EDGE_PX, viewport.height - size.height - EDGE_PX));
  return { left, top };
}

export function Toggletip({ term, definition }: ToggletipProps) {
  const id = useId();
  const bubbleId = `${id}-def`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const [openBy, setOpenBy] = useState<OpenBy>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const open = openBy !== null;

  const cancelHoverClose = () => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };

  const close = useCallback((returnFocus: boolean) => {
    cancelHoverClose();
    setOpenBy(null);
    setPos(null);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Escape and outside activation close it (Req 6.3).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close(true);
    };
    const onDown = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (buttonRef.current?.contains(target) || bubbleRef.current?.contains(target))) return;
      close(false);
      // Return focus to the button unless the outside activation focused something else.
      setTimeout(() => {
        const active = document.activeElement;
        if (active === null || active === document.body) buttonRef.current?.focus();
      }, 0);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, close]);

  useEffect(() => cancelHoverClose, []);

  // Place the bubble inside the viewport, off the avoided elements (Req 6.6).
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current;
      const bubble = bubbleRef.current;
      if (!button || !bubble) return;
      const avoid = [...document.querySelectorAll("[data-toggletip-avoid]")].map((el) => el.getBoundingClientRect());
      const b = bubble.getBoundingClientRect();
      setPos(
        placeBubble(
          button.getBoundingClientRect(),
          { width: b.width, height: b.height },
          { width: window.innerWidth, height: window.innerHeight },
          avoid,
        ),
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  const onClick = () => {
    // A press on a hover-opened tip pins it; a press on a pinned tip closes it.
    if (openBy === "press") close(true);
    else {
      cancelHoverClose();
      setOpenBy("press");
    }
  };
  const onEnter = () => {
    cancelHoverClose();
    setOpenBy((o) => o ?? "hover");
  };
  const onLeave = () => {
    if (openBy !== "hover") return;
    cancelHoverClose();
    hoverTimer.current = setTimeout(() => close(false), HOVER_CLOSE_MS);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="toggletip-btn"
        aria-label={t("term.open", { term })}
        aria-expanded={open}
        aria-describedby={open ? bubbleId : undefined}
        data-open={open}
        onClick={onClick}
        onPointerEnter={(e) => e.pointerType === "mouse" && onEnter()}
        onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 7v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="4.6" r="1" fill="currentColor" />
        </svg>
      </button>
      {open
        ? createPortal(
            <span
              ref={bubbleRef}
              id={bubbleId}
              role="tooltip"
              className="toggletip-bubble"
              data-placed={pos !== null}
              style={pos ? { left: pos.left, top: pos.top } : undefined}
              onPointerEnter={(e) => e.pointerType === "mouse" && onEnter()}
              onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}
            >
              <span className="toggletip-term">{term}</span>
              <span className="toggletip-def">{definition}</span>
            </span>,
            document.body,
          )
        : null}
    </>
  );
}
