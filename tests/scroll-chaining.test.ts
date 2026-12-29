import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const rule = (selector: string) => {
  const at = css.indexOf(`${selector.replace(/\s*\{$/, "")} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

const sidewaysScrollers = (source: string) => {
  const found: { selector: string; body: string }[] = [];
  for (const [, prelude, body] of source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/overflow(-x)?:\s*(auto|scroll)/.test(body)) continue;
    found.push({ selector: prelude.trim().split("\n").pop()?.trim() ?? "", body });
  }
  return found;
};

describe("a panel that reaches its end hands the scroll to the page (collector#318)", () => {
  for (const selector of [".services-health.services-scroll", ".wrap.scroll"]) {
    it(`${selector} does not trap the wheel at its end`, () => {
      const r = rule(selector);
      expect(r).not.toBe("");
      expect(r).not.toMatch(/overscroll-behavior:\s*contain/);
    });
  }

  it("keeps the page itself from bouncing into the browser's pull-to-refresh", () => {
    expect(rule("html {")).toMatch(/overscroll-behavior/);
  });

  it("still contains the scroll inside a popup menu, where chaining would move the page under it", () => {
    expect(rule(".picks {")).toMatch(/overscroll-behavior:\s*contain/);
  });

  it("still contains a log block, which sits inside a page the reader is on (collector#175)", () => {
    expect(rule(".code {")).toMatch(/overscroll-behavior:\s*contain/);
  });

  it("keeps the flow strip from turning a sideways swipe into a browser back gesture", () => {
    expect(rule(".flow-scroll.narrow")).toMatch(/overscroll-behavior-x:\s*contain/);
  });

  for (const selector of [".wrap {", ".brief-body pre {"]) {
    it(`${selector} keeps a sideways swipe at its edge from reaching the page (collector#336)`, () => {
      expect(rule(selector)).toMatch(/overscroll-behavior-x:\s*contain/);
    });
  }
});

describe("every sideways scroller keeps its swipe at its edge (collector#286)", () => {
  it("names a sideways scroller that contains nothing", () => {
    const found = sidewaysScrollers(".wrap {\n  overflow-x: auto;\n}");
    expect(found).toHaveLength(1);
    expect(found[0].body).not.toMatch(/overscroll-behavior-x:\s*contain/);
  });

  it("holds for every sideways scroller on the page, so a new table cannot chain its swipe", () => {
    const found = sidewaysScrollers(css);
    expect(found.length).toBeGreaterThanOrEqual(3);
    for (const scroller of found) {
      expect(scroller.body, `${scroller.selector} passes its sideways scroll on to the page`).toMatch(
        /overscroll-behavior(-x)?:\s*contain/,
      );
    }
  });
});
