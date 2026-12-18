import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  bucketLabel,
  bucketOf,
  changeText,
  PERIOD_SPAN,
  PERIOD_TITLE,
  PERIOD_WINDOW,
  PERIODS,
  type Period,
  periodBuckets,
} from "@/lib/history";
import { bucketQuery, historyQuery, isHistoryKind, KINDS } from "@/lib/server/history";
import { PAGE_CSS } from "./page-css";

const api = vi.hoisted(() => ({ data: {} as Record<string, any> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return { ...actual, useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }) };
});

const NOW = new Date(2026, 10, 30, 14, 30);
const DATES = [
  "2026-11-30T09:00:00",
  "2026-11-30T18:00:00",
  "2026-11-29T23:59:00",
  "2026-11-24T00:00:00",
  "2026-10-31T12:00:00",
  "2025-12-05T12:00:00",
  "2025-12-01T00:00:00",
];

const MERGED = [
  "2026-11-30T09:12:00",
  "2026-11-30T23:59:59",
  "2026-11-29T00:00:00",
  "2026-11-25T12:00:00",
  "2026-11-23T00:00:00",
  "2026-10-26T08:00:00",
  "2025-11-30T12:00:00",
];

function counted(period: Period, dates: string[] = DATES): [string, number][] {
  const buckets = periodBuckets(period, NOW);
  const counts = new Map(buckets.map((b) => [b.key, 0]));
  for (const at of dates) {
    const key = bucketOf(period, new Date(at));
    if (counts.has(key)) counts.set(key, (counts.get(key) as number) + 1);
  }
  return buckets.map((b) => [b.key, counts.get(b.key) as number]);
}

const total = (rows: [string, number][]) => rows.reduce((n, [, c]) => n + c, 0);

describe("the history periods", () => {
  it("names the three periods and their windows", () => {
    expect(PERIODS).toEqual(["days", "weeks", "months"]);
    expect(PERIOD_SPAN).toEqual({ days: 30, weeks: 12, months: 12 });
    expect(PERIOD_TITLE).toEqual({ days: "Days", weeks: "Weeks", months: "Months" });
    expect(PERIOD_WINDOW).toEqual({
      days: "the last 30 days",
      weeks: "the last 12 weeks",
      months: "the last 12 months",
    });
  });

  it("counts a fixed list of created dates into the last 30 local days, an empty day included", () => {
    const days = counted("days");
    expect(days).toHaveLength(30);
    expect(days[29]).toEqual(["2026-11-30", 2]);
    expect(days[28]).toEqual(["2026-11-29", 1]);
    expect(days[23]).toEqual(["2026-11-24", 1]);
    expect(days[27]).toEqual(["2026-11-28", 0]);
    expect(total(days)).toBe(4);
    expect(days.map(([k]) => k)).not.toContain("2026-10-31");
  });

  it("counts weeks from Monday", () => {
    const weeks = counted("weeks");
    expect(weeks).toHaveLength(12);
    expect(weeks[11]).toEqual(["2026-11-30", 2]);
    expect(weeks[10]).toEqual(["2026-11-23", 2]);
    expect(weeks[9]).toEqual(["2026-11-16", 0]);
    expect(weeks[6]).toEqual(["2026-10-26", 1]);
    expect(total(weeks)).toBe(5);
    expect(periodBuckets("weeks", new Date(2026, 10, 25, 10, 0))[11].key).toBe("2026-11-23");
  });

  it("counts months, the oldest month's own first day included", () => {
    const months = counted("months");
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual(["2025-12", 2]);
    expect(months[1]).toEqual(["2026-01", 0]);
    expect(months[10]).toEqual(["2026-10", 1]);
    expect(months[11]).toEqual(["2026-11", 4]);
    expect(total(months)).toBe(7);
  });

  it("gives each bucket its own range, so a search can be asked for it", () => {
    const day = periodBuckets("days", NOW)[28];
    expect(day.key).toBe("2026-11-29");
    expect(day.from.getHours()).toBe(0);
    expect(day.to.getTime() - day.from.getTime()).toBe(24 * 3600 * 1000 - 1000);
    const week = periodBuckets("weeks", NOW)[11];
    expect(week.from.getDay()).toBe(1);
    expect(week.to.getDay()).toBe(0);
  });
});

describe("the change line", () => {
  it("reads the current period, the previous one and the change", () => {
    expect(changeText("weeks", [33, 41])).toBe("This week 41, last week 33, +8");
    expect(changeText("months", [725, 1860])).toBe("This month 1,860, last month 725, +1,135");
    expect(changeText("days", [5, 2])).toBe("Today 2, yesterday 5, -3");
    expect(changeText("days", [5, 5])).toBe("Today 5, yesterday 5, no change");
  });
});

describe("a period's label", () => {
  it("names the period a bar stands for", () => {
    expect(bucketLabel("days", "2026-11-29")).toBe("Nov 29");
    expect(bucketLabel("weeks", "2026-11-23")).toBe("Week of Nov 23");
    expect(bucketLabel("months", "2026-11")).toBe("Nov 2026");
  });
});

