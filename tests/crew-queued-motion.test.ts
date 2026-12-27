import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

describe("the queued-runs list glides open (collector#152)", () => {
  it("grows in height and fades in over the glide token from zero", () => {
    const list = rule(".crew-queued-list");
    expect(list).toContain("interpolate-size: allow-keywords");
    expect(list).toContain("overflow: clip");
    expect(list).toMatch(/transition:[^;]*height var\(--duration-glide\) var\(--ease-out\)/);
    expect(list).toMatch(/transition:[^;]*opacity var\(--duration-glide\) var\(--ease-out\)/);
    expect(list).toMatch(/@starting-style \{\s*height: 0;\s*opacity: 0;\s*\}/);
  });

  it("keeps the fade and drops the height growth for reduced motion", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{(?:[^@]|@(?!media))*?\.crew-queued-list \{\s*transition: opacity var\(--duration-glide\) var\(--ease-out\);\s*\}\s*\}/,
    );
    const media = css.slice(css.indexOf(".crew-gate .crew-step {\n      animation: none;"));
    expect(media).not.toMatch(/^[\s\S]*?\.crew-queued-list \{[^}]*height/);
  });
});
