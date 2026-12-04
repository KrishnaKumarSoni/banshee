import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createDataStore, RecordLoadError } from "../dataStore";
import { dataUrl, manifestUrl, recordUrl, relativeBase, resultsUrl } from "../paths";

const publicRoot = resolve(fileURLToPath(new URL("../../../public", import.meta.url)));

// Serves real files from public/, records requested URLs, and can fail chosen URLs.
function fileFetch(requested: string[], fail: Set<string> = new Set()) {
  return async (url: string): Promise<Response> => {
    requested.push(url);
    if (fail.has(url)) return new Response("boom", { status: 500 });
    try {
      return new Response(readFileSync(resolve(publicRoot, url.replace(/^\.\//, "")), "utf8"));
    } catch {
      return new Response("not found", { status: 404 });
    }
  };
}

describe("paths", () => {
  it("builds relative URLs that never start with /", () => {
    for (const base of [undefined, "", "/", "/banshee/", "./", "."]) {
      for (const url of [dataUrl("manifest.json", base as string), resultsUrl("benchmark.json", base as string)]) {
        expect(url.startsWith("/")).toBe(false);
      }
    }
    expect(relativeBase("/")).toBe("./");
    expect(manifestUrl("./")).toBe("./data/manifest.json");
    expect(recordUrl("a103l", "./")).toBe("./data/a103l.json");
    expect(resultsUrl("benchmark.json", "./")).toBe("./results/benchmark.json");
  });
});

describe("dataStore", () => {
  it("loads the manifest, then records lazily, decoded and cached", async () => {
    const requested: string[] = [];
    const store = createDataStore(fileFetch(requested), "./");
    const m = await store.loadManifest();
    expect(m.records).toHaveLength(122);
    expect(requested).toEqual(["./data/manifest.json"]);

    const id = m.records[0]!.recordId;
    const a = await store.loadRecord(id);
    const b = await store.loadRecord(id);
    expect(a).toBe(b);
    expect(a.recordId).toBe(id);
    expect(a.channels.length).toBeGreaterThan(0);
    expect(requested).toEqual(["./data/manifest.json", `./data/${id}.json`]);
  });

  it("rejects with RecordLoadError naming the id, does not cache the failure, keeps other records", async () => {
    const requested: string[] = [];
    const fail = new Set<string>();
    const store = createDataStore(fileFetch(requested, fail), "./");
    const m = await store.loadManifest();
    const [good, bad] = [m.records[0]!.recordId, m.records[1]!.recordId];
    const goodRec = await store.loadRecord(good);

    fail.add(`./data/${bad}.json`);
    const err = await store.loadRecord(bad).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RecordLoadError);
    expect((err as RecordLoadError).id).toBe(bad);
    expect((err as RecordLoadError).reason).toMatch(/500/);

    expect(await store.loadRecord(good)).toBe(goodRec);
    fail.clear();
    expect((await store.loadRecord(bad)).recordId).toBe(bad);
  });

  it("rejects ids outside the manifest without fetching them", async () => {
    const requested: string[] = [];
    const store = createDataStore(fileFetch(requested), "./");
    const err = await store.loadRecord("../secret").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RecordLoadError);
    expect((err as RecordLoadError).id).toBe("../secret");
    expect(requested).toEqual(["./data/manifest.json"]);
  });

  it("rejects records that fail to decode", async () => {
    const store = createDataStore(async (url) =>
      url.endsWith("manifest.json")
        ? new Response(readFileSync(resolve(publicRoot, "data/manifest.json"), "utf8"))
        : new Response(JSON.stringify({ nonsense: true })),
    "./");
    const err = await store.loadRecord("a103l").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RecordLoadError);
    expect((err as RecordLoadError).id).toBe("a103l");
  });
});
