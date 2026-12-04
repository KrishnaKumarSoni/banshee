import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { appReducer, initialState, SHELL_VIEWS } from "../state";
import { t } from "../strings";

describe("appReducer", () => {
  it("starts on the guided story (guided-experience Req 1.1)", () => {
    expect(initialState.view).toBe("guided");
    expect(initialState.guided.step).toBe("problem");
  });

  it("enters the ward from the superseded start screen only", () => {
    expect(appReducer(initialState, { type: "enterWard" })).toBe(initialState);
    const ward = appReducer({ ...initialState, view: "start" }, { type: "enterWard" });
    expect(ward.view).toBe("ward");
    const grid = appReducer(ward, { type: "setView", view: "grid" });
    expect(appReducer(grid, { type: "enterWard" })).toBe(grid);
  });

  it("switches between shell views and keeps other state", () => {
    let s = appReducer(initialState, { type: "enterWard" });
    for (const view of SHELL_VIEWS) {
      const next = appReducer(s, { type: "setView", view });
      expect(next.view).toBe(view);
      expect(next.replay).toBe(s.replay);
      s = next;
    }
  });
});

describe("App shell", () => {
  const escape = (s: string) => s.replace(/&/g, "&amp;");

  it.each(SHELL_VIEWS)("shows disclaimer and attribution on the %s view (Req 1.4)", (view) => {
    const html = renderToStaticMarkup(<App initial={{ ...initialState, view }} />);
    expect(html).toContain(t("disclaimer.short"));
    expect(html).toContain(escape(t("attribution.prefix")));
    expect(html).toContain(`href="${t("attribution.licenseUrl")}"`);
    expect(html).toContain(t("brand.wordmark"));
    expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>${t(`nav.${view}` as const)}<`));
  });

  it("does not render the shell footer on the superseded start screen", () => {
    const html = renderToStaticMarkup(<App initial={{ ...initialState, view: "start" }} />);
    expect(html).toContain(t("start.enter"));
    expect(html).not.toContain('class="footer"');
  });
});
