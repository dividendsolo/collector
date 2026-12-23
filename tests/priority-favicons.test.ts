import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { type PrioritySourceRow, p0Rows, triageRow } from "@/lib/priority";
import { hasRealMark } from "@/lib/repo-icon";
import { warnings } from "@/lib/server/warnings";

const draw = (x: PrioritySourceRow | null) => renderToStaticMarkup(createElement(PriorityRowText, { x: x ?? {} }));
const noRepoWord = (html: string, repo: string, n: number) => {
  expect(html).toContain(`aria-label="${repo}#${n}"`);
  expect(html.replace(/aria-label="[^"]*"/g, "")).not.toContain(`${repo}#${n}`);
  expect(html).toContain(hasRealMark(repo) ? 'class="repo-mark"' : `<span class="repo-name">${repo}</span>`);
  expect(html).toContain(`>#${n}<`);
};

describe("every card in Priority tasks is its favicon and number, never the repo's name", () => {
  it("the triage row", () => {
    const row = triageRow([
      {
        lane: "needs-triage",
        repo: "beacon",
        number: 733,
        labels: ["crew-checked"],
        created: "2026-12-04T00:00:00Z",
      },
    ]);
    expect(row?.text).toBe("1 card needs triage");
    noRepoWord(draw(row), "beacon", 733);
  });

  it("a P0 row", () => {
    const [row] = p0Rows([
      { priority: "P0", lane: "ready-for-agent", repo: "northwind", number: 990, title: "Refunds" },
    ]);
    expect(row.text).toBe("P0: Refunds");
    noRepoWord(draw(row), "northwind", 990);
  });

  it("a review nobody took", () => {
    const now = Date.parse("2026-12-04T18:00:00Z");
    const w = warnings({
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
      now,
      machines: [{ name: "buildbox", stuck_reviews: [{ repo: "pointy", number: 70, released_at: now / 1000 - 7200 }] }],
    } as never);
    const row = w.filter((x) => x.cardRef)[0];
    expect(row).toBeDefined();
    noRepoWord(draw(row), "pointy", 70);
  });
});
