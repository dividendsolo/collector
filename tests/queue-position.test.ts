import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { tipFresh } from "@/components/card-tip";
import { PriorityRowText } from "@/components/dashboard";
import { weekWaitRows } from "@/lib/priority";
import { queueFacts } from "@/lib/queue";

const now = Date.parse("2026-12-07T18:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((now - d * 86_400) * 1000).toISOString();

const card = (
  repo: string,
  number: number,
  lane: string,
  priority: string | null,
  days: number,
  run?: { at: number; role: string; failed: boolean } | null,
) => ({
  repo,
  number,
  title: `card ${repo}#${number}`,
  url: `https://github.com/example-org/${repo}/issues/${number}`,
  lane,
  priority,
  created: daysAgo(days),
  since: daysAgo(days),
  ...(run === undefined ? {} : { run }),
});

const board = [
  card("situation", 5, "code-review", "P1", 8, null),
  card("situation", 6, "changes-requested", "P1", 1),
  card("dividend-solo", 9, "ready-for-agent", "P0", 1),
  card("collector", 553, "ready-for-agent", "P2", 8),
  card("studio", 4, "blocked", "P2", 9),
];

const rowFor = (number: number) => weekWaitRows(board, now).filter((r) => r.card.number === number)[0];

describe("a stuck review card in Priority tasks", () => {
  it("carries its place in the foreman queue", () => {
    expect(rowFor(5)).toMatchObject({ lane: "code-review", queue: 1 });
  });

  it("shows the position beside its status", () => {
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: rowFor(5) }));
    expect(html).toContain("code-review");
    expect(html).toContain("#1 in the queue");
  });

  it("has no row for a card waiting its turn in the queue", () => {
    expect(rowFor(553)).toBeUndefined();
  });

  it("leaves a card the foreman does not pick up without a position", () => {
    expect(rowFor(4)).toMatchObject({ lane: "blocked" });
    expect(rowFor(4)?.queue).toBeUndefined();
    const html = renderToStaticMarkup(createElement(PriorityRowText, { x: rowFor(4) }));
    expect(html).not.toContain("in the queue");
  });
});

describe("the card hover", () => {
  it("shows a queued card's position", () => {
    expect(queueFacts(board, { repo: "collector", number: 553 })).toEqual([["Queue", "#4 in the queue"]]);
  });

  it("shows nothing for a card outside the queue", () => {
    expect(queueFacts(board, { repo: "studio", number: 4 })).toEqual([]);
  });
});

describe("the card hover keeps its queue position current", () => {
  it("asks for the card again after a minute, so a moved queue shows a new place", () => {
    const now = 1_000_000;
    expect(tipFresh(now, now + 59_999)).toBe(true);
    expect(tipFresh(now, now + 60_000)).toBe(false);
  });
});
