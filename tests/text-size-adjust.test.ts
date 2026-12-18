import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");

describe("iOS Safari must not inflate text in landscape", () => {
  const body = css.match(/(^|[}\s])html\s*\{([^}]*)\}/);

  it("pins -webkit-text-size-adjust on the html rule", () => {
    expect(body, "an html { ... } rule must exist").not.toBeNull();
    expect(body?.[2]).toMatch(/-webkit-text-size-adjust:\s*100%/);
  });

  it("pins the unprefixed text-size-adjust too", () => {
    expect(body?.[2]).toMatch(/(?<!-webkit-)text-size-adjust:\s*100%/);
  });
});
