import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PriorityRow } from "@/lib/priority";
import { PAGE_CSS } from "./page-css";

const read = (...p: string[]) => readFileSync(path.join(process.cwd(), ...p), "utf8");
const priorityTasks = read("components", "priority-tasks.tsx");
const marquee = read("components", "marquee.tsx");
const globals = read("app", "globals.css");

describe("a Priority tasks row's copy column keeps its fixed width and marquees what does not fit", () => {
  it("caps the copy column of every row, chain and tip rows included, at 30ch", () => {
    const at = PAGE_CSS.indexOf("  #attention .alert > .row-tip,");
    expect(at).toBeGreaterThan(-1);
    const rule = PAGE_CSS.slice(at, PAGE_CSS.indexOf("}", at));
    expect(rule).toContain("#attention .alert > .chain");
    expect(rule).toContain("#attention .alert > .row-copy");
    expect(rule).toMatch(/flex: 0 1 30ch/);
    expect(rule).toMatch(/max-width: 30ch/);
  });

  it("draws every row's copy inside the marquee", () => {
    expect(priorityTasks).toContain(
      'x.tip ? "row-copy row-tip" : tipCard ? "row-copy card-tip priority-tasks-card-tip" : "row-copy"',
    );
    expect(priorityTasks).toContain("<Marquee label={rowLabel(x)} tip={!tipCard && !x.tip}>");
  });

  it("runs the marquee and offers the whole text as a tooltip only when it overflows", () => {
    expect(marquee).toContain('className={loop ? "marquee overflow" : "marquee"}');
    expect(marquee).toContain('"data-tip-title": label');
    expect(marquee).toContain("watch.observe(text)");
    expect(PAGE_CSS).toMatch(/\.marquee\.overflow \.marquee-track \{[^}]*animation: marquee-slide/);
    expect(globals).toMatch(/@keyframes marquee-slide \{/);
  });

  it("stops the marquee for reduced-motion users", () => {
    expect(PAGE_CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.marquee\.overflow \.marquee-track \{\s*animation: none;\s*\}\s*\}/,
    );
  });

  it("names only the last card of a blocking chain in the tooltip", async () => {
    const { rowLabel } = await import("@/components/priority-tasks");
    const row = (blockers: { repo: string; number: number; lane: string }[], chained?: boolean) =>
      rowLabel({
        view: "row",
        level: "warn",
        text: "agent-stack#1003 needs-triage, blocked by agent-stack#1003 → agent-stack#1460",
        card: { repo: "agent-stack", number: 1003 },
        lane: "blocked",
        blockers,
        chained,
      } as unknown as PriorityRow);
    expect(
      row(
        [
          { repo: "agent-stack", number: 1003, lane: "blocked" },
          { repo: "agent-stack", number: 1460, lane: "needs-info" },
        ],
        true,
      ),
    ).toBe("agent-stack#1460 needs-info");
    expect(row([{ repo: "agent-stack", number: 1460, lane: "needs-info" }])).toBe("agent-stack#1460 needs-info");
    expect(rowLabel({ view: "row", level: "warn", text: "Hermes gateway is down" } as unknown as PriorityRow)).toBe(
      "Hermes gateway is down",
    );
  });

  it("renders the row copy through the marquee", async () => {
    const { PriorityTasksPanel } = await import("@/components/priority-tasks");
    const rows: PriorityRow[] = [
      {
        view: "row-1",
        level: "error",
        text: "P0: Security: run deepsec on the paid apps with the Claude subscription (no API key)",
        cardRef: { repo: "agent-stack", number: 639, lane: "needs-info" },
      },
    ];
    const html = renderToStaticMarkup(createElement(PriorityTasksPanel, { rows, acknowledged: [], ready: true }));
    expect(html).toContain('class="row-copy"');
    expect(html).toContain('class="marquee"');
  });
});
