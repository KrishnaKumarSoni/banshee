// Session cache for the Selected_Record (guided-experience Req 2, 21.2, 21.5;
// Amendment A2, A3). The initial selection comes from the Case_Verifier
// (`verifyDefault`); every other record is loaded lazily through the shared
// data store and analysed by the answer-blind adapter, exactly the same way.
// Stores nothing across sessions: every verdict comes from the engine at
// runtime (Req 2.8). No UI path calls `verifyArrest` (A7.3).

import { analyse } from "../data/analysis";
import { loadManifest, loadRecord, type DataStore } from "../data/dataStore";
import type { Manifest } from "../data/manifest";
import type { ProcessedRecord } from "../engine/index";
import { verifyDefault, type LoadRecord, type VerifiedCase } from "./caseVerifier";

export type CaseOutcome =
  | { status: "ready"; manifest: Manifest; verified: Extract<VerifiedCase, { ok: true }> }
  /** Every record loaded, none passed the check. */
  | { status: "unavailable"; manifest: Manifest }
  /** The manifest or a record failed to load, or the engine threw on the record. */
  | { status: "error"; kind: "manifest" | "record" | "engine"; reason: string };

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

/** Load and analyse one manifest record, with no check: the engine's output is shown as returned (A3.2). */
async function runRecord(store: DataStore, id: string): Promise<CaseOutcome> {
  let manifest: Manifest;
  try {
    manifest = await store.loadManifest();
  } catch (e) {
    return { status: "error", kind: "manifest", reason: reasonOf(e) };
  }
  let record: ProcessedRecord;
  try {
    record = await store.loadRecord(id);
  } catch (e) {
    return { status: "error", kind: "record", reason: reasonOf(e) };
  }
  const analysis = analyse(record);
  if (!analysis.ok) return { status: "error", kind: "engine", reason: analysis.detail };
  return { status: "ready", manifest, verified: { ok: true, record, analysis } };
}

export interface CaseStore {
  /** The manifest alone, for the Problem_Statistic and the Recording_Picker. */
  manifest(): Promise<Manifest>;
  /** The runtime-verified Default_Case: the initial Selected_Record only (A2.4). */
  defaultCase(): Promise<CaseOutcome>;
  /** Any manifest record, loaded lazily and analysed by the engine (A3.1). */
  recordCase(id: string): Promise<CaseOutcome>;
  /** The first record in manifest order whose label is asystole (Expert Mode hotkeys 2 and 3). */
  firstAsystoleCase(): Promise<CaseOutcome>;
}

/** A store that loads each case once and caches the outcome; errors are not cached. */
export function createCaseStore(store: DataStore = { loadManifest, loadRecord }): CaseStore {
  let defaultP: Promise<CaseOutcome> | undefined;
  const records = new Map<string, Promise<CaseOutcome>>();

  const recordCase = (id: string): Promise<CaseOutcome> => {
    const hit = records.get(id);
    if (hit) return hit;
    const p = runRecord(store, id);
    records.set(id, p);
    p.then((o) => {
      if (o.status === "error" && records.get(id) === p) records.delete(id);
    });
    return p;
  };

  const defaultCase = (): Promise<CaseOutcome> => {
    if (defaultP) return defaultP;
    const p = run(store, (m, load) => verifyDefault(m, load, (r) => analyse(r)));
    defaultP = p;
    p.then((o) => {
      if (o.status === "error" && defaultP === p) defaultP = undefined;
      // The verified default is then an ordinary selection: the same outcome,
      // so the same record and analysis objects, whichever way it is asked for.
      if (o.status === "ready" && !records.has(o.verified.record.recordId)) {
        records.set(o.verified.record.recordId, p);
      }
    });
    return p;
  };

  const firstAsystoleCase = async (): Promise<CaseOutcome> => {
    let manifest: Manifest;
    try {
      manifest = await store.loadManifest();
    } catch (e) {
      return { status: "error", kind: "manifest", reason: reasonOf(e) };
    }
    const entry = manifest.records.find((r) => r.label === true);
    return entry ? recordCase(entry.recordId) : { status: "unavailable", manifest };
  };

  return { manifest: () => store.loadManifest(), defaultCase, recordCase, firstAsystoleCase };
}

/** The app-wide case store. */
export const sessionCases: CaseStore = createCaseStore();
