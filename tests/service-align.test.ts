import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const rule = (selector: string) => {
  const at = css.indexOf(selector);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("Service health columns line up down the list (collector#316, #320)", () => {
  it("gives every row the same fixed column widths, so no row sizes its own", () => {
    const row = rule(".health.cols li {");
    expect(row).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)(\s+\d+px){4}/);
  });

  it("does not use subgrid, which needs a grid parent the scroll container cannot be", () => {
    expect(css).not.toContain("grid-template-columns: subgrid");
  });

  it("leaves the list itself a plain block, so the scroll container is not the grid", () => {
    const list = rule(".health.cols {");
    expect(list).not.toMatch(/display:\s*grid/);
  });

  it("keeps the heading row sticky above the scrolling list", () => {
    const head = rule(".health.cols li.head {");
    expect(head).toMatch(/position:\s*sticky/);
    expect(head).toMatch(/top:\s*0/);
  });

  it("lets the empty state and the skeleton span the row instead of collapsing", () => {
    const r = rule(".health.cols li.services-plain");
    expect(r).toMatch(/display:\s*block/);
    expect(r).toContain("skel-row");
  });
});

describe("the Service health list can scroll", () => {
  it("does not carry Tailwind's table class, which makes it display: table, and a table never scrolls", () => {
    const services = readFileSync(path.join(process.cwd(), "components", "services.tsx"), "utf8");
    const lists = [...services.matchAll(/<ul className="health([^"]*)"/g)].map((m) => m[1].trim().split(/\s+/));
    expect(lists.length).toBeGreaterThan(0);
    for (const classes of lists) expect(classes).not.toContain("table");
  });
});
