// Ward record store (Req 2.1, 2.2, 2.5, 2.6).
// Fetches manifest.json once, then each Processed_Record lazily when it is
// selected, decodes it with the engine `decode`, and caches it for the session.
// Failed loads reject with RecordLoadError and are not cached, so a retry
// fetches again and the previously shown record stays usable.

import { decode, type ProcessedRecord } from "../engine/index";
import { parseManifest, type Manifest } from "./manifest";
import { manifestUrl, recordUrl } from "./paths";

export type FetchFn = (url: string) => Promise<Response>;

/** A record failed to fetch, parse or decode. `reason` is shown to the user with the id. */
export class RecordLoadError extends Error {
  readonly id: string;
  readonly reason: string;
  constructor(id: string, reason: string) {
    super(`Could not load record ${id}: ${reason}`);
    this.name = "RecordLoadError";
    this.id = id;
    this.reason = reason;
  }
}

/** manifest.json failed to fetch, parse or validate. */
export class ManifestLoadError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Could not load manifest.json: ${reason}`);
    this.name = "ManifestLoadError";
    this.reason = reason;
  }
}

export interface DataStore {
  loadManifest(): Promise<Manifest>;
  loadRecord(id: string): Promise<ProcessedRecord>;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function fetchJson(fetchFn: FetchFn, url: string): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

export function createDataStore(
  fetchFn: FetchFn = (url) => fetch(url),
  base?: string,
): DataStore {
  let manifestP: Promise<Manifest> | null = null;
  const records = new Map<string, Promise<ProcessedRecord>>();

  const loadManifest = (): Promise<Manifest> => {
    if (manifestP === null) {
      const p = fetchJson(fetchFn, manifestUrl(base))
        .then(parseManifest)
        .catch((e: unknown) => {
          throw new ManifestLoadError(reasonOf(e));
        });
      manifestP = p;
      p.catch(() => {
        if (manifestP === p) manifestP = null;
      });
    }
    return manifestP;
  };

  const loadRecord = (id: string): Promise<ProcessedRecord> => {
    const cached = records.get(id);
    if (cached) return cached;
    const p = (async () => {
      let manifest: Manifest;
      try {
        manifest = await loadManifest();
      } catch (e) {
        throw new RecordLoadError(id, reasonOf(e));
      }
      // Only ids from the manifest become file names (no path traversal).
      if (!manifest.records.some((r) => r.recordId === id)) {
        throw new RecordLoadError(id, "not in the manifest");
      }
      try {
        const rec = decode(await fetchJson(fetchFn, recordUrl(id, base)));
        if (rec.recordId !== id) throw new Error(`file holds record ${rec.recordId}`);
        return rec;
      } catch (e) {
        throw new RecordLoadError(id, reasonOf(e));
      }
    })();
    records.set(id, p);
    p.catch(() => {
      if (records.get(id) === p) records.delete(id);
    });
    return p;
  };

  return { loadManifest, loadRecord };
}

const sessionStore = createDataStore();

/** Session-wide manifest load (cached after the first success). */
export const loadManifest = (): Promise<Manifest> => sessionStore.loadManifest();
/** Session-wide lazy record load (cached after the first success). */
export const loadRecord = (id: string): Promise<ProcessedRecord> => sessionStore.loadRecord(id);
