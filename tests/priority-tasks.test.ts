import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "./page-css";

const source = readFileSync(path.join(__dirname, "..", "components", "priority-tasks.tsx"), "utf8");
const dashboardSource = readFileSync(path.join(__dirname, "..", "components", "dashboard.tsx"), "utf8");
const dashboard = dashboardSource.slice(dashboardSource.indexOf("export function Dashboard()"));

describe("Priority tasks on the Dashboard", () => {
  it("is the panel's title, and Needs attention is gone", () => {
    expect(source).toContain('title="Priority tasks"');
    expect(source).not.toContain('title="Needs attention"');
    expect(source).toContain("Nothing in priority tasks.");
  });

  it("is the first panel on the Dashboard, above Current work", () => {
    const panels = [...dashboard.matchAll(/<([A-Z][A-Za-z]+) \/>/g)].map((m) => m[1]);
    expect(panels[0]).toBe("PriorityTasks");
    expect(panels.indexOf("PriorityTasks")).toBeLessThan(panels.indexOf("CurrentWork"));
  });
});

describe("Priority tasks when it is done", () => {
  const css = PAGE_CSS;
  it("links to Waiting on you, through the glide every jump link uses", () => {
    const panel = source.slice(source.indexOf("function PriorityTasksPanel"));
    const start = panel.indexOf('<div className="empty"');
    const empty = panel.slice(start, panel.indexOf("</div>", start));
    expect(empty).toContain("Nothing in priority tasks.");
    expect(empty).toContain('href={jumpHref("dashboard", "waiting-panel")}');
    expect(empty).toContain("Waiting on you");
  });

  it("draws a line above the acknowledged rows", () => {
    expect(source).toContain('<hr className="acked-rule" />');
    expect(css).toMatch(/\.acked-rule \{[^}]*border-top: 1px solid var\(--line\)/);
    expect(css).toMatch(/\.priority-tasks-alert:has\(\+ \.acked-rule\) \{\s*border-bottom: 0;/);
  });
});
