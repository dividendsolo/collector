import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityPill } from "@/components/ui";

const src = (f: string) => readFileSync(path.join(process.cwd(), "components", f), "utf8");
const html = (priority?: string) => renderToStaticMarkup(createElement(PriorityPill, { priority }));

describe("every priority sits in the same pill, so P0, P1 and P2 line up", () => {
  it("draws P0 red and P1 and P2 in the plain pill of the same shape", () => {
    expect(html("P0")).toBe(
      '<span class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill failed">P0</span>',
    );
    expect(html("P1")).toBe(
      '<span class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill">P1</span>',
    );
    expect(html("P2")).toBe(
      '<span class="pill card-tip-pill cron-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill">P2</span>',
    );
  });

  it("shows a dash, with no pill, for a card with no priority", () => {
    expect(html(undefined)).toBe('<span class="faint">—</span>');
  });

  it("is the one way the dashboard and the tickets page draw a priority", () => {
    for (const f of ["waiting.tsx", "pages.tsx"]) {
      expect(src(f)).toContain("<PriorityPill priority={t.priority} />");
      expect(src(f)).not.toMatch(/<span className="mono">\{t\.priority/);
    }
  });
});
