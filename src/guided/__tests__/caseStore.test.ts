import { describe, expect, it } from "vitest";
import type { DataStore } from "../../data/dataStore";
import type { Manifest } from "../../data/manifest";
import { createCaseStore } from "../caseStore";

const manifest: Manifest = {
  generatedWith: "test",
  counts: { trueDev: 0, falseDev: 1, trueTest: 0, falseTest: 0 },
  records: [{ recordId: "x1", label: false, split: "dev", channels: [] }],
};

const store = (over: Partial<DataStore>): DataStore => ({
  loadManifest: () => Promise.resolve(manifest),
  loadRecord: () => Promise.reject(Object.assign(new Error("boom"), { reason: "HTTP 500" })),
  ...over,
});

describe("caseStore outcomes (Req 2.5, 21.5)", () => {
  it("reports a manifest failure by name and does not cache it", async () => {
    let calls = 0;
    const cases = createCaseStore(
      store({
        loadManifest: () => {
          calls++;
          return Promise.reject(Object.assign(new Error("x"), { reason: "HTTP 404" }));
        },
      }),
    );
    expect(await cases.defaultCase()).toEqual({ status: "error", kind: "manifest", reason: "HTTP 404" });
    await cases.defaultCase();
    expect(calls).toBe(2);
  });

  it("reports a record load failure as an error, not as unavailable", async () => {
    const warns: string[] = [];
    const orig = console.warn;
    console.warn = (m: string) => warns.push(m);
    try {
      const out = await createCaseStore(store({})).defaultCase();
      expect(out).toEqual({ status: "error", kind: "record", reason: "HTTP 500" });
    } finally {
      console.warn = orig;
    }
  });

  it("reports unavailable when nothing qualifies and nothing failed to load", async () => {
    const empty: Manifest = { ...manifest, records: [] };
    const orig = console.warn;
    console.warn = () => {};
    try {
      const out = await createCaseStore(store({ loadManifest: () => Promise.resolve(empty) })).defaultCase();
      expect(out).toEqual({ status: "unavailable", manifest: empty });
    } finally {
      console.warn = orig;
    }
  });
});
