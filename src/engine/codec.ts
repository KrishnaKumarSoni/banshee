// Record_Codec (Req 3). Decodes Processed_Record JSON into physical-unit arrays
// and encodes physical arrays into the stored integer format.
// physical = stored * scale + offset; stored null <-> physical NaN.
// Pure TypeScript: runs on fetched JSON in the browser and on parsed files in Node.

import { SPEC } from "./thresholds";
import type { Channel, ProcessedRecord, Role, Split } from "./types";

/** One channel as stored on disk in public/data/<id>.json. */
export interface EncodedChannel {
  scale: number;
  offset: number;
  /** Integers; null marks a missing or non-finite sample. */
  samples: (number | null)[];
}

export interface ChannelJSON extends EncodedChannel {
  name: string;
  role: Role;
}

/** On-disk Processed_Record format written by scripts/prepare_data.py. */
export interface ProcessedRecordJSON {
  recordId: string;
  label: boolean;
  split: Split;
  fs: number;
  onsetSec: number;
  channels: ChannelJSON[];
}

/** Decode failure. Names the record and the offending field (Req 3.2). */
export class CodecError extends Error {
  readonly recordId: string;
  readonly field: string;

  constructor(recordId: string, field: string, problem: string) {
    super(`Record ${recordId}: field "${field}" ${problem}`);
    this.name = "CodecError";
    this.recordId = recordId;
    this.field = field;
  }
}

const ROLES: readonly Role[] = ["ECG", "ABP", "PLETH"];
const SPLITS: readonly Split[] = ["dev", "test"];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Decode a Processed_Record JSON value (already parsed). Input is untrusted,
 * so every field is validated. Throws CodecError on any missing or malformed field.
 */
export function decode(json: unknown): ProcessedRecord {
  if (!isObject(json)) {
    throw new CodecError("<unknown>", "(root)", "is not an object");
  }
  const recordId =
    typeof json.recordId === "string" && json.recordId.length > 0 ? json.recordId : null;
  if (recordId === null) {
    throw new CodecError("<unknown>", "recordId", "is missing or not a non-empty string");
  }
  const fail = (field: string, problem: string): never => {
    throw new CodecError(recordId, field, problem);
  };

  if (typeof json.label !== "boolean") fail("label", "is missing or not a boolean");
  if (typeof json.split !== "string" || !SPLITS.includes(json.split as Split)) {
    fail("split", 'is missing or not "dev" or "test"');
  }
  if (json.fs !== SPEC.FS_HZ) fail("fs", `is missing or not ${SPEC.FS_HZ}`);
  if (json.onsetSec !== SPEC.ONSET_SEC) fail("onsetSec", `is missing or not ${SPEC.ONSET_SEC}`);
  if (!Array.isArray(json.channels)) fail("channels", "is missing or not an array");

  const channels: Channel[] = (json.channels as unknown[]).map((raw, i) =>
    decodeChannel(raw, `channels[${i}]`, fail),
  );

  return {
    recordId,
    label: json.label as boolean,
    split: json.split as Split,
    fs: SPEC.FS_HZ,
    channels,
  };
}

function decodeChannel(
  raw: unknown,
  path: string,
  fail: (field: string, problem: string) => never,
): Channel {
  if (!isObject(raw)) return fail(path, "is not an object");
  const name = raw.name;
  if (typeof name !== "string" || name.length === 0) {
    return fail(`${path}.name`, "is missing or not a non-empty string");
  }
  const role = raw.role;
  if (typeof role !== "string" || !ROLES.includes(role as Role)) {
    return fail(`${path}.role`, "is missing or not ECG, ABP or PLETH");
  }
  const scale = raw.scale;
  if (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0) {
    return fail(`${path}.scale`, "is missing or not a finite positive number");
  }
  const offset = raw.offset;
  if (typeof offset !== "number" || !Number.isFinite(offset)) {
    return fail(`${path}.offset`, "is missing or not a finite number");
  }
  const stored = raw.samples;
  if (!Array.isArray(stored)) return fail(`${path}.samples`, "is missing or not an array");
  if (stored.length !== SPEC.SAMPLES_PER_CHANNEL) {
    return fail(
      `${path}.samples`,
      `has ${stored.length} samples, expected ${SPEC.SAMPLES_PER_CHANNEL}`,
    );
  }

  const samples = new Float64Array(stored.length);
  for (let i = 0; i < stored.length; i++) {
    const s: unknown = stored[i];
    if (s === null) {
      samples[i] = NaN;
    } else if (typeof s === "number" && Number.isInteger(s)) {
      samples[i] = s * scale + offset;
    } else {
      return fail(`${path}.samples[${i}]`, "is not an integer or null");
    }
  }
  return { name, role: role as Role, samples };
}

/**
 * Encode physical samples into the stored integer format (Req 3.3).
 * stored = round((physical - offset) / scale); non-finite samples become null.
 * The decoded value is within scale / 2 of the original (Req 3.5).
 */
export function encode(samples: ArrayLike<number>, scale: number, offset: number): EncodedChannel {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`encode: scale must be a finite positive number, got ${scale}`);
  }
  if (!Number.isFinite(offset)) {
    throw new RangeError(`encode: offset must be a finite number, got ${offset}`);
  }
  const out: (number | null)[] = new Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i] as number;
    const stored = Number.isFinite(x) ? Math.round((x - offset) / scale) : NaN;
    // "+ 0" turns -0 into 0 so the stored form matches its JSON serialisation.
    out[i] = Number.isSafeInteger(stored) ? stored + 0 : null;
  }
  return { scale, offset, samples: out };
}

/** Encode a decoded record back into the on-disk JSON format. */
export function encodeRecord(
  record: ProcessedRecord,
  scales: readonly { scale: number; offset: number }[],
): ProcessedRecordJSON {
  return {
    recordId: record.recordId,
    label: record.label,
    split: record.split,
    fs: record.fs,
    onsetSec: SPEC.ONSET_SEC,
    channels: record.channels.map((ch, i) => {
      const so = scales[i];
      if (so === undefined) {
        throw new RangeError(`encodeRecord: no scale/offset for channel ${ch.name}`);
      }
      return { name: ch.name, role: ch.role, ...encode(ch.samples, so.scale, so.offset) };
    }),
  };
}
