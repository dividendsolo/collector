import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PriorityRowText } from "@/components/dashboard";
import { cardRowId } from "@/lib/jump";
import { weekWaitRows } from "@/lib/priority";

const now = Date.parse("2026-12-04T17:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((now - d * 86_400) * 1000).toISOString();
const card = (number: number, lane: string, extra = {}) => ({
  repo: "dividend-solo",
  number,
  title: `card ${number}`,
  url: `https://github.com/example-org/dividend-solo/issues/${number}`,
  lane,
  created: daysAgo(36),
  since: daysAgo(2),
  ...extra,
});

describe("a long-waiting card's row in Priority tasks", () => {
  it("names the card that blocks it, short, with its days on the board", () => {
    const rows = weekWaitRows(
      [
        card(146, "blocked", {
          blockers: [
            { ref: "dividend-solo#144", url: "https://github.com/example-org/dividend-solo/issues/144", open: true },
          ],
        }),
        card(144, "needs-triage"),
      ],
      now,
    );
    const row = rows.find((r) => r.card.number === 146);
    expect(row?.text).toBe("dividend-solo#146 blocked by dividend-solo#144 (needs-triage), 36 days on the board");
  });

  it("names its status when it waits on the owner", () => {
    const [row] = weekWaitRows([card(317, "needs-info")], now);
    expect(row.text).toBe("dividend-solo#317 needs-info, 36 days on the board");
  });

  it("glides to the card's row and opens the blocker's card, and links to no issue", () => {
    const rows = weekWaitRows(
      [
        card(146, "blocked", {
          blockers: [
            { ref: "dividend-solo#144", url: "https://github.com/example-org/dividend-solo/issues/144", open: true },
          ],
        }),
        card(144, "needs-triage"),
      ],
      now,
    );
    const row = rows.filter((r) => r.card.number === 146)[0];
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: row }));
    expect(html).not.toContain("github.com");
    expect(html).toContain(`href="#/dashboard?to=${cardRowId("dividend-solo", 146)}"`);
    expect(html).toContain('href="#/card/dividend-solo/144"');
  });

  it("is one id per card, the same in Waiting on you and in Current work", () => {
    expect(cardRowId("dividend-solo", 144)).toBe("card-dividend-solo-144");
    const fs = require("node:fs") as typeof import("node:fs");
    expect(fs.readFileSync("components/running.tsx", "utf8")).toMatch(/id=\{.*cardRowId\(/);
    expect(fs.readFileSync("components/waiting.tsx", "utf8")).toMatch(/id=\{cardRowId\(/);
  });
});

describe("the blockers a Priority row names", () => {
  const blocks = (number: number, by: string) =>
    card(number, "blocked", {
      blockers: [{ ref: by, url: `https://github.com/example-org/${by.replace("#", "/issues/")}`, open: true }],
    });

  it("names every card in the chain, and the lane of the one that really holds it", () => {
    const cards = [
      blocks(144, "dividend-solo#146"),
      blocks(146, "northwind#959"),
      { ...card(959, "needs-info"), repo: "northwind" },
    ];
    const row = weekWaitRows(cards, now).filter((r) => r.card.number === 144)[0];
    expect(row?.blockers).toEqual([
      { repo: "dividend-solo", number: 146, lane: "blocked" },
      { repo: "northwind", number: 959, lane: "needs-info" },
    ]);
    expect(row?.text).toBe(
      "dividend-solo#144 blocked by dividend-solo#146 \u2192 northwind#959 (needs-info), 36 days on the board",
    );
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: row }));
    expect(html).toContain('href="#/card/dividend-solo/146"');
    expect(html).toContain('href="#/card/northwind/959"');
    expect(html).toContain("needs-info");
  });

  it("shows each card as its favicon and number, never the repo's name", () => {
    const [row] = weekWaitRows([card(317, "needs-info")], now);
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: row }));
    expect(html).toContain('class="repo-mark analytics-repo-mark card-tip-repo-mark running-repo-mark"');
    expect(html).toContain(">#317<");
    expect(html).toContain('aria-label="dividend-solo#317"');
    expect(html.replace(/aria-label="[^"]*"/g, "")).not.toContain("dividend-solo#317");
  });

  it("stops at a loop instead of going round it", () => {
    const row = weekWaitRows([blocks(1, "dividend-solo#2"), blocks(2, "dividend-solo#1")], now).find(
      (r) => r.card.number === 1,
    );
    expect(row?.blockers.map((c) => c.number)).toEqual([2]);
  });
});
