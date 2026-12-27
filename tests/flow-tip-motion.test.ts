import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const flow = readFileSync(path.join(process.cwd(), "components", "flow.tsx"), "utf8");

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("a status tooltip's entrance (collector#112)", () => {
  it("grows out of its status box with an interruptible transition from scale 0.97 and no opacity", () => {
    const tip = rule(".flow-tip");
    expect(tip).toMatch(
      /transition:\s*opacity var\(--duration-tip\) var\(--ease-out\),\s*transform var\(--duration-tip\) var\(--ease-out\)/,
    );
    expect(tip).toMatch(/@starting-style \{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);/);
    expect(css).not.toMatch(/@keyframes flow-tip-in/);
    expect(css).not.toMatch(/@keyframes flow-tip-fade/);
  });

  it("scales from the box it opens from, not from its own middle", () => {
    expect(rule('.flow-tip[data-side="top"]')).toMatch(/transform-origin:\s*bottom center/);
    expect(rule('.flow-tip[data-side="bottom"]')).toMatch(/transform-origin:\s*top center/);
    expect(flow).toMatch(/data-side=\{above \? "top" : "bottom"\}/);
  });

  it("keeps only the fade for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.flow-tip \{\s*@starting-style \{\s*transform:\s*none;/,
    );
  });
});

describe("a sweep across the statuses (collector#153)", () => {
  it("calls a tip entered right after another left warm, and one entered a moment later not", async () => {
    const { FLOW_TIP_WARM_MS, tipWarm } = await import("@/lib/flow");
    expect(FLOW_TIP_WARM_MS).toBe(300);
    expect(tipWarm(1000, 800)).toBe(true);
    expect(tipWarm(1299, 1000)).toBe(true);
    expect(tipWarm(1300, 1000)).toBe(false);
    expect(tipWarm(5000, 0)).toBe(false);
  });

  it("shows the next tooltip at once: no entrance on a warm canvas", () => {
    expect(rule(".flow-canvas[data-warm] .flow-tip")).toMatch(/transition:\s*none/);
    expect(flow).toMatch(/data-warm=\{warm \|\| undefined\}/);
  });

  it("reads the clock when the pointer enters and when it leaves", () => {
    expect(flow).toMatch(/left\.current = performance\.now\(\)/);
    expect(flow).toMatch(/tipWarm\(performance\.now\(\), left\.current\)/);
  });
});
