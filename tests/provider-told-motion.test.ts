import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const ai = readFileSync(path.join(process.cwd(), "components", "ai.tsx"), "utf8");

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

describe("the provider add and remove result line's entrance (collector#332)", () => {
  it("marks both result lines as told", () => {
    expect(ai).toContain('<p className="sub told">{told}</p>');
    expect(ai).toContain('<p className="sub wide told">{told}</p>');
  });

  it("fades and grows in over 200ms on the page's strong ease-out", () => {
    const rule = block("  .told");
    expect(rule).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(rule).toMatch(/@starting-style \{\s*opacity:\s*0;\s*transform:\s*scale\(0\.97\);\s*\}/);
  });

  it("only fades for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.told \{\s*@starting-style \{\s*transform:\s*none;\s*\}\s*\}\s*\}/,
    );
  });
});
