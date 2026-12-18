import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const block = (selector: string, from = 0) => {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return css.slice(at);
};

describe("the provider removal confirmation's entrance (collector#278)", () => {
  it("grows out of the X at its top-right corner over 200ms on the page's strong ease-out", () => {
    const rule = block("  .provider-confirm");
    expect(rule).toMatch(/transform-origin:\s*top right/);
    expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toMatch(/@starting-style \{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
  });

  it("only fades for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.provider-confirm \{\s*@starting-style \{\s*transform:\s*none;\s*\}\s*\}\s*\}/,
    );
  });
});
