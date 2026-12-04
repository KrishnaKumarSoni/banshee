// Browser record loader (Req 3.6). Fetches manifest.json once, then each
// Processed_Record lazily on first request. Every record goes through codec.decode.
// URLs are relative to the Vite base (import.meta.env.BASE_URL, "./" in this
// project), so the static build works from a GitHub Pages sub-path.

import { decode } from "../engine/codec";
import type { ProcessedRecord } from "../engine/types";
import { parseManifest, type Manifest } from "./manifest";

export type FetchFn = (url: string) => Promise<Response>;

export interface RecordLoader {
  /** Fetches and validates manifest.json (cached after the first call). */
  manifest(): Promise<Manifest>;
  /** Fetches and decodes one record on first request (cached). Rejects for ids not in the manifest. */
  record(recordId: string): Promise<ProcessedRecord>;
}

function joinBase(base: string, path: string): string {
  return base.endsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

async function fetchJson(fetchFn: FetchFn, url: string): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  return res.json();
}

export function createRecordLoader(
  baseUrl: string = import.meta.env.BASE_URL,
  fetchFn: FetchFn = (url) => fetch(url),
): RecordLoader {
  const dataUrl = (file: string) => joinBase(joinBase(baseUrl, "data"), file);
  let manifestP: Promise<Manifest> | null = null;
  const recordPs = new Map<string, Promise<ProcessedRecord>>();

  const manifest = (): Promise<Manifest> => {
    if (manifestP === null) {
      manifestP = fetchJson(fetchFn, dataUrl("manifest.json")).then(parseManifest);
      // Allow a retry after a failed fetch instead of caching the failure.
      manifestP.catch(() => {
        manifestP = null;
      });
    }
    return manifestP;
  };

  const record = (recordId: string): Promise<ProcessedRecord> => {
    const cached = recordPs.get(recordId);
    if (cached) return cached;
    const p = manifest().then(async (m) => {
      if (!m.records.some((r) => r.recordId === recordId)) {
        throw new Error(`Record ${recordId} is not in the manifest`);
      }
      const rec = decode(await fetchJson(fetchFn, dataUrl(`${recordId}.json`)));
      if (rec.recordId !== recordId) {
        throw new Error(`File ${recordId}.json holds record ${rec.recordId}`);
      }
      return rec;
    });
    recordPs.set(recordId, p);
    p.catch(() => recordPs.delete(recordId));
    return p;
  };

  return { manifest, record };
}
