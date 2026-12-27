import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const src = readFileSync(path.join(process.cwd(), "components", "priority-tasks.tsx"), "utf8");
const panel = src.slice(src.indexOf("function PriorityTasksPanel"));

describe("Priority tasks and Crew are the same fixed height of ten rows (the owner, 2026-12-09)", () => {
  it("gives both panels one fixed height of ten rows and scrolls the rest inside", () => {
    for (const selector of ["#attention .priority-tasks-alerts", "#crew .crew-rows"]) {
      const at = css.indexOf(`  ${selector} {`);
      expect(at, `${selector} has a rule`).toBeGreaterThan(-1);
      const rule = css.slice(at, css.indexOf("}", at));
      expect(rule).toMatch(/height:\s*calc\(var\(--top-head\) \+ var\(--top-row\) \* 10\)/);
      expect(rule).not.toMatch(/max-height/);
      expect(rule).toMatch(/overflow-y:\s*auto/);
    }
  });

  it("keeps the Crew column heads in view while its rows scroll", () => {
    const at = css.indexOf("  #crew thead th {");
    expect(css.slice(at, css.indexOf("}", at))).toMatch(/position:\s*sticky/);
  });

  it("draws every row, with no Show all button", () => {
    expect(panel).not.toMatch(/Show all/);
    expect(panel).toMatch(/rows\.map\(\(x, i\) =>/);
  });
});
