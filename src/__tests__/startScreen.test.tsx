import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AudioEngine, type AudioStatus } from "../audio/AudioEngine";
import { muteLabelKey } from "../components/MuteIndicator";
import { appReducer, initialState, type AppState } from "../state";
import { App, enterWardWith } from "../App";
import { t } from "../strings";
import { hotkeyFor, isEditableTarget } from "../ui/hotkeys";
import { StartScreen } from "../views/StartScreen";

const escape = (s: string) => s.replace(/&/g, "&amp;");

describe("StartScreen (Req 1.1, 1.5)", () => {
  const html = renderToStaticMarkup(<StartScreen onEnter={() => {}} />);

  it("shows wordmark, tagline, disclaimer and attribution with the ODC-By link", () => {
    expect(html).toContain(t("brand.wordmark"));
    expect(html).toContain(t("brand.tagline"));
    expect(html).toContain(t("disclaimer.short"));
    expect(html).toContain(escape(t("attribution.prefix")));
    expect(html).toContain(`href="${t("attribution.licenseUrl")}"`);
    expect(html).toContain(t("attribution.licenseLink"));
  });

  it("has exactly one button, a native one labelled Enter the ward", () => {
    const buttons = html.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('type="button"');
    expect(buttons[0]).toContain(`>${t("start.enter")}<`);
    expect(buttons[0]).not.toContain("tabindex");
  });

  it("is no longer the landing screen: the guided story is (guided-experience Req 1.1)", () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).not.toContain(`>${t("start.enter")}<`);
    expect(html).toContain(t("guided.play"));
    expect(renderToStaticMarkup(<App initial={{ ...initialState, view: "start" }} />)).toContain(
      `>${t("start.enter")}<`,
    );
  });
});

describe("Enter the ward wiring (Req 1.2, 1.3)", () => {
  it("unlocks audio first, then switches to the Ward_View, then reports the status", async () => {
    const calls: string[] = [];
    const audio = {
      status: "locked" as AudioStatus,
      unlock() {
        calls.push("unlock");
        return Promise.resolve().then(() => {
          audio.status = "ready";
        });
      },
      setMuted: () => {},
      stopAll: () => {},
    };
    let state: AppState = { ...initialState, view: "start" };
    const done = enterWardWith(
      audio,
      (action) => {
        calls.push(action.type);
        state = appReducer(state, action);
      },
      (status) => calls.push(`status:${status}`),
    );
    expect(calls).toEqual(["unlock", "enterWard"]);
    expect(state.view).toBe("ward");
    await done;
    expect(calls).toEqual(["unlock", "enterWard", "status:ready"]);
  });

  it("reports unavailable audio without blocking entry", async () => {
    const statuses: string[] = [];
    let state: AppState = { ...initialState, view: "start" };
    const audio = new AudioEngine(() => null);
    await enterWardWith(audio, (a) => (state = appReducer(state, a)), (s) => statuses.push(s));
    expect(state.view).toBe("ward");
    expect(statuses).toEqual(["unavailable"]);
  });
});

describe("mute toggle (Req 10.5)", () => {
  it("toggleMute flips the flag", () => {
    const once = appReducer(initialState, { type: "toggleMute" });
    expect(once.muted).toBe(true);
    expect(appReducer(once, { type: "toggleMute" }).muted).toBe(false);
  });
});

describe("TopBar mute indicator (Req 10.5)", () => {
  it("maps status and mute flag to the indicator text", () => {
    expect(muteLabelKey("ready", false)).toBe("mute.on");
    expect(muteLabelKey("ready", true)).toBe("mute.muted");
    expect(muteLabelKey("pending", false)).toBe("mute.on");
    expect(muteLabelKey("pending", true)).toBe("mute.muted");
    expect(muteLabelKey("unavailable", false)).toBe("mute.unavailable");
    expect(muteLabelKey("locked", true)).toBe("mute.unavailable");
  });

  it("renders the indicator text in the TopBar", () => {
    const audio = { status: "ready" as const, unlock: async () => {}, setMuted: () => {}, stopAll: () => {} };
    const on = renderToStaticMarkup(<App initial={{ ...initialState, view: "ward" }} audio={audio} />);
    expect(on).toContain(t("mute.on"));
    const muted = renderToStaticMarkup(
      <App initial={{ ...initialState, view: "ward", muted: true }} audio={audio} />,
    );
    expect(muted).toContain(t("mute.muted"));
  });
});

describe("hotkeys (Req 10.5, 12.7)", () => {
  const body = { tagName: "BODY" };

  it("M and m toggle mute", () => {
    expect(hotkeyFor({ key: "m", target: body })).toBe("toggleMute");
    expect(hotkeyFor({ key: "M", target: body })).toBe("toggleMute");
    expect(hotkeyFor({ key: "x", target: body })).toBeNull();
  });

  it("ignores editable targets", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "input"]) {
      expect(isEditableTarget({ tagName })).toBe(true);
      expect(hotkeyFor({ key: "m", target: { tagName } })).toBeNull();
    }
    expect(hotkeyFor({ key: "m", target: { tagName: "DIV", isContentEditable: true } })).toBeNull();
    expect(
      hotkeyFor({ key: "m", target: { tagName: "SPAN", closest: () => ({}) } }),
    ).toBeNull();
    expect(isEditableTarget({ tagName: "BUTTON", closest: () => null })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("ignores modified and repeated keys", () => {
    expect(hotkeyFor({ key: "m", target: body, metaKey: true })).toBeNull();
    expect(hotkeyFor({ key: "m", target: body, ctrlKey: true })).toBeNull();
    expect(hotkeyFor({ key: "m", target: body, repeat: true })).toBeNull();
  });
});
