import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WeeklyChart, weeklySeries, weekStart } from "@/components/analytics";
import type { Analytics } from "@/lib/server/analytics";
import { PAGE_CSS } from "./page-css";

const css = PAGE_CSS;
const hoverMedia = [...css.matchAll(/@media \(hover: hover\) and \(pointer: fine\) \{([\s\S]*?)\n {2}\}/g)]
  .map((m) => m[1])
  .join("\n");
const baseCss = css.replace(/@media \(hover: hover\) and \(pointer: fine\) \{[\s\S]*?\n {2}\}/g, "");

const stats = (days: Record<string, number>) => ({
  totals: { visitors: Object.values(days).reduce((a, b) => a + b, 0), pageviews: 0 },
  bots: { visitors: 0, pageviews: 0 },
  goals_total: 0,
  daily: Object.entries(days).map(([day, visitors]) => ({ day, visitors, pageviews: visitors })),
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
      from: "2026-11-02",
      to: "2026-11-15",
      sites: [
        { site: "northwind.example", stats: stats({ "2026-11-02": 5, "2026-11-04": 3, "2026-11-09": 10 }) },
        { site: "beacon.example", stats: stats({ "2026-11-03": 2, "2026-11-10": 7 }) },
      ],
    },
  ],
  repos: { "northwind.example": "acme/northwind", "beacon.example": "acme/beacon" },
};

describe("weekStart, the Monday a day belongs to", () => {
  it("gives the same Monday for every day of one week", () => {
    expect(weekStart("2026-11-02")).toBe("2026-11-02");
    expect(weekStart("2026-11-04")).toBe("2026-11-02");
    expect(weekStart("2026-11-08")).toBe("2026-11-02");
  });

  it("moves to the next Monday on the next week", () => {
    expect(weekStart("2026-11-09")).toBe("2026-11-09");
  });

  it("counts a Sunday as the week that began six days before it", () => {
    expect(weekStart("2026-11-01")).toBe("2026-10-26");
  });
});

