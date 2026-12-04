// Session cache for the verified Story_Cases (guided-experience Req 2, 14.2, 21.2, 21.5).
// Runs the Case_Verifier once per session through the shared data store and the
// answer-blind analysis adapter. Stores nothing across sessions: every verdict
// comes from the engine at runtime (Req 2.8).

import { analyse } from "../data/analysis";
import { loadManifest, loadRecord, type DataStore } from "../data/dataStore";
import type { Manifest } from "../data/manifest";
import { verifyArrest, verifyDefault, type LoadRecord, type VerifiedCase } from "./caseVerifier";

export type CaseOutcome =
  | { status: "ready"; manifest: Manifest; verified: Extract<VerifiedCase, { ok: true }> }
  /** Every record loaded, none passed the check. */
  | { status: "unavailable"; manifest: Manifest }
  /** The manifest, or a record needed for the check, failed to load. */
  | { status: "error"; kind: "manifest" | "record"; reason: string };

const reasonOf = (e: unknown): string =>
  typeof e === "object" && e !== null && "reason" in e && typeof (e as { reason: unknown }).reason === "string"
    ? (e as { reason: string }).reason
    : e instanceof Error
      ? e.message
      : String(e);

type Verify = (manifest: Manifest, load: LoadRecord) => Promise<VerifiedCase>;

async function run(store: DataStore, verify: Verify): Promise<CaseOutcome> {
  let manifest: Manifest;
  try {
    manifest = await store.loadManifest();
  } catch (e) {
    return { status: "error", kind: "manifest", reason: reasonOf(e) };
  }
  // Remember the first load failure, so "nothing passed" caused by a failed
  // fetch is reported as a load error rather than as "unavailable".
  let loadFailure: string | null = null;
  const load: LoadRecord = (id) =>
    store.loadRecord(id).catch((e: unknown) => {
      loadFailure ??= reasonOf(e);
      throw e;
    });
  const verified = await verify(manifest, load);
  if (verified.ok) return { status: "ready", manifest, verified };
  if (loadFailure !== null) return { status: "error", kind: "record", reason: loadFailure };
  return { status: "unavailable", manifest };
}

export interface CaseStore {
  /** The manifest alone, for the Problem_Statistic before verification ends. */
  manifest(): Promise<Manifest>;
  defaultCase(): Promise<CaseOutcome>;
  arrestCase(): Promise<CaseOutcome>;
}

/** A store that verifies each case once and caches the outcome; errors are not cached. */
export function createCaseStore(store: DataStore = { loadManifest, loadRecord }): CaseStore {
  const cache: { default?: Promise<CaseOutcome>; arrest?: Promise<CaseOutcome> } = {};
  const memo = (key: "default" | "arrest", verify: Verify): Promise<CaseOutcome> => {
    const hit = cache[key];
    if (hit) return hit;
    const p = run(store, verify);
    cache[key] = p;
    p.then((o) => {
      if (o.status === "error" && cache[key] === p) delete cache[key];
    });
    return p;
  };
  return {
    manifest: () => store.loadManifest(),
    defaultCase: () => memo("default", (m, load) => verifyDefault(m, load, (r) => analyse(r))),
    arrestCase: () => memo("arrest", (m, load) => verifyArrest(m, load, (r) => analyse(r))),
  };
}

/** The app-wide case store. */
export const sessionCases: CaseStore = createCaseStore();
