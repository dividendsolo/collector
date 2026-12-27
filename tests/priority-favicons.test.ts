import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { type PrioritySourceRow, p0Rows, triageRow } from "@/lib/priority";
import { warnings } from "@/lib/server/warnings";

const hooks = vi.hoisted(() => ({ missing: false }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const realState = actual.useState;
  return {
    ...actual,
    useState: (initial: unknown) => (hooks.missing ? [true, () => {}] : realState(initial)),
  };
});

const draw = (x: PrioritySourceRow | null, missing = false) => {
  hooks.missing = missing;
  return renderToStaticMarkup(createElement(PriorityRowText, { x: x ?? {} }));
};
const visible = (html: string) => html.replace(/<[^>]+>/g, "");
const noRepoWord = (html: string, repo: string, n: number) => {
  expect(html).toContain(`aria-label="${repo}#${n}"`);
  expect(html.replace(/aria-label="[^"]*"/g, "")).not.toContain(`${repo}#${n}`);
  expect(visible(html)).not.toContain(repo);
  expect(html).toContain('class="repo-mark');
  expect(html).not.toContain("repo-name");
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

  it("a row whose icon failed to load", () => {
    const [row] = p0Rows([
      { priority: "P0", lane: "ready-for-agent", repo: "agent-stack", number: 980, title: "Refunds" },
    ]);
    const html = draw(row, true);
    expect(html).toContain('class="repo-mark initial analytics-repo-mark card-tip-repo-mark running-repo-mark"');
    expect(html).toContain('data-tip-title="agent-stack"');
    noRepoWord(html, "agent-stack", 980);
  });
});
