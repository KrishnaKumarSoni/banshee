// Keyboard shortcuts for App's single keydown listener (design "Hotkeys").
// Pure helpers, so they can be tested without a DOM. Task 13.2 adds 1-4, Space and ?.

/** What the listener may do in response to a key. */
export type HotkeyAction = "toggleMute";

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Minimal shape of an event target; a real DOM Element satisfies it. */
export interface TargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/** Minimal shape of a KeyboardEvent; a real KeyboardEvent satisfies it. */
export interface KeyLike {
  key: string;
  target: unknown;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/** True when focus is in a text input, textarea, select or contenteditable (Req 12.7). */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  const el = target as TargetLike;
  if (typeof el.tagName === "string" && EDITABLE_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.isContentEditable === true) return true;
  // jsdom and some browsers do not compute isContentEditable for descendants.
  if (typeof el.closest === "function" && el.closest('[contenteditable]:not([contenteditable="false"])')) {
    return true;
  }
  return false;
}

/** Maps a key event to an action, or null when it should be ignored. */
export function hotkeyFor(event: KeyLike): HotkeyAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.repeat) return null;
  if (isEditableTarget(event.target)) return null;
  if (event.key === "m" || event.key === "M") return "toggleMute";
  return null;
}
