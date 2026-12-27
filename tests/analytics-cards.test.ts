import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AnalyticsPage,
  FunnelPanels,
  RepoCards,
  RepoTotals,
  SiteCards,
  SiteDetail,
  sparkPath,
  totalRow,
} from "@/components/analytics";
import { route } from "@/components/app";
import { MOTION, ref } from "@/lib/motion";
import type { Analytics } from "@/lib/server/analytics";
import { readStats } from "@/lib/server/analytics";
import { PAGE_CSS } from "./page-css";

const stats = (daily: number[]) => ({
  totals: { visitors: daily.reduce((a, b) => a + b, 0), pageviews: 0 },
  bots: { visitors: 0, pageviews: 0 },
  goals_total: 0,
  daily: daily.map((visitors, i) => ({ day: `2026-11-2${i}`, visitors, pageviews: visitors })),
  pages: [],
  referrers: [],
  goals: [],
  countries: [],
  devices: [],
  browsers: [],
  imported: [],
  funnels: [],
});
const DATA: Analytics = {
  days: 7,
  sources: [
    {
      name: "ours",
      from: "2026-11-20",
      to: "2026-11-22",
      sites: [
        { site: "few.com", stats: stats([0, 1, 0]) },
        { site: "most.com", stats: stats([10, 20, 39]) },
        { site: "down.com", error: "HTTP 500" },
      ],
    },
  ],
};
const api = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return { ...actual, useApi: (key: string) => ({ data: api.data[key], mutate: async () => {} }) };
});

const css = PAGE_CSS;

describe("the Analytics page says 1 website, 1 visitor and 1 impression, not the plural", () => {
  it("names the all-sites row 1 website for a single site", () => {
    const one: Analytics = {
      days: 7,
      sources: [{ name: "o", from: "a", to: "b", sites: [{ site: "one.com", stats: stats([1]) }] }],
    };
    expect(totalRow(one)?.site).toBe("1 website");
  });

  it("renders 1 visitor in the page head and window line, and 1 impression", () => {
    const one: Analytics = {
      days: 7,
      sources: [{ name: "o", from: "2026-11-16", to: "2026-11-22", sites: [{ site: "one.com", stats: stats([1]) }] }],
    };
    const imp = {
      channels: {
        from: "2026-11-16",
        to: "2026-11-16",
        days: [{ source: "youtube", site: "x", day: "2026-11-16", impressions: 1, clicks: null }],
        visitors: [],
        pages: [],
        referrers: [],
        terms: [],
        errors: [],
      },
    };
    api.data = {
      "/api/analytics?days=7": one,
      "/api/analytics?days=91": { ...one, channels: imp.channels },
      "/api/github-repos": { repos: [] },
    };
    const html = renderToStaticMarkup(createElement(AnalyticsPage));
    expect(html).toContain("1</strong> visitor in the last 7 days");
    expect(html).toContain("1</strong> impression");
    expect(html).not.toContain("1</strong> visitors in the last 7 days");
    expect(html).not.toContain("1</strong> impressions");
    expect(html).toContain("1</strong> visitor");
    api.data = {};
  });
});

