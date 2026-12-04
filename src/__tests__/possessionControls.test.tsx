import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PossessionControls } from "../components/PossessionControls";
import { t } from "../strings";
import { initialPossession } from "../ui/possessionConfig";

const channels = [
  { name: "II", role: "ECG" as const },
  { name: "ABP", role: "ABP" as const },
];

describe("PossessionControls render (Req 7.1)", () => {
  it("shows the record's channels, four possessions, ranges and the seed", () => {
    const config = { ...initialPossession, channel: "ABP", family: "ghostPulse" as const };
    const html = renderToStaticMarkup(<PossessionControls channels={channels} config={config} dispatch={() => {}} />);
    expect(html).toContain(t("lab.channelOption", { name: "ABP", role: "ABP" }));
    for (const f of ["disconnect", "noise", "freeze", "ghostPulse"] as const) {
      expect(html).toContain(`>${t(`possession.${f}`)}<`);
    }
    expect(html).not.toContain(t("possession.pulseShapedNoise"));
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('min="0" max="30" step="0.5"');
    expect(html).toContain('min="30" max="200" step="1"');
    expect(html).toContain('min="0" max="0.2" step="0.01"');
    expect(html).toContain(t("lab.startValue", { sec: "15.0" }));
    expect(html).toContain(`>${initialPossession.seed}<`);
    expect(html).toContain(`>${t("lab.reroll")}<`);
    expect(html).not.toMatch(/false alarm/i);
  });

  it("disables the ghost pulse parameters for other possessions and everything without a record", () => {
    const noise = renderToStaticMarkup(
      <PossessionControls channels={channels} config={{ ...initialPossession, channel: "II" }} dispatch={() => {}} />,
    );
    expect(noise).toMatch(/<fieldset class="possess-ghost" disabled/);
    const empty = renderToStaticMarkup(
      <PossessionControls channels={[]} config={initialPossession} dispatch={() => {}} />,
    );
    expect(empty).toContain(t("lab.noRecord"));
    expect(empty).toMatch(/<fieldset class="possess-body" disabled/);
  });
});
