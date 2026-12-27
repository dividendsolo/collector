import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SearchResults } from "@/components/card-search";
import { type StoreCard, searchRows } from "@/lib/card-store";
import { PAGE_CSS } from "./page-css";

const card = (over: Partial<StoreCard> = {}): StoreCard => ({
  repo: "example-org/collector",
  number: 424,
  title: "Card store: create a card with the next number, and search cards",
  body: "",
  status: "ready-for-agent",
  priority: "P1",
  type: "feature",
  area: "agents",
  labels: [],
  blockedBy: [],
  notBefore: null,
  attachments: [],
  createdAt: "2026-12-02T20:30:00.000Z",
  updatedAt: "2026-12-02T21:10:00.000Z",
  ...over,
});

const render = (cards: StoreCard[], error: Error | null = null) =>
  renderToStaticMarkup(createElement(SearchResults, { word: "wristband", cards, error }));

describe("a store card read as the board's own row (collector#424)", () => {
  it("names the repo short, and keeps the card's whole name for the link", () => {
    const [row] = searchRows([card()]);
    expect(row.repo).toBe("collector");
    expect(row.full).toBe("example-org/collector");
    expect(row.number).toBe(424);
    expect(row).toMatchObject({ status: "ready-for-agent", priority: "P1", title: card().title });
  });

  it("keeps the order the store answered, and reads no repo twice", () => {
    const rows = searchRows([
      card({ number: 9, repo: "scratch/other" }),
      card({ number: 1, repo: "example-org/collector" }),
    ]);
    expect(rows.map((row) => `${row.repo}#${row.number}`)).toEqual(["other#9", "collector#1"]);
  });
});

describe("the results the search box draws (collector#424)", () => {
  it("draws one row per card: the mark, the number, the title, the status and the priority", () => {
    const html = render([card()]);
    expect(html).toContain('class="repo-card running-repo-card"');
    expect(html).toContain('data-tip-title="collector"');
    expect(html).not.toContain("repo-name");
    expect(html.replace(/<[^>]+>/g, "")).not.toContain("collector");
    expect(html).toContain('href="#/card/collector/424"');
    expect(html).toContain('aria-label="example-org/collector#424"');
    expect(html).toContain("#424");
    expect(html).not.toContain("<td>collector</td>");
    expect(html).toContain(card().title);
    expect(html).toContain(">ready-for-agent<");
    expect(html).toContain(">P1<");
  });

  it("says so when no card matches the word", () => {
    const html = render([]);
    expect(html).toContain("No card matches");
    expect(html).toContain("wristband");
  });

  it("says why when the store could not be read", () => {
    const html = render([], new Error("the card store did not answer: timed out"));
    expect(html).toContain('role="alert"');
    expect(html).toContain("timed out");
  });
});

describe("the search box fits a phone-width panel (collector#424 kickback)", () => {
  const css = PAGE_CSS;
  const narrow = [...css.matchAll(/@media \(max-width: (\d+)px\) \{([\s\S]*?)\n {2}\}/g)]
    .filter((m) => Number(m[1]) >= 425 && m[2].includes(".panel-head:has(.search)"))
    .map((m) => m[2])
    .join("\n");

  it("wraps a head that holds a search box, and gives its tools the whole row", () => {
    expect(narrow).toMatch(/\.panel-head:has\(\.search\) \{[^}]*flex-wrap: wrap/);
    expect(narrow).toMatch(/\.panel-head:has\(\.search\) \.tools \{[^}]*flex-basis: 100%/);
  });

  it("lets the box itself shrink to that row instead of holding 200px", () => {
    expect(narrow).toMatch(/\.panel-head \.tools \.search \{[^}]*flex: 1[^}]*min-width: 0/);
  });
});
