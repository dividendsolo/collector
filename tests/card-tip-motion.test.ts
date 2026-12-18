import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const tip = readFileSync(path.join(process.cwd(), "components", "card-tip.tsx"), "utf8");

const rule = (selector: string) => {
  const at = css.indexOf(`\n  ${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

describe("the card and fact tooltip's entrance (collector#277)", () => {
  it("fades and grows in over 125ms on the page's ease-out, from scale 0.97 and no opacity", () => {
    const own = rule("#card-tip");
    expect(own).toContain(`opacity ${ref(MOTION.tip)} ${ref(MOTION.easeOut)},`);
    expect(own).toContain(`transform ${ref(MOTION.tip)} ${ref(MOTION.easeOut)};`);
    expect(own).toMatch(/@starting-style \{\s*opacity: 0;\s*transform: scale\(0\.97\);/);
  });

  it("leaves at once: a hidden tip is not drawn", () => {
    expect(rule("#card-tip[hidden]")).toMatch(/display: none;/);
  });

  it("grows out of the thing it explains, from whichever side it opens on", () => {
    expect(rule('#card-tip[data-side="top"]')).toMatch(/transform-origin: bottom left;/);
    expect(rule('#card-tip[data-side="bottom"]')).toMatch(/transform-origin: top left;/);
    expect(tip).toMatch(/t\.dataset\.side = above \? "top" : "bottom";/);
    expect(tip).toMatch(/t\.style\.top = `\$\{above \? r\.top - h - 6 : r\.bottom \+ 6\}px`;/);
  });

  it("shows the next tip of a sweep at once, even across a gap, within the flow's warm window (collector#326)", () => {
    expect(tip).toMatch(/import \{ tipWarm \} from "@\/lib\/flow";/);
    expect(tip).toMatch(/left\.current = performance\.now\(\);\s*setBody\(null\);/);
    expect(tip).toMatch(/const instant = keyed \|\| tipWarm\(performance\.now\(\), left\.current\);/);
    expect(tip.match(/setBody\(\{[^}]*?instant[,\s}]/gs)?.length ?? 0).toBe(3);
    expect(tip).toMatch(/data-instant=\{body\?\.instant \|\| undefined\}/);
    expect(rule("#card-tip[data-instant]")).toMatch(/transition: none;/);
  });

  it("shows a tip opened by keyboard focus at once, while a pointer open still grows in (collector#325)", () => {
    expect(tip).toMatch(/const show = async \(el: HTMLElement, keyed = false\) => \{/);
    expect(tip).toMatch(/if \(el\) show\(el, e\.type === "focusin"\);/);
    expect(tip).toMatch(/document\.addEventListener\("focusin", over\);/);
    expect(tip).toMatch(/document\.addEventListener\("mouseover", over\);/);
  });

  it("keeps only the fade for a reader who asked for less motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*#card-tip \{\s*@starting-style \{\s*transform: none;\s*\}\s*\}\s*\}/,
    );
  });
});
