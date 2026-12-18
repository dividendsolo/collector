import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const rule = (selector: string) => {
  const at = css.indexOf(`  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
};

describe("a repo with no favicon file", () => {
  it("draws its letter badge on the same line as a favicon image, not on its own text baseline", () => {
    const r = rule(".repo-mark.initial");
    expect(r).toMatch(/display:\s*inline-block/);
    expect(r).toMatch(/overflow:\s*hidden/);
    expect(r).toMatch(/text-align:\s*center/);
    expect(r).toMatch(/font:\s*600 9px \/ 14px var\(--sans\)/);
  });
});
