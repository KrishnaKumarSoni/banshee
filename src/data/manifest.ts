// Manifest format and validation, shared by the browser and Node loaders.
// public/data/manifest.json is written by scripts/prepare_data.py.
// No DOM and no Node APIs here, so both loaders can import it.

import type { Role, Split } from "../engine/types";

export interface ManifestChannel {
  name: string;
  role: Role;
}

export interface ManifestEntry {
  recordId: string;
  label: boolean;
  split: Split;
  channels: ManifestChannel[];
}

export interface Manifest {
  generatedWith: string;
  records: ManifestEntry[];
  counts: { trueDev: number; falseDev: number; trueTest: number; falseTest: number };
}

export class ManifestError extends Error {
  constructor(message: string) {
    super(`manifest.json: ${message}`);
    this.name = "ManifestError";
  }
}

const ROLES: readonly string[] = ["ECG", "ABP", "PLETH"];
const SPLITS: readonly string[] = ["dev", "test"];
/** Record ids become file names, so only allow safe characters (no path traversal). */
const RECORD_ID = /^[A-Za-z0-9_-]+$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Validate a parsed manifest.json value. Throws ManifestError on any malformed field. */
export function parseManifest(json: unknown): Manifest {
  if (!isObject(json)) throw new ManifestError("root is not an object");
  if (typeof json.generatedWith !== "string") {
    throw new ManifestError('"generatedWith" is missing or not a string');
  }
  if (!Array.isArray(json.records)) throw new ManifestError('"records" is missing or not an array');

  const seen = new Set<string>();
  const records: ManifestEntry[] = json.records.map((raw: unknown, i: number) => {
    const at = `records[${i}]`;
    if (!isObject(raw)) throw new ManifestError(`${at} is not an object`);
    const { recordId, label, split, channels } = raw;
    if (typeof recordId !== "string" || !RECORD_ID.test(recordId)) {
      throw new ManifestError(`${at}.recordId is missing or has unsafe characters`);
    }
    if (seen.has(recordId)) throw new ManifestError(`${at}.recordId "${recordId}" is duplicated`);
    seen.add(recordId);
    if (typeof label !== "boolean") throw new ManifestError(`${at}.label is not a boolean`);
    if (typeof split !== "string" || !SPLITS.includes(split)) {
      throw new ManifestError(`${at}.split is not "dev" or "test"`);
    }
    if (!Array.isArray(channels)) throw new ManifestError(`${at}.channels is not an array`);
    const chans = channels.map((c: unknown, j: number): ManifestChannel => {
      if (!isObject(c) || typeof c.name !== "string" || typeof c.role !== "string" || !ROLES.includes(c.role)) {
        throw new ManifestError(`${at}.channels[${j}] needs a name and a role of ECG, ABP or PLETH`);
      }
      return { name: c.name, role: c.role as Role };
    });
    return { recordId, label, split: split as Split, channels: chans };
  });

  const c = json.counts;
  if (!isObject(c)) throw new ManifestError('"counts" is missing or not an object');
  const count = (k: string): number => {
    const v = c[k];
    if (typeof v !== "number" || !Number.isInteger(v)) throw new ManifestError(`counts.${k} is not an integer`);
    return v;
  };

  return {
    generatedWith: json.generatedWith,
    records,
    counts: {
      trueDev: count("trueDev"),
      falseDev: count("falseDev"),
      trueTest: count("trueTest"),
      falseTest: count("falseTest"),
    },
  };
}
