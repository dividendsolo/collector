import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const block = (at: number) => {
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error(`block at ${at} is not closed`);
};

const pickerRules = (source: string) => [...source.matchAll(/^\s*#picker\s*[,{]/gm)].map((m) => m.index);

describe("the Choose repos picker panel", () => {
  it("fades and scales in from 0.97 over 200ms on the strong ease-out, from the top centre", () => {
    const rule = pickerRules(css)
      .map(block)
      .find((b) => b.includes("@starting-style"));
    expect(rule, "a #picker rule gives the panel an entrance").toBeDefined();
    expect(rule).toMatch(/transform-origin:\s*top center;/);
    expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)},`);
    expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)};`);
    expect(rule).toMatch(/@starting-style\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
    expect(rule).not.toMatch(/scale\(0\)/);
  });

  it("only fades under reduced motion", () => {
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)]
      .map((m) => block(m.index))
      .find((b) => /#picker\s*[,{]/.test(b));
    expect(reduced, "a reduced-motion block styles the picker").toBeDefined();
    expect(reduced).toMatch(/@starting-style\s*\{\s*transform:\s*none;\s*\}/);
    expect(reduced).not.toMatch(/opacity/);
  });
});