describe("the Analytics page shows one card per site, like DataFast's dashboard", () => {
  it("adds up every site's visitors, day by day, for the all-sites card", () => {
    const all = totalRow(DATA);
    expect(all?.stats?.totals.visitors).toBe(70);
    expect(all?.stats?.daily.map((d) => d.visitors)).toEqual([10, 21, 39]);
    expect(all?.site).toBe("2 websites");
  });

  it("draws a smooth line through each day, and a flat one for a site with no visitors", () => {
    const d = sparkPath([1, 5, 2], 300, 60);
    expect(d.startsWith("M0 ")).toBe(true);
    expect(d).toContain(" C");
    expect(sparkPath([0, 0, 0], 300, 60)).toBe("M0 60 L300 60");
  });

  it("renders the sites by visitors with no all-sites card, each a button with its count", () => {
    const html = renderToStaticMarkup(createElement(SiteCards, { data: DATA }));
    const names = [...html.matchAll(/<span class="an-card-name" title="[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(names).toEqual(["most.com", "few.com", "down.com"]);
    expect(html).toContain('<span class="an-card-name" title="down.com">down.com</span>');
    expect(html).toContain('<a class="an-card" href="#/analytics/most.com">');
    expect(html).not.toContain('href="#/analytics/all"');
    expect(html).toContain('<div class="an-card off analytics-off">');
    expect(html).not.toContain("<strong>70</strong> visitors");
    expect(html).toContain("<strong>69</strong> visitors");
    expect(html).toContain("HTTP 500");
  });

  it("gives each card a line and the soft fill under it, in the app's blue", () => {
    expect(css).toMatch(/\.an-card \.spark-line \{[^}]*stroke: var\(--blue\);/);
    expect(css).toMatch(/\.an-card \.spark-fill \{[^}]*fill: var\(--blue-bg\);/);
    expect(css).toMatch(
      /\.an-cards \{[^}]*grid-template-columns: repeat\(auto-fill, minmax\(min\(280px, 100%\), 1fr\)\);/,
    );
  });

  it("gives a card a hover and a press state, and none to a site that did not answer", () => {
    expect(css).toMatch(/a\.an-card:hover \{/);
    expect(css).toMatch(/a\.an-card:active \{/);
    expect(css).toMatch(/\.an-card:focus-visible \{/);
  });

  it("routes #/analytics/<site> to that site's own page, under Analytics", () => {
    const r = route("#/analytics/northwind.example");
    expect(r.page).toBe("analytics-site");
    expect(r.lit).toBe("analytics");
    expect(r.site).toBe("northwind.example");
    expect(route("#/analytics").page).toBe("analytics");
  });

  it("presses in 150 ms with transform only, and keeps only the colour change under reduced motion", () => {
    const card = css.slice(css.indexOf(".an-card {"), css.indexOf("}", css.indexOf(".an-card {")));
    expect(card).toContain(`border-color var(--duration-fade) ease,`);
    expect(card).toContain(`background-color var(--duration-fade) ease,`);
    expect(card).toContain(`transform ${ref(MOTION.fade)} ${ref(MOTION.easeOut)}`);
    expect(css).toMatch(/a\.an-card:active \{\s*transform: scale\(0\.97\);/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.an-card \{[^}]*\}\s*a\.an-card:active \{\s*transform: none;/,
    );
  });

  it("says 1 visitor, not 1 visitors", () => {
    const one: Analytics = {
      days: 7,
      sources: [{ name: "o", from: "a", to: "b", sites: [{ site: "one.com", stats: stats([1]) }] }],
    };
    const html = renderToStaticMarkup(createElement(SiteCards, { data: one }));
    expect(html).toContain("<strong>1</strong> visitor</span>");
    expect(html).not.toContain("1</strong> visitors");
  });

  it("keeps each window button on one line on a phone", () => {
    expect(css).toMatch(/\.seg button \{[^}]*white-space: nowrap;/);
  });
});

describe("the weekly panel's header", () => {
  it("names both totals and says 3 mos, not the long phrase", () => {
    expect(css).toMatch(/\.wk-heads \{/);
    const page = readFileSync(path.join(process.cwd(), "components", "analytics.tsx"), "utf8");
    expect(page).toContain("3 mos");
    expect(page).not.toContain("in the last 3 months");
    expect(page).toMatch(/impressions/);
  });

  it("wraps the totals onto more lines on a phone, and wraps a long change inside the panel", () => {
    expect(css).toMatch(/\.wk-heads \{[^}]*flex-wrap: wrap;/);
    const change = css.slice(css.indexOf(".wk-change {"), css.indexOf("}", css.indexOf(".wk-change {")));
    expect(change).toContain("display: inline-block;");
    expect(change).not.toContain("white-space: nowrap;");
  });
});

describe("the Analytics page splits the apps from the open source", () => {
  const REPOS = [
    {
      repo: "example-org/omarchy4mac",
      name: "Omarchy for Mac",
      url: "https://github.com/example-org/omarchy4mac",
      stars: 27,
      forks: 4,
      watchers: 0,
      views: { count: 133, uniques: 114 },
      clones: { count: 849, uniques: 242 },
      daily: [{ day: "2026-11-20", views: 3, uniques: 1 }],
      referrers: [],
      downloads: 23,
    },
  ];

  it("heads the website cards Apps and the repo cards Open source", () => {
    const html = renderToStaticMarkup(createElement(SiteCards, { data: DATA, repos: REPOS }));
    expect(html).toContain("Apps");
    expect(html).toContain("Open source");
    expect(html.indexOf("Apps")).toBeLessThan(html.indexOf("Open source"));
  });

  it("gives a truncated name its full text in a title, for sites and repos", () => {
    const long = "docs.northwind-industries-holdings.example.com";
    const data: Analytics = {
      days: 7,
      sources: [
        {
          name: "o",
          from: "a",
          to: "b",
          sites: [
            { site: long, stats: stats([1]) },
            { site: "down.example.com", error: "HTTP 500" },
          ],
        },
      ],
    };
    const repo = { ...REPOS[0], repo: "example-org/a-very-long-repository-name" };
    const html = renderToStaticMarkup(createElement(SiteCards, { data, repos: [repo] }));
    expect(html).toContain(`<span class="an-card-name" title="${long}">${long}</span>`);
    expect(html).toContain('<span class="an-card-name" title="down.example.com">down.example.com</span>');
    expect(html).toContain(
      '<span class="an-card-name" title="example-org/a-very-long-repository-name">a-very-long-repository-name</span>',
    );
  });

  it("keeps every website card above the Open source heading, and every repo card below it", () => {
    const html = renderToStaticMarkup(createElement(SiteCards, { data: DATA, repos: REPOS }));
    const split = html.indexOf("Open source");
    expect(html.indexOf("most.com")).toBeLessThan(split);
    expect(html.indexOf(">omarchy4mac<")).toBeGreaterThan(split);
  });

  it("heads Open source with one line of totals across every repo, like the Apps header", () => {
    const second = {
      ...REPOS[0],
      repo: "example-org/skillz",
      name: "Skillz",
      url: "https://github.com/example-org/skillz",
      stars: 1,
      forks: 0,
      views: { count: 12, uniques: 9 },
      clones: { count: 70, uniques: 50 },
      downloads: 0,
    };
    const html = renderToStaticMarkup(createElement(RepoTotals, { repos: [...REPOS, second] }));
    expect(html).toContain("<strong>123</strong> visitors");
    expect(html).toContain("<strong>28</strong> stars");
    expect(html).toContain("<strong>4</strong> forks");
    expect(html).toContain("<strong>23</strong> downloads");
    expect(html).toContain("<strong>292</strong> cloners");
  });

  it("says the time windows once, under every repo card", () => {
    const html = renderToStaticMarkup(createElement(SiteCards, { data: DATA, repos: [...REPOS, ...REPOS] }));
    expect(html.split("visitors, cloners: last 14 days, GitHub")).toHaveLength(2);
    expect(html.indexOf("last 14 days")).toBeGreaterThan(html.lastIndexOf('class="an-card repo"'));
    expect(html).toContain("stars, forks, downloads: all-time");
  });

  it("leaves downloads off the totals when every repo has none", () => {
    const html = renderToStaticMarkup(
      createElement(RepoTotals, { repos: REPOS.map((r) => ({ ...r, downloads: null })) }),
    );
    expect(html).not.toMatch(/<\/strong> downloads?\b/);
  });

  it("names each repo card by its repo name, not its title", () => {
    const html = renderToStaticMarkup(createElement(RepoCards, { repos: REPOS }));
    expect(html).toContain('<span class="an-card-name" title="example-org/omarchy4mac">omarchy4mac</span>');
    expect(html).not.toContain("Omarchy for Mac");
  });

  it("adds no total card to the repo cards", () => {
    const html = renderToStaticMarkup(createElement(RepoCards, { repos: [...REPOS, { ...REPOS[0], repo: "x/y" }] }));
    expect(html).not.toContain("2 repos");
  });

  it("shows no Open source heading when no repo is configured", () => {
    const html = renderToStaticMarkup(createElement(SiteCards, { data: DATA, repos: [] }));
    expect(html).not.toContain("Open source");
  });

  it("gives each section a heading the card grid sits under", () => {
    expect(css).toMatch(/\.an-section-name \{/);
  });
});

const FUNNEL = {
  site: "most.com",
  funnel: "Landing to paid",
  steps: [
    { name: "Landing page", kind: "page", value: "/", visitors: 36, conversion: 100, dropoff: 0 },
    { name: "Reached pricing", kind: "goal", value: "view_pricing", visitors: 6, dropoff: 83.3, conversion: 16.7 },
    { name: "Paid", kind: "payment", value: null, visitors: 0, conversion: 0, dropoff: 100 },
  ],
  totals: { entered: 36, completed: 0, conversion: 0 },
};

describe("the Analytics page shows each site's money beside its traffic", () => {
  const data = (revenue: unknown): Analytics => ({
    days: 7,
    sources: [
      {
        name: "ours",
        from: "2026-11-23",
        to: "2026-11-29",
        sites: [{ site: "northwind.example", stats: readStats({ revenue }, "2026-11-23", "2026-11-29") }],
      },
    ],
  });
  const card = (revenue: unknown) => renderToStaticMarkup(createElement(SiteCards, { data: data(revenue) }));

  it("draws the net largest, then the gross, the refunded and the counts, one line per currency", () => {
    const html = card({
      amounts: [
        { currency: "usd", amount: 0, payments: 2, gross: 9900, refunded: 9900, paid: 1, refunds: 1 },
        { currency: "eur", amount: 1250, payments: 1, gross: 1250, refunded: 0, paid: 1, refunds: 0 },
      ],
    });
    expect(html).toContain("<strong>$0</strong> net");
    expect(html).toContain("$99 gross · $99 refunded · 1 payment · 1 refund");
    expect(html).toContain("<strong>€12.50</strong> net");
    expect(html).toContain("€12.50 gross · €0 refunded · 1 payment");
  });

  it("shows $0 for a site with no payments, and says not wired up when the source sends no revenue", () => {
    expect(card({ amounts: [] })).toContain("<strong>$0</strong> no payments");
    expect(card(undefined)).toContain("not wired up");
  });

  it("adds the all-sites row up per currency", () => {
    const two: Analytics = {
      days: 7,
      sources: [
        {
          name: "a",
          from: "2026-11-22",
          to: "2026-11-23",
          sites: [
            {
              site: "one.com",
              stats: readStats(
                {
                  revenue: {
                    amounts: [
                      { currency: "usd", amount: 100, payments: 1, gross: 100, refunded: 0, paid: 1, refunds: 0 },
                    ],
                  },
                },
                "2026-11-22",
                "2026-11-23",
              ),
            },
            {
              site: "two.com",
              stats: readStats(
                {
                  revenue: {
                    amounts: [
                      { currency: "usd", amount: 250, payments: 2, gross: 300, refunded: 50, paid: 2, refunds: 1 },
                    ],
                  },
                },
                "2026-11-22",
                "2026-11-23",
              ),
            },
          ],
        },
      ],
    };
    expect(totalRow(two)?.stats?.revenue?.amounts).toEqual([
      { currency: "usd", amount: 350, payments: 3, gross: 400, refunded: 50, paid: 3, refunds: 1 },
    ]);
  });
});

describe("the Analytics site page shows each funnel's steps", () => {
  it("draws one panel per funnel, with every step's visitors, share and drop-off", () => {
    const html = renderToStaticMarkup(
      createElement(FunnelPanels, { funnels: [FUNNEL, { ...FUNNEL, funnel: "Scorecard to paid" }] }),
    );
    expect(html.match(/class="panel an-funnel"/g)).toHaveLength(2);
    expect(html).toContain("Landing to paid");
    expect(html).toContain("Scorecard to paid");
    expect(html).toContain('class="num mono">6</td><td class="num mono">16.7%</td><td class="num mono">83.3%</td>');
    expect(html).toContain("goal view_pricing");
    expect(html).toContain("payment");
    expect(html).toContain("0% conversion");
  });

  it("draws no panel for a site with no funnel", () => {
    expect(renderToStaticMarkup(createElement(FunnelPanels, { funnels: [] }))).toBe("");
  });

  it("draws a dash for a drop-off after a step nobody reached", () => {
    const html = renderToStaticMarkup(
      createElement(FunnelPanels, {
        funnels: [{ ...FUNNEL, steps: [FUNNEL.steps[0], { ...FUNNEL.steps[1], dropoff: null }] }],
      }),
    );
    expect(html).toContain('<td class="num mono">—</td>');
  });

  it("puts the funnels under the breakdowns on the site page", () => {
    const row = {
      site: "most.com",
      id: "ours|most.com",
      source: "ours",
      from: "2026-11-20",
      to: "2026-11-22",
      stats: { ...stats([10, 20, 39]), funnels: [FUNNEL] },
    };
    const html = renderToStaticMarkup(createElement(SiteDetail, { row }));
    expect(html.indexOf('class="an-panels"')).toBeLessThan(html.indexOf('class="panel an-funnel"'));
    expect(html).toContain("Landing to paid");
  });
});
