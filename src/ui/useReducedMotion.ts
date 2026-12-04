// Reduced_Motion (Req 4.9, 7.4, 9.5, 13.5): true while the browser reports
// `prefers-reduced-motion: reduce`. Subscribes to the media query, so a change
// in system settings takes effect without a reload. False when matchMedia is
// unavailable (Node, old browsers).

import { useSyncExternalStore } from "react";

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function mediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

function subscribe(onChange: () => void): () => void {
  const mq = mediaQuery();
  if (!mq) return () => {};
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }
  // Safari < 14.
  mq.addListener?.(onChange);
  return () => mq.removeListener?.(onChange);
}

/** Current value, read outside React (e.g. inside a rAF loop). */
export function prefersReducedMotion(): boolean {
  return mediaQuery()?.matches ?? false;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
