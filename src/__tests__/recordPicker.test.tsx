import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelRoles, filterRecords, RecordPicker } from "../components/RecordPicker";
import type { Manifest, ManifestEntry } from "../data/manifest";
import { t } from "../strings";

const rec = (recordId: string, label: boolean, split: "dev" | "test", roles: string[]): ManifestEntry => ({
  recordId,
  label,
  split,
  channels: roles.map((role, i) => ({ name: `${role}${i}`, role: role as "ECG" | "ABP" | "PLETH" })),
});

const records = [
  rec("a103l", false, "dev", ["ECG", "ECG", "PLETH"]),
  rec("a105l", true, "test", ["ECG", "ABP"]),
  rec("a203l", true, "dev", ["PLETH", "ECG"]),
];
const manifest: Manifest = {
  generatedWith: "test",
  records,
  counts: { trueDev: 1, falseDev: 1, trueTest: 1, falseTest: 0 },
};

describe("filterRecords (Req 2.3)", () => {
  it("filters by id substring, case-insensitive", () => {
    expect(filterRecords(records, { query: "A10", label: "all", split: "all" }).map((r) => r.recordId)).toEqual([
      "a103l",
      "a105l",
    ]);
  });
  it("filters by Expert_Label and Split together", () => {
    expect(filterRecords(records, { query: "", label: "true", split: "dev" }).map((r) => r.recordId)).toEqual([
      "a203l",
    ]);
    expect(filterRecords(records, { query: "", label: "false", split: "test" })).toEqual([]);
  });
});

describe("channelRoles (Req 2.4)", () => {
  it("lists distinct roles in ECG, ABP, PLETH order with channel names", () => {
    const [first, , third] = records as [ManifestEntry, ManifestEntry, ManifestEntry];
    expect(channelRoles(third.channels).map((g) => g.role)).toEqual(["ECG", "PLETH"]);
    expect(channelRoles(first.channels)[0]?.names).toEqual(["ECG0", "ECG1"]);
  });
});

describe("RecordPicker render (Req 2.3, 2.4)", () => {
  it("lists id, Expert_Label, Split and roles, and marks the selection", () => {
    const html = renderToStaticMarkup(<RecordPicker manifest={manifest} selectedId="a105l" onSelect={() => {}} />);
    for (const r of records) expect(html).toContain(`>${r.recordId}<`);
    expect(html).toContain(`>${t("label.true")}<`);
    expect(html).toContain(`>${t("label.false")}<`);
    expect(html).toContain(`>${t("split.test")}<`);
    expect(html).toContain("role-abp");
    expect(html).toContain(t("picker.count", { shown: 3, total: 3 }));
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).not.toMatch(/false alarm/i);
  });
  it("shows the loading note without a manifest", () => {
    const html = renderToStaticMarkup(<RecordPicker manifest={null} selectedId={null} onSelect={() => {}} />);
    expect(html).toContain(t("picker.loading"));
  });
});
