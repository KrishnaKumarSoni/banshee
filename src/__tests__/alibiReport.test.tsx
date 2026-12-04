import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlibiReport } from "../components/AlibiReport";
import { VerdictBanner } from "../components/VerdictBanner";
import { WitnessCard } from "../components/WitnessCard";
import type { Analysis, AnalysisError } from "../data/analysis";
import { bannerText } from "../data/analysis";
import type { ChannelReport } from "../engine/index";
import { t } from "../strings";

const ecg: ChannelReport = {
  name: "II",
  role: "ECG",
  trusted: false,
  silentWitness: false,
  failedCheck: 1,
  failedCheckName: "flatline",
  beatsFound: 0,
  heartRateBpm: null,
  longestGapSec: 16,
};
const abp: ChannelReport = {
  name: "ABP",
  role: "ABP",
  trusted: true,
  silentWitness: false,
  failedCheck: null,
  failedCheckName: null,
  beatsFound: 21,
  heartRateBpm: 78.4,
  longestGapSec: 0.84,
};

const ok: Analysis = {
  ok: true,
  recordId: "a103l",
  verdict: "SUPPRESS",
  explanation: { channelReports: [ecg, abp], rule: { id: "alibi-confirmed", text: "ABP shows beats throughout." } },
  naive: { verdict: "SUPPRESS", channelReports: [], rule: { id: "naive", text: "naive" } },
  beats: {},
};
const err: AnalysisError = { ok: false, recordId: "a103l", message: "Engine error: boom. No verdict is shown.", detail: "boom" };

const html = (el: ReactElement) => renderToStaticMarkup(el);
const report = (p: Partial<Parameters<typeof AlibiReport>[0]>) =>
  html(<AlibiReport recordId="a103l" label={false} result={ok} revealCount={2} showRule showVerdict {...p} />);

describe("WitnessCard (Req 4.3)", () => {
  it("shows name, role, class, failed check phrase, beats, HR and longest gap", () => {
    const s = html(<WitnessCard report={ecg} />);
    for (const text of ["II", "ECG", "No evidence", t("check.1"), "16.0 s", "—"]) expect(s).toContain(text);
    const a = html(<WitnessCard report={abp} />);
    for (const text of ["Alibi witness", "21", "78 bpm", "0.8 s"]) expect(a).toContain(text);
    expect(a).toContain("role-abp");
  });
});

describe("VerdictBanner (Req 5.3, 13.7)", () => {
  it("shows the engine display label as text for both verdicts", () => {
    expect(html(<VerdictBanner verdict="RETAIN" />)).toContain(bannerText("RETAIN"));
    expect(html(<VerdictBanner verdict="RETAIN" />)).toContain("is-retain");
    expect(html(<VerdictBanner verdict="SUPPRESS" />)).toContain(bannerText("SUPPRESS"));
    expect(html(<VerdictBanner verdict="SUPPRESS" />)).toContain("is-suppress");
  });
});

describe("AlibiReport (Req 4.4, 4.7)", () => {
  it("lays out case number, witnesses in order, rule, verdict and expert label", () => {
    const s = report({});
    const order = ["Case no. a103l", ">II<", ">ABP<", "ABP shows beats throughout.", "rule: alibi-confirmed", bannerText("SUPPRESS"), "Expert label: not asystole"];
    let last = -1;
    for (const text of order) {
      const i = s.indexOf(text);
      expect(i, text).toBeGreaterThan(last);
      last = i;
    }
    expect(s.toLowerCase()).not.toMatch(/false[\s-]+alarm/);
  });

  it("reveals witnesses progressively and hides rule and verdict until asked", () => {
    const s = report({ revealCount: 1, showRule: false, showVerdict: false });
    expect(s).toContain(">II<");
    expect(s).not.toContain(">ABP<");
    expect(s).toContain(t("report.questioning"));
    expect(s).not.toContain("alibi-confirmed");
    expect(s).not.toContain(bannerText("SUPPRESS"));
  });

  it("keeps the expert label (the answer key) hidden until the verdict is shown", () => {
    for (const label of [true, false]) {
      const before = report({ label, revealCount: 2, showRule: true, showVerdict: false });
      expect(before).not.toContain("Expert label");
      expect(report({ label, showVerdict: true })).toContain("Expert label");
    }
  });

  it("shows the true asystole expert label", () => {
    expect(report({ label: true })).toContain("Expert label: true asystole");
  });

  it("shows Engine error and no verdict banner on an engine error", () => {
    const s = report({ result: err });
    expect(s).toContain("Engine error");
    expect(s).not.toContain("verdict-banner");
    expect(s).not.toContain(bannerText("RETAIN"));
    expect(s).not.toContain(bannerText("SUPPRESS"));
  });
});
