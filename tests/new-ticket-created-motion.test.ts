import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const waiting = readFileSync(path.join(process.cwd(), "components", "waiting.tsx"), "utf8");

const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return css.slice(at);
};

describe("the Created #N link's entrance (collector#331)", () => {
  it("draws the link only once a card was made, so no entrance runs with the page", () => {
    expect(waiting).toMatch(/\{made \? \(\s*<a className="plain sub waiting-sub" href=\{made\.url\}/);
    expect(waiting).toMatch(/Created #\{made\.number\}/);
  });

  it("fades and grows in over 200ms on the page's strong ease-out, from the right", () => {
    const rule = block(".new-ticket > a");
    expect(rule).toMatch(/transform-origin:\s*right center;/);
    expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)},`);
    expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)};`);
    expect(rule).toMatch(/@starting-style\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
    expect(rule).not.toMatch(/scale\(0\)/);
  });

  it("keeps only the fade for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.new-ticket > a \{\s*@starting-style \{\s*transform:\s*none;\s*\}\s*\}\s*\}/,
    );
  });

  it("leaves the row itself and its button without an entrance", () => {
    const row = block(".new-ticket");
    expect(row).not.toMatch(/@starting-style|transition/);
  });
});
