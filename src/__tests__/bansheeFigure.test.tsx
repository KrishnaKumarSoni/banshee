// @vitest-environment jsdom
// BansheeFigure render test (Req 4.5, 4.6, 13.5). jsdom + react-dom/client + act.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BansheeFigure, type BansheePose } from "../components/BansheeFigure";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (pose: BansheePose, reducedMotion = false, extra: { className?: string; size?: number } = {}) => {
  act(() => root.render(<BansheeFigure pose={pose} reducedMotion={reducedMotion} {...extra} />));
  return host.querySelector<HTMLElement>(".banshee");
};

describe("BansheeFigure", () => {
  it.each(["rise", "sink"] as const)("renders the %s pose as a decorative SVG figure", (pose) => {
    const fig = render(pose);
    expect(fig).not.toBeNull();
    expect(fig!.dataset.pose).toBe(pose);
    expect(fig!.getAttribute("aria-hidden")).toBe("true");
    expect(fig!.querySelector("svg")).not.toBeNull();
    expect(fig!.querySelector(".banshee-hem")).not.toBeNull();
    expect(fig!.querySelectorAll(".banshee-eye")).toHaveLength(2);
    expect(fig!.classList.contains("banshee--animated")).toBe(true);
  });

  it("renders nothing for the hidden pose", () => {
    expect(render("hidden")).toBeNull();
    expect(host.childNodes).toHaveLength(0);
  });

  it("applies no animation class under reduced motion", () => {
    for (const pose of ["rise", "sink"] as const) {
      const fig = render(pose, true)!;
      expect(fig.classList.contains("banshee--animated")).toBe(false);
      expect(fig.classList.contains("banshee--static")).toBe(true);
      expect(fig.dataset.pose).toBe(pose);
    }
  });

  it("goes from risen straight back to hidden (new record or restart)", () => {
    expect(render("rise")).not.toBeNull();
    expect(render("hidden")).toBeNull();
  });

  it("accepts a className and size and keeps SVG ids unique per instance", () => {
    act(() =>
      root.render(
        <>
          <BansheeFigure pose="rise" reducedMotion={false} className="extra" size={300} />
          <BansheeFigure pose="sink" reducedMotion={false} size="10rem" />
        </>,
      ),
    );
    const figs = host.querySelectorAll<HTMLElement>(".banshee");
    expect(figs).toHaveLength(2);
    expect(figs[0]!.classList.contains("extra")).toBe(true);
    expect(figs[0]!.style.getPropertyValue("--banshee-h")).toBe("300px");
    expect(figs[1]!.style.getPropertyValue("--banshee-h")).toBe("10rem");
    const ids = [...host.querySelectorAll("[id]")].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
