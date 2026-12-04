import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createRecordLoader } from "./loadRecords";

// Serves real files from public/data/ and records which URLs were requested.
function fileFetch(requested: string[]) {
  const root = resolve(fileURLToPath(new URL("../../public", import.meta.url)));
  return async (url: string): Promise<Response> => {
    requested.push(url);
    const path = url.replace(/^\.\//, "");
    try {
      return new Response(readFileSync(resolve(root, path), "utf8"), { status: 200 });
    } catch {
      return new Response("not found", { status: 404 });
    }
  };
}

describe("browser record loader", () => {
  it("fetches the manifest, then each record lazily and once, relative to the base", async () => {
    const requested: string[] = [];
    const loader = createRecordLoader("./", fileFetch(requested));
    const m = await loader.manifest();
    expect(m.records).toHaveLength(122);
    expect(requested).toEqual(["./data/manifest.json"]);

    const id = m.records[0]!.recordId;
    const a = await loader.record(id);
    const b = await loader.record(id);
    expect(a).toBe(b);
    expect(a.recordId).toBe(id);
    expect(requested).toEqual(["./data/manifest.json", `./data/${id}.json`]);
  });

  it("rejects ids that are not in the manifest without fetching them", async () => {
    const requested: string[] = [];
    const loader = createRecordLoader("./", fileFetch(requested));
    await expect(loader.record("../secret")).rejects.toThrow(/not in the manifest/);
    expect(requested).toEqual(["./data/manifest.json"]);
  });
});
