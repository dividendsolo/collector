import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const rule = (selector: string) => {
  const at = css.indexOf(`  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("The owner, 2026-12-09: every Doing now row starts at the same left edge", () => {
  it("reserves no space for a dot that is not drawn, so the column starts at one left edge", () => {
    expect(rule(".crew-doing .crew-lead")).toContain("display: flex");
    expect(rule(".crew-doing .crew-lead")).not.toContain("6px");
    expect(css).not.toContain(".crew-live-slot");
  });

  it("keeps the dot on the first line of a two-line gate row, not centred against both", () => {
    expect(rule(".crew-live")).toContain("margin-top: 6px");
    expect(rule(".crew-live")).toContain("display: block");
  });

  it("gives the step one track width, so the card column starts at the same x on every row", () => {
    expect(rule(".crew-doing")).toContain("grid-template-columns: 14ch auto auto");
  });
});
