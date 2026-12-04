// Live_Region (guided-experience Req 11.10, 16.3, 16.4). One polite
// role="status" region for the whole Guided_Story. Announcements go through
// `useAnnouncer`, which clears the region before writing, so the same text
// (e.g. "Alarm: heart stopped" on a second run) is announced again.

import { useCallback, useEffect, useRef, useState } from "react";

/** Delay between clearing and writing, so assistive technology sees a change. */
export const ANNOUNCE_DELAY_MS = 60;

export interface Announcer {
  /** Current text of the region. */
  readonly message: string;
  /** Announce `text` once. */
  readonly announce: (text: string) => void;
}

export function useAnnouncer(): Announcer {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announce = useCallback((text: string) => {
    if (timer.current !== null) clearTimeout(timer.current);
    setMessage("");
    timer.current = setTimeout(() => {
      timer.current = null;
      setMessage(text);
    }, ANNOUNCE_DELAY_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return { message, announce };
}

/** Visually hidden polite status region. Always mounted, so changes are announced. */
export function LiveRegion({ message }: { message: string }) {
  return (
    <div className="guided-sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="guided-live">
      {message}
    </div>
  );
}
