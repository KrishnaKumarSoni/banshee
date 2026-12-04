// Node record loader (Req 3.6, 16.1). Reads public/data/ and decodes every
// record through codec.decode, exactly as the browser does.
//
// Dev-only tuning (Req 16.1): the split filter is applied to the manifest
// BEFORE any record file is read, so loadDevRecords() never opens a test file.
// Tuning scripts must use loadDevRecords(); only the benchmark, data check and
// tests may load "test" or "all".

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "../../src/engine/codec";
import type { ProcessedRecord, Split } from "../../src/engine/types";
import { parseManifest, type Manifest } from "../../src/data/manifest";

export const DEFAULT_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../public/data");

export type SplitFilter = Split | "all";

export interface LoadOptions {
  /** Defaults to public/data/. */
  dataDir?: string;
}

export function loadManifest(opts: LoadOptions = {}): Manifest {
  const dir = opts.dataDir ?? DEFAULT_DATA_DIR;
  return parseManifest(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
}

/** Load and decode one record file. */
export function loadRecord(recordId: string, opts: LoadOptions = {}): ProcessedRecord {
  const dir = opts.dataDir ?? DEFAULT_DATA_DIR;
  const rec = decode(JSON.parse(readFileSync(join(dir, `${recordId}.json`), "utf8")));
  if (rec.recordId !== recordId) {
    throw new Error(`File ${recordId}.json holds record ${rec.recordId}`);
  }
  return rec;
}

/**
 * Load records in manifest order. The split argument is required so a caller
 * must say explicitly which split it reads. Throws if a record file's split or
 * label disagrees with the manifest.
 */
export function loadRecords(split: SplitFilter, opts: LoadOptions = {}): ProcessedRecord[] {
  const manifest = loadManifest(opts);
  return manifest.records
    .filter((e) => split === "all" || e.split === split)
    .map((e) => {
      const rec = loadRecord(e.recordId, opts);
      if (rec.split !== e.split || rec.label !== e.label) {
        throw new Error(`Record ${e.recordId}: file split/label disagree with manifest.json`);
      }
      return rec;
    });
}

/** The only loader tuning code should use: dev records only (Req 16.1). */
export function loadDevRecords(opts: LoadOptions = {}): ProcessedRecord[] {
  return loadRecords("dev", opts);
}
