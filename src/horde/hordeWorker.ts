/// <reference lib="webworker" />
// Horde Web Worker (haunted-ward task 9.1). Loads every record, then runs the
// engine's runHorde over all attack families. Results are passed through as the
// engine reports them; nothing is re-derived here.

import { decode, runHorde, DEFAULT_HORDE_BATCH_SIZE } from "../engine";
import type { ProcessedRecord } from "../engine/types";
import { parseManifest } from "../data/manifest";
import { manifestUrl, recordUrl } from "../data/paths";
import type { HordeFromWorker, HordeToWorker } from "./hordeProtocol";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let cancelled = false;
let running = false;

const post = (msg: HordeFromWorker): void => ctx.postMessage(msg);

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  return res.json();
}

async function start(msg: Extract<HordeToWorker, { type: "start" }>): Promise<void> {
  const manifest = parseManifest(await fetchJson(manifestUrl(msg.baseUrl)));
  const total = manifest.records.length;
  const records: { record: ProcessedRecord; label: boolean }[] = [];
  post({ type: "loading", loaded: 0, total });
  for (const entry of manifest.records) {
    if (cancelled) break;
    const record = decode(await fetchJson(recordUrl(entry.recordId, msg.baseUrl)));
    records.push({ record, label: entry.label });
    post({ type: "loading", loaded: records.length, total });
  }
  const result = await runHorde({
    records,
    budget: cancelled ? 0 : msg.budget,
    seed: msg.seed,
    batchSize: msg.batchSize ?? DEFAULT_HORDE_BATCH_SIZE,
    onBatch: (progress) => post({ type: "progress", progress }),
    shouldCancel: () => cancelled,
  });
  post({ type: "done", result, partial: result.cancelled || cancelled || result.attacksTried < msg.budget });
}

ctx.onmessage = (ev: MessageEvent<HordeToWorker>) => {
  const msg = ev.data;
  if (msg.type === "cancel") {
    cancelled = true;
    return;
  }
  if (msg.type === "start" && !running) {
    running = true;
    cancelled = false;
    start(msg)
      .catch((e: unknown) => post({ type: "error", message: e instanceof Error ? e.message : String(e) }))
      .finally(() => {
        running = false;
      });
  }
};