describe("the search behind a count", () => {
  it("asks for one bucket's own local range, across the owners", () => {
    const day = { key: "2026-11-29", from: new Date(2026, 10, 29), to: new Date(2026, 10, 29, 23, 59, 59) };
    const term = (from: string, to: string) => `is:issue created:${from}..${to}`;
    expect(bucketQuery(term, day, ["acme", "other"])).toMatch(
      /^is:issue created:2026-11-29T00:00:00[-+]\d{2}:\d{2}\.\.2026-11-29T23:59:59[-+]\d{2}:\d{2} user:acme user:other$/,
    );
    expect(bucketQuery(term, day, [])).toBe("");
  });

  it("asks GitHub for every bucket in one request", () => {
    const q = historyQuery([
      { alias: "d0", query: "is:issue created:x" },
      { alias: "w0", query: "is:issue y" },
    ]);
    expect(q).toContain('d0: search(query:"is:issue created:x", type: ISSUE, first: 1) { issueCount }');
    expect(q).toContain('w0: search(query:"is:issue y", type: ISSUE, first: 1) { issueCount }');
    expect(q.startsWith("query{ ")).toBe(true);
  });
});

describe("a kind nothing registered", () => {
  it("is refused, whatever the object it would be looked up in carries", () => {
    expect(isHistoryKind("opened")).toBe(true);
    expect(isHistoryKind("closed")).toBe(true);
    expect(isHistoryKind("merged")).toBe(true);
    expect(isHistoryKind("toString")).toBe(false);
    expect(isHistoryKind("constructor")).toBe(false);
    expect(isHistoryKind("__proto__")).toBe(false);
    expect(isHistoryKind(null)).toBe(false);
  });

  it("draws no page and names no breadcrumb", async () => {
    const { historyPage, historyTitle } = await import("@/components/history");
    expect(historyPage("opened")?.title).toBe("Cards opened");
    expect(historyPage("toString")).toBeUndefined();
    expect(historyPage("__proto__")).toBeUndefined();
    expect(historyPage(null)).toBeUndefined();
    expect(historyTitle("toString")).toBe("History");
    expect(historyTitle("opened")).toBe("Cards opened");
  });
});

describe("the Cards opened page", () => {
  it("opens at #/history/opened, lit under Work", async () => {
    const { route } = await import("@/components/app");
    const r = route("#/history/opened");
    expect(r.page).toBe("history");
    expect(r.history).toBe("opened");
    expect(r.lit).toBe("work");
  });

  it("sends a kind nothing registered to the Dashboard", async () => {
    const { route } = await import("@/components/app");
    expect(route("#/history/toString").page).toBe("dashboard");
    expect(route("#/history/__proto__").page).toBe("dashboard");
    expect(route("#/history/nope").page).toBe("dashboard");
  });

  it("makes the Open cards number a link to that page", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "work-panel.tsx"), "utf8");
    expect(src).toMatch(/label="Open cards"[^>]*href="#\/history\/opened"/);
  });

  it("keeps the chart's bars off the page's own .bar rule, which sizes them (a rect's width and height are CSS)", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "history.tsx"), "utf8");
    expect(src).toMatch(/className="an-bar"/);
    const css = PAGE_CSS;
    expect(css).toMatch(/\.an-chart rect\.an-bar \{/);
  });
});

describe("the Cards closed page", () => {
  const card = {
    repo: "acme/collector",
    number: 7,
    title: "Seven",
    url: "https://github.com/acme/collector/issues/7",
    closed_at: "2026-11-30T15:00:00Z",
  };

  const buckets = (kind: string) => ({
    kind,
    at: 0,
    owners: ["acme"],
    buckets: {
      days: [
        { key: "2026-11-29", count: 1 },
        { key: "2026-11-30", count: 2 },
      ],
      weeks: [
        { key: "2026-11-23", count: 2 },
        { key: "2026-11-30", count: 1 },
      ],
      months: [
        { key: "2026-10", count: 1 },
        { key: "2026-11", count: 2 },
      ],
    },
    error: null,
  });

  it("opens at #/history/closed, lit under Work, and names the page", async () => {
    const { route } = await import("@/components/app");
    const { historyPage, historyTitle } = await import("@/components/history");
    const r = route("#/history/closed");
    expect(r.page).toBe("history");
    expect(r.history).toBe("closed");
    expect(r.lit).toBe("work");
    expect(historyPage("closed")?.title).toBe("Cards closed");
    expect(historyTitle("closed")).toBe("Cards closed");
  });

  it("counts the issues closed as completed, over each bucket's own local range", () => {
    const day = { key: "2026-11-29", from: new Date(2026, 10, 29), to: new Date(2026, 10, 29, 23, 59, 59) };
    expect(bucketQuery(KINDS.closed, day, ["acme"])).toMatch(
      /^is:issue is:closed reason:completed closed:2026-11-29T00:00:00[-+]\d{2}:\d{2}\.\.2026-11-29T23:59:59[-+]\d{2}:\d{2} user:acme$/,
    );
  });

  it("draws the chart, the change line, and the cards closed today under the chart", async () => {
    const { HistoryPage } = await import("@/components/history");
    api.data = {
      "/api/history?kind=closed": buckets("closed"),
      "/api/work-stats": { closed_today: 2, closed_today_cards: [card] },
    };
    const html = renderToStaticMarkup(createElement(HistoryPage, { kind: "closed" }));
    expect(html).toContain("Cards closed");
    expect(html).toContain("Days");
    expect(html).toContain("an-bar");
    expect(html).toContain("3 closed over 2 periods");
    expect(html).toContain("Today 2, yesterday 1, +1");
    expect(html.indexOf("an-bar")).toBeLessThan(html.indexOf("closed today"));
    expect(html).toContain("#7");
    expect(html).toContain("Seven");
  });

  it("leaves the list off a kind that carries none", async () => {
    const { HistoryPage } = await import("@/components/history");
    api.data = { "/api/history?kind=opened": buckets("opened") };
    const html = renderToStaticMarkup(createElement(HistoryPage, { kind: "opened" }));
    expect(html).toContain("Cards opened");
    expect(html).not.toContain("closed today");
  });

  it("makes the Closed today box a link to it, with the 30-day count under it and no separate 30-day box", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "work-panel.tsx"), "utf8");
    expect(src).toMatch(/label="Closed today"[^>]*href="#\/history\/closed"/);
    expect(src).toMatch(/label="Closed today"[^>]*sub=\{[^}]*closed_30d[^}]*\}/);
    expect(src).not.toContain("Closed in 30 days");
  });
});

