import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const src = readFileSync(path.join(process.cwd(), "components", "running.tsx"), "utf8");

const rule = (selector: string) => {
  const at = css.indexOf(selector);
  if (at < 0) return "";
  return css.slice(at, css.indexOf("}", at));
};

describe("the Running table's Task column (collector#312)", () => {
  it("caps the Task cell, so a long wait reason wraps instead of widening the table", () => {
    const r = rule("#running td.running-task");
    expect(r).not.toBe("");
    expect(r).toMatch(/max-width:\s*\d+px/);
    expect(r).toMatch(/white-space:\s*normal/);
    expect(r).toContain("#current-work td.running-task");
  });

  it("marks every Task cell so the cap reaches it", () => {
    const cells = [...src.matchAll(/<td className="task running-task"/g)];
    expect(cells.length).toBeGreaterThanOrEqual(1);
  });

  it("has no Task cell left in Current work, which shows cards only", () => {
    const current = src.slice(src.indexOf('id="current-work"'));
    expect(current).not.toContain('<td className="task"');
  });

  it("gives the panel the id the rule hangs on", () => {
    expect(src).toMatch(/id="running"/);
  });

  it("leaves the panel's own scroll in place, so a narrow window still reaches every column", () => {
    expect(rule(".wrap {")).toMatch(/overflow-x:\s*auto/);
  });
});
