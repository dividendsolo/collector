import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const tsx = readFileSync(path.join(process.cwd(), "components", "roast.tsx"), "utf8");

const narrowBlocks = () =>
  [...css.matchAll(/@media \(max-width: (\d+)px\) \{([\s\S]*?)\n {2}\}/g)]
    .filter((m) => Number(m[1]) >= 425)
    .map((m) => m[2]);

describe("the teardown page header on a phone (425 wide)", () => {
  const block = narrowBlocks().find((b) => b.includes(".roast-panel")) ?? "";

  it("is a roast panel", () => {
    expect(tsx).toMatch(/className="panel briefs-panel brief-panel roast-panel"/);
  });

  it("wraps the header instead of pushing the Services button past the card", () => {
    expect(block).toMatch(/\.roast-panel > \.roast-panel-head \{[^}]*flex-wrap: wrap;/);
  });

  it("puts the address and the date on their own line under the name", () => {
    expect(block).toMatch(/\.roast-panel > \.roast-panel-head \.roast-sub \{[^}]*order: 1;[^}]*flex-basis: 100%;/);
    expect(block).toMatch(/\.roast-panel > \.roast-panel-head \.roast-sub \{[^}]*overflow-wrap: anywhere;/);
  });

  it("keeps the date in one piece when the line wraps", () => {
    expect(tsx).toMatch(/<span className="when">/);
    expect(css).toMatch(/\.roast-panel \.sub \.roast-when \{\s*white-space: nowrap;/);
  });
});