describe("the PRs merged page", () => {
  const buckets = (kind: string) => ({
    kind,
    at: 0,
    owners: ["acme"],
    buckets: {
      days: [
        { key: "2026-11-29", count: 1 },
        { key: "2026-11-30", count: 3 },
      ],
      weeks: [
        { key: "2026-11-23", count: 2 },
        { key: "2026-11-30", count: 2 },
      ],
      months: [
        { key: "2026-10", count: 2 },
        { key: "2026-11", count: 2 },
      ],
    },
    error: null,
  });

  it("counts a fixed list of merge dates into the last 30 local days, an empty day included", () => {
    const days = counted("days", MERGED);
    expect(days).toHaveLength(30);
    expect(days[29]).toEqual(["2026-11-30", 2]);
    expect(days[28]).toEqual(["2026-11-29", 1]);
    expect(days[24]).toEqual(["2026-11-25", 1]);
    expect(days[23]).toEqual(["2026-11-24", 0]);
    expect(total(days)).toBe(5);
    expect(days.map(([k]) => k)).not.toContain("2026-10-26");
  });

  it("counts those merge dates by week, from Monday", () => {
    const weeks = counted("weeks", MERGED);
    expect(weeks).toHaveLength(12);
    expect(weeks[11]).toEqual(["2026-11-30", 2]);
    expect(weeks[10]).toEqual(["2026-11-23", 3]);
    expect(weeks[6]).toEqual(["2026-10-26", 1]);
    expect(total(weeks)).toBe(6);
  });

  it("counts those merge dates by month", () => {
    const months = counted("months", MERGED);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual(["2025-12", 0]);
    expect(months[10]).toEqual(["2026-10", 1]);
    expect(months[11]).toEqual(["2026-11", 5]);
    expect(total(months)).toBe(6);
  });

  it("opens at #/history/merged, lit under Work, and names the page", async () => {
    const { route } = await import("@/components/app");
    const { historyPage, historyTitle } = await import("@/components/history");
    const r = route("#/history/merged");
    expect(r.page).toBe("history");
    expect(r.history).toBe("merged");
    expect(r.lit).toBe("work");
    expect(historyPage("merged")?.title).toBe("PRs merged");
    expect(historyPage("merged")?.noun).toBe("merged");
    expect(historyTitle("merged")).toBe("PRs merged");
  });

  it("counts the pull requests merged, over each bucket's own local range", () => {
    const day = { key: "2026-11-29", from: new Date(2026, 10, 29), to: new Date(2026, 10, 29, 23, 59, 59) };
    expect(bucketQuery(KINDS.merged, day, ["acme"])).toMatch(
      /^is:pr is:merged merged:2026-11-29T00:00:00[-+]\d{2}:\d{2}\.\.2026-11-29T23:59:59[-+]\d{2}:\d{2} user:acme$/,
    );
  });

  it("draws the chart and the change line, with its own word in the chart's label", async () => {
    const { HistoryPage } = await import("@/components/history");
    api.data = { "/api/history?kind=merged": buckets("merged") };
    const html = renderToStaticMarkup(createElement(HistoryPage, { kind: "merged" }));
    expect(html).toContain("PRs merged");
    expect(html).toContain("an-bar");
    expect(html).toContain("4 merged over 2 periods");
    expect(html).toContain("Today 3, yesterday 1, +2");
  });

  it("makes the PRs merged today number a link to that page", () => {
    const src = readFileSync(path.join(process.cwd(), "components", "work-panel.tsx"), "utf8");
    expect(src).toMatch(/label="PRs merged today"[^>]*href="#\/history\/merged"/);
  });
});
