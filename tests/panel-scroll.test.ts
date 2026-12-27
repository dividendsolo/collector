import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const src = (f: string) => readFileSync(path.join(process.cwd(), "components", f), "utf8");

const rule = (selector: string) => {
  const whole = new RegExp(`(^|[}\\n])\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`);
  const found = whole.exec(css);
  const at = found ? found.index + found[0].length - selector.length - 2 : -1;
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("the long panels scroll inside themselves", () => {
  it("caps the table area's height and scrolls it", () => {
    const r = rule(".wrap.scroll");
    expect(r).toMatch(/max-height:\s*calc\(/);
    expect(r).toMatch(/overflow-y:\s*auto/);
  });

  it("keeps the column heads in view while the rows scroll", () => {
    const r = rule(".wrap.scroll thead th");
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/top:\s*0/);
  });

  it("uses the scrolling area in Current work and in Waiting on you", () => {
    expect(src("running.tsx")).toMatch(/id="current-work"[\s\S]*?<div className="wrap scroll">/);
    expect(src("waiting.tsx")).toMatch(
      /id="waiting-panel"[\s\S]*?<div className="wrap waiting-wrap scroll waiting-scroll">/,
    );
  });
});

describe("AI usage sets the height of its row, and Service health scrolls inside it", () => {
  it("puts the two panels in a row of their own", () => {
    expect(src("dashboard.tsx")).toMatch(/<div className="pair fit-first">\s*<AiUsage \/>\s*<ServiceHealth \/>/);
  });

  it("lets the second panel add no height to the row, so AI usage ends at its last provider", () => {
    const r = rule(".pair.fit-first > .dashboard-panel:last-child");
    expect(r).toMatch(/contain:\s*size/);
  });

  it("drops that on a phone, where the panels stack and the list shows in full", () => {
    expect(css).toMatch(/@media \(min-width: 900px\)[\s\S]*?\.pair\.fit-first > \.dashboard-panel:last-child \{/);
  });
});
