import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const projects = readFileSync(path.join(process.cwd(), "components", "projects.tsx"), "utf8");

const block = (at: number) => {
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error(`block at ${at} is not closed`);
};

const rules = (pattern: RegExp) => [...css.matchAll(pattern)].map((m) => block(m.index));

describe("the Copy path button's Copied label", () => {
  it("wraps only the Copied state in .swap, so the label does not animate on page load", () => {
    expect(projects).toMatch(/\{copied \? <span className="swap">Copied<\/span> : "Copy path"\}/);
  });

  it("fades and scales in from 0.97 over 150ms on the strong ease-out", () => {
    const rule = rules(/^\s*\.btn \.swap\s*\{/gm).find((b) => b.includes("@starting-style"));
    expect(rule, "a .btn .swap rule gives the label an entrance").toBeDefined();
    expect(rule).toMatch(/display:\s*inline-block;/);
    expect(rule).toContain(`opacity ${ref(MOTION.fade)} ${ref(MOTION.easeOut)},`);
    expect(rule).toContain(`transform ${ref(MOTION.fade)} ${ref(MOTION.easeOut)};`);
    expect(rule).toMatch(/@starting-style\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
  });

  it("only fades under reduced motion", () => {
    const reduced = rules(/@media \(prefers-reduced-motion: reduce\)/g).find((b) => /\.btn \.swap/.test(b));
    expect(reduced, "a reduced-motion block styles .btn .swap").toBeDefined();
    expect(reduced).toMatch(/@starting-style\s*\{\s*transform:\s*none;\s*\}/);
    expect(reduced).not.toMatch(/opacity/);
  });
});
