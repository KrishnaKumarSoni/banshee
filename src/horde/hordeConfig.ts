// Horde view configuration (haunted-ward task 9.4).
//
// HORDE_ENABLED gates the Horde tab content until the worker/client (task 9.1)
// lands. While false, App keeps the placeholder in the horde slot.
//
// HORDE_BUDGETS is PROVISIONAL: the offered attack counts and the default are
// placeholders until runHorde throughput is measured in the browser. The target
// is a default run of about 30 s. Change only these numbers when that is known.

declare const __BANSHEE_HORDE_ENABLED__: boolean | undefined;

/**
 * False until the Horde worker lands. A build-time `define` of
 * `__BANSHEE_HORDE_ENABLED__` (used only for local visual checks, never
 * committed) can turn it on without editing this file.
 */
export const HORDE_ENABLED: boolean =
  typeof __BANSHEE_HORDE_ENABLED__ !== "undefined" ? __BANSHEE_HORDE_ENABLED__ === true : true;

/** Provisional budget options (attack counts) and default; see the note above. */
export const HORDE_BUDGETS: { readonly budgets: readonly number[]; readonly defaultBudget: number } = {
  // Measured 2026-12-04, Node 20 / tsx on the dev Mac, all 122 records, batch 1:
  // ~15-24 attacks/s (~20/s). In headless Chrome (Vite dev, worker) on the same
  // Mac: 200 attacks in 6.5 s, 600 in 17.0 s, ~30-35 attacks/s.
  // Default 1000 is about 30 s in the browser.
  budgets: [300, 1000, 3000],
  defaultBudget: 1000,
};