describe("weeklySeries, every site's visitors a week at a time", () => {
  it("adds up each week's days, per site and in total", () => {
    const series = weeklySeries(DATA);
    expect(series.weeks.map((w) => w.week)).toEqual(["2026-11-02", "2026-11-09"]);
    expect(series.weeks[0].total).toBe(10);
    expect(series.weeks[1].total).toBe(17);
    expect(series.weeks[0].bySite["northwind.example"]).toBe(8);
    expect(series.weeks[0].bySite["beacon.example"]).toBe(2);
  });

  it("names every site once, biggest first, so a stacked bar keeps one order", () => {
    expect(weeklySeries(DATA).sites).toEqual(["northwind.example", "beacon.example"]);
  });

  it("keeps a week with no visitor, so the line has no gap in it", () => {
    const gap: Analytics = {
      days: 7,
      sources: [
        {
          name: "ours",
          from: "2026-11-02",
          to: "2026-11-22",
          sites: [{ site: "northwind.example", stats: stats({ "2026-11-02": 5, "2026-11-16": 4 }) }],
        },
      ],
    };
    const series = weeklySeries(gap);
    expect(series.weeks.map((w) => w.week)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(series.weeks[1].total).toBe(0);
  });

  it("leaves out a first week the window cut short", () => {
    const cut = { ...DATA, sources: DATA.sources.map((s) => ({ ...s, from: "2026-11-03" })) };
    expect(weeklySeries(cut).weeks.map((w) => w.week)).toEqual(["2026-11-09"]);
  });

  it("gives no week for no data at all", () => {
    expect(weeklySeries(undefined).weeks).toEqual([]);
  });
});

describe("the weekly chart panel", () => {
  it("draws one line through every week in total mode", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(html).toContain("wk-line");
    expect(html).not.toContain("wk-bar");
  });

  it("draws one stacked bar per week, one piece per site, in breakdown mode", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    expect(html).toContain("wk-bar");
    expect(html).not.toContain("wk-line");
    expect(html).toContain("northwind.example");
    expect(html).toContain("beacon.example");
  });

  it("names every week on the x axis, in both modes", () => {
    for (const mode of ["total", "breakdown"] as const) {
      const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode }));
      const ticks = [...html.matchAll(/<span class="wk-tick"[^>]*>([A-Z][a-z]{2} \d{1,2})/g)].map((m) => m[1]);
      expect(ticks).toEqual(["Nov 2", "Nov 9"]);
    }
  });

  it("leaves the total to the panel header, not under the chart", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(html).not.toContain("wk-total");
  });

  it("fills each dot in the line's own colour", () => {
    expect(css).toMatch(/\.wk-dot-pt \{[^}]*fill: var\(--blue\);/);
    expect(css).not.toMatch(/\.wk-dot-pt \{[^}]*fill: var\(--panel-2\);/);
  });

  it("animates the dot with transform instead of its SVG radius", () => {
    expect(css).toMatch(/\.wk-dot-pt \{[^}]*r: 3\.5;/);
    expect(css).toMatch(/\.wk-dot-pt \{[^}]*transform-box: fill-box;[^}]*transform-origin: center;/);
    expect(css).toMatch(/\.wk-dot-pt \{[^}]*vector-effect: non-scaling-stroke;/);
    expect(css).toMatch(
      /\.wk-dot-pt \{[^}]*transition:\s*transform 120ms var\(--ease-out\),\s*fill var\(--duration-hover\) ease;/,
    );
    expect(css).not.toMatch(/r: 5/);
    expect(css).toMatch(/\.wk-dot-pt-box:active \.wk-dot-pt \{[^}]*transform: scale\(1\.43\);/);
    expect(css).not.toMatch(/\.wk-dot-pt-box:hover \.wk-dot-pt \{[^}]*transform:/);
    expect(css).toMatch(/\.wk-dot-pt-box:hover \.wk-dot-pt \{[^}]*fill: var\(--blue-2\);/);
  });

  it("gives every week a dot of its own", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect([...html.matchAll(/<circle class="wk-dot-pt"/g)]).toHaveLength(2);
    expect(html).toContain("<strong>17</strong> visitors");
    expect(html).toContain("Nov 9");
  });

  it("shows every week's dot without a hover, and its count in a tip on hover", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    const tips = [...html.matchAll(/<span class="wk-tip"[^>]*>(.*?)<\/span><\/span>/g)].map((m) => m[1]);
    expect(tips).toHaveLength(2);
    expect(html).toContain("<strong>10</strong> visitors");
    expect(html).toContain("Nov 2");
    expect(css).not.toMatch(/\.wk-dot-pt \{[^}]*opacity: 0;/);
    expect(css).toMatch(/\.wk-tip \{[^}]*opacity: 0;/);
    expect(hoverMedia).toMatch(/\.wk-dot-pt-box:hover \.wk-tip \{[^}]*opacity: 1;/);
    expect(css).toMatch(/\.wk-dot-pt-box:active \.wk-tip \{[^}]*opacity: 1;/);
    expect(baseCss).not.toMatch(/\.wk-dot-pt-box:hover \.wk-tip[^{]*\{[^}]*\}/);
  });

  it("names each app's own visitors in a tip on its piece of a bar", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    expect(html).not.toContain("<title>");
    const tips = [...html.matchAll(/<span class="wk-tip"/g)];
    expect(tips).toHaveLength(4);
    expect(html).toContain("<strong>8</strong> visitors");
    expect(html).toContain("northwind.example");
    expect(hoverMedia).toMatch(/\.wk-bar-box:hover \.wk-tip \{[^}]*opacity: 1;/);
    expect(css).toMatch(/\.wk-bar-box:active \.wk-tip \{[^}]*opacity: 1;/);
    expect(baseCss).not.toMatch(/\.wk-bar-box:hover \.wk-tip[^{]*\{[^}]*\}/);
  });

  it("pulls the first and last week's tip inside the plot, so the panel never clips it", () => {
    expect(css).toMatch(/\.wk-week:first-child \.wk-tip \{[^}]*left: 0;[^}]*transform: none;/);
    expect(css).toMatch(/\.wk-week:last-child \.wk-tip \{[^}]*right: 0;[^}]*transform: none;/);
  });

  it("lifts a hovered bar and its week above every other bar, so no tip hides behind one", () => {
    expect(css).toMatch(/\.wk-bar-box:hover,\s*\.wk-bar-box:active \{[^}]*z-index: 3;/);
    expect(css).toMatch(/\.wk-week:hover,\s*\.wk-week:active \{[^}]*z-index: 3;/);
  });

  it("puts each week's own total above its bar, in breakdown mode only", () => {
    const bars = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    const caps = [...bars.matchAll(/<span class="wk-cap"[^>]*>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(caps).toEqual(["10", "17"]);
    const total = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(total).not.toContain("wk-cap");
    expect(css).toMatch(/\.wk-cap \{/);
  });

  it("shows no colour key under the chart; the tip names each app", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    expect(html).not.toContain("wk-keys");
    expect(html).not.toContain("wk-key");
  });

  it("stacks each week biggest at the top, down to the smallest", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    const firstWeek = html.slice(html.indexOf("wk-week"), html.indexOf("northwind.example \u00b7 Nov 9"));
    const order = [...firstWeek.matchAll(/<strong>(\d+)<\/strong>/g)].map((m) => Number(m[1]));
    expect(order.slice(0, 2)).toEqual([2, 8]);
  });

  it("keeps one colour per app, whatever its place in a week", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    const pairs = [
      ...html.matchAll(/--wk-(\d)\)[\s\S]{0,220}?<strong>\d+<\/strong> visitors<span class="wk-tip-week">([a-z.]+)/g),
    ].map((m) => `${m[2]}:${m[1]}`);
    const bySite = new Map<string, Set<string>>();
    for (const pair of pairs) {
      const [site, colour] = pair.split(":");
      bySite.set(site, (bySite.get(site) ?? new Set()).add(colour));
    }
    for (const colours of bySite.values()) expect(colours.size).toBe(1);
  });

  it("marks each week with the favicon of the app that won it", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const }));
    const marks = [...html.matchAll(/class="wk-win visitors"[\s\S]{0,300}?src="([^"]+)"/g)].map((m) => m[1]);
    expect(marks).toHaveLength(2);
    expect(marks[0]).toContain("repo-icon");
  });

  it("marks the winner in both modes, so the axis reads the same either way", () => {
    const total = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect([...total.matchAll(/class="wk-win visitors"/g)]).toHaveLength(2);
  });

  it("draws impressions on the same scale as visitors, with one axis", () => {
    const imps = [
      { week: "2026-11-02", impressions: 710 },
      { week: "2026-11-09", impressions: 992 },
    ];
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, { data: DATA, mode: "total" as const, impressions: imps }),
    );
    expect(html).toContain("wk-imp-line");
    expect(html).not.toContain("wk-y imp");
    expect(css).toMatch(/\.wk-imp-line \{[^}]*stroke: var\(--pink\);/);
  });

  it("names which line is which, since one axis cannot tell them apart", () => {
    const imps = [{ week: "2026-11-02", impressions: 710 }];
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, { data: DATA, mode: "total" as const, impressions: imps }),
    );
    expect(html).toContain("Visitors");
    expect(html).toContain("Impressions</span>");
    expect(css).toMatch(/\.wk-legend \{/);
    const none = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(none).not.toContain("wk-legend");
  });

  it("marks the last week as unfinished, so a part week never reads as a drop", () => {
    const thisWeek = weekStart(new Date().toISOString().slice(0, 10));
    const lastWeek = new Date(`${thisWeek}T00:00:00Z`);
    lastWeek.setUTCDate(lastWeek.getUTCDate() - 7);
    const running: Analytics = {
      days: 7,
      sources: [
        {
          name: "ours",
          from: lastWeek.toISOString().slice(0, 10),
          to: thisWeek,
          sites: [
            {
              site: "northwind.example",
              stats: stats({ [lastWeek.toISOString().slice(0, 10)]: 40, [thisWeek]: 6 }),
            },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: running, mode: "total" as const }));
    expect(html).toContain("wk-partial");
    expect(html).toContain("this week so far");
    expect(css).toMatch(/\.wk-partial \{/);
  });

  it("marks no part week when the newest week is already behind us", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(html).not.toContain("wk-partial");
  });

  it("lets the bigger of the two series set the one axis, so neither runs off it", () => {
    const imps = [
      { week: "2026-11-02", impressions: 710 },
      { week: "2026-11-09", impressions: 992 },
    ];
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, { data: DATA, mode: "total" as const, impressions: imps }),
    );
    const ys = [...html.matchAll(/<span class="wk-y"[^>]*>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(ys).toEqual(["1,000", "500", "0"]);
  });

  it("ends the impressions line at the last week Google has counted, not at zero", () => {
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, {
        data: DATA,
        mode: "total" as const,
        impressions: [{ week: "2026-11-02", impressions: 710 }],
      }),
    );
    expect([...html.matchAll(/wk-dot-pt-box imp/g)]).toHaveLength(1);
    expect(html).not.toContain("<strong>0</strong> impressions");
    expect(html).toMatch(/wk-imp-line" d="M0 [\d.]+ L360 /);
  });

  it("stacks impressions that belong to no site, like the YouTube channel, so the pieces reach the total", () => {
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, {
        data: DATA,
        mode: "breakdown" as const,
        impressions: [{ week: "2026-11-02", impressions: 900, bySite: { "beacon.example": 100, youtube: 800 } }],
      }),
    );
    expect(html).toContain("<strong>800</strong> impressions");
    expect(html).toContain("beacon.example led impressions");
  });

  it("draws no impressions line when there are none, and none in breakdown", () => {
    const none = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(none).not.toContain("wk-imp-line");
    const bars = renderToStaticMarkup(
      createElement(WeeklyChart, {
        data: DATA,
        mode: "breakdown" as const,
        impressions: [{ week: "2026-11-02", impressions: 710 }],
      }),
    );
    expect(bars).not.toContain("wk-imp-line");
  });

  it("pairs a visitors bar with an impressions bar in each week", () => {
    const imps = [
      { week: "2026-11-02", impressions: 710, bySite: { "beacon.example": 500, "northwind.example": 210 } },
      { week: "2026-11-09", impressions: 992, bySite: { "beacon.example": 992, "northwind.example": 0 } },
    ];
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const, impressions: imps }),
    );
    expect([...html.matchAll(/class="wk-stack visitors"/g)]).toHaveLength(2);
    expect([...html.matchAll(/class="wk-stack imp"/g)]).toHaveLength(2);
    expect(html).toContain("beacon.example");
    expect(html).toContain("impressions");
  });

  it("marks the visitors leader and the impressions leader of each week", () => {
    const imps = [
      { week: "2026-11-02", impressions: 710, bySite: { "beacon.example": 700, "northwind.example": 10 } },
      { week: "2026-11-09", impressions: 992, bySite: { "beacon.example": 992, "northwind.example": 0 } },
    ];
    const html = renderToStaticMarkup(
      createElement(WeeklyChart, { data: DATA, mode: "breakdown" as const, impressions: imps }),
    );
    expect([...html.matchAll(/class="wk-win visitors"/g)]).toHaveLength(2);
    expect([...html.matchAll(/class="wk-win imp"/g)]).toHaveLength(2);
    expect(css).not.toMatch(/\.wk-win\.imp \{/);
  });

  it("scales the y axis to a round number above the biggest week", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    const ys = [...html.matchAll(/<span class="wk-y"[^>]*>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(ys).toEqual(["20", "10", "0"]);
  });

  it("gives each tick an equal share of the width, so they spread evenly", () => {
    const html = renderToStaticMarkup(createElement(WeeklyChart, { data: DATA, mode: "total" as const }));
    expect(html).toMatch(/class="wk-tick"[^>]*style="[^"]*width:50%/);
  });

  it("styles the chart, its two modes and the axis", () => {
    expect(css).toMatch(/\.wk-ys \{/);
    expect(css).toMatch(/\.wk-dot-pt \{/);
    expect(css).toMatch(/\.wk-tick \{[^}]*min-width: 0;/);
    expect(css).toMatch(/\.wk-axis \{/);
    expect(css).toMatch(/\.wk-chart \{/);
    expect(css).toMatch(/\.wk-line \{/);
    expect(css).toMatch(/\.wk-bar \{/);
  });
});

describe("the weekly chart's tooltip motion (collector#141)", () => {
  const src = readFileSync(path.join(process.cwd(), "components", "analytics.tsx"), "utf8");

  it("grows each tip in from scale 0.97 on the tooltip duration, out of its bar", () => {
    expect(css).toMatch(
      /\.wk-tip \{[^}]*scale: 0\.97;[^}]*transform-origin: bottom center;[^}]*transition:\s*opacity var\(--duration-tip\) var\(--ease-out\),\s*scale var\(--duration-tip\) var\(--ease-out\);/s,
    );
    expect(hoverMedia).toMatch(/\.wk-dot-pt-box:hover \.wk-tip \{[^}]*scale: 1;/);
    expect(hoverMedia).toMatch(/\.wk-bar-box:hover \.wk-tip \{[^}]*scale: 1;/);
  });

  it("anchors the edge tips to the side they open on", () => {
    expect(css).toMatch(/\.wk-week:first-child \.wk-tip \{[^}]*transform-origin: bottom left;/);
    expect(css).toMatch(/\.wk-week:last-child \.wk-tip \{[^}]*transform-origin: bottom right;/);
    expect(css).toMatch(/\.wk-dot-pt-box:first-of-type \.wk-tip \{[^}]*transform-origin: bottom left;/);
    expect(css).toMatch(/\.wk-dot-pt-box:last-of-type \.wk-tip \{[^}]*transform-origin: bottom right;/);
  });

  it("swaps tips with no fade while scrubbing nearby bars", () => {
    expect(css).toMatch(/\.wk-chart\[data-warm\] \.wk-tip \{[^}]*transition: none;/);
    expect(src).toMatch(/import \{ tipWarm \} from "@\/lib\/flow";/);
    expect(src).toMatch(/data-warm=\{warm \|\| undefined\}/);
    expect(src).toMatch(/setWarm\(tipWarm\(performance\.now\(\), left\.current\)\)/);
    expect(src).toMatch(/left\.current = performance\.now\(\);/);
  });
});
