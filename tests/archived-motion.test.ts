import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArchivedSection, BriefRow } from "@/components/briefs";
import type { Brief } from "@/lib/briefs";
import { MOTION, ref } from "@/lib/motion";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("\n  }", at));
};

const brief = (file: string): Brief =>
  ({ machine: "buildbox", file, brief: file, subject: file, sent_at: null, read: true, archived: true }) as Brief;

describe("the Archived section opens as one change (collector#280)", () => {
  it("turns the chevron over 200ms on the page's strong ease-in-out", () => {
    expect(rule(".archived-toggle .arch-chev")).toContain(
      `transition: transform ${ref(MOTION.glide)} ${ref(MOTION.easeInOut)}`,
    );
  });

  it("brings the archived rows out from under the toggle together, over 200ms", () => {
    const fade = rule(".briefs tr.brief-archived");
    expect(fade).toContain("transform-origin: top center;");
    expect(fade).toContain(`opacity ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(fade).toContain(`transform ${ref(MOTION.glide)} ${ref(MOTION.easeOut)}`);
    expect(fade).toMatch(/@starting-style \{\s*opacity: 0;\s*transform: scale\(0\.97\);/);
    expect(fade).not.toMatch(/delay/);
  });

  it("drops the archived rows' scale for a reader who asked for less motion and keeps the fade", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.briefs tr\.brief-archived \{\s*@starting-style \{\s*transform: none;\s*\}\s*\}\s*\}/,
    );
  });

  it("marks only the archived rows for the fade", () => {
    const html = renderToStaticMarkup(
      createElement(ArchivedSection, { archived: [brief("c.md")], open: true, onToggle: () => {} }),
    );
    expect(html).toMatch(/<tr class="row read brief-archived">/);
    expect(
      renderToStaticMarkup(createElement("table", null, createElement("tbody", null, BriefRow({ b: brief("a.md") })))),
    ).not.toContain("brief-archived");
  });

  it("drops the chevron's turn for a reader who asked for less motion and keeps the fade", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.archived-toggle \.arch-chev \{\s*transition-duration: 0ms;\s*\}\s*\}/,
    );
  });
});
