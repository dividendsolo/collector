import { afterEach, describe, expect, it, vi } from "vitest";
import { analyticsRows } from "@/components/analytics";
import { channelRows, channelTotals, impressionWeeks } from "@/lib/channels";
import { readAnalytics, readSource, readStats, windowFor } from "@/lib/server/analytics";
import { badConfigValues, unknownConfigKeys } from "@/lib/server/config";

const source = {
  name: "ours",
  url: "https://analytics.example.com/",
  key: "ANALYTICS_TOKEN",
  sites: ["example.com", "b.example.com"],
  tz: "America/New_York",
};
const now = new Date("2026-11-29T03:30:00Z");

afterEach(() => vi.unstubAllGlobals());

describe("windowFor", () => {
  it("ends the window on today in the source's time zone, not in UTC", () => {
    expect(windowFor(7, "America/New_York", now)).toEqual({ from: "2026-11-22", to: "2026-11-28" });
    expect(windowFor(28, "UTC", now)).toEqual({ from: "2026-11-02", to: "2026-11-29" });
  });
});

describe("the three-month window", () => {
  it("starts on a Monday, so the weekly chart and the channels cover the same days", () => {
    const from = (day: string) => windowFor(91, "UTC", new Date(`${day}T12:00:00Z`)).from;
    expect(from("2026-12-25")).toBe("2026-09-28");
    expect(from("2026-12-27")).toBe("2026-09-28");
    expect(from("2026-12-28")).toBe("2026-10-05");
  });

  it("gives the top line and the channels one read, so their totals are the same number", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      asked.push(`${url.pathname} ${url.searchParams.get("from")}`);
      const day = (source: string, impressions: number, clicks: number | null, site = "example.com") => ({
        source,
        site,
        day: "2026-10-01",
        impressions,
        clicks,
      });
      return Response.json(
        url.pathname === "/api/channels"
          ? {
              days: [
                day("google", 100, 3),
                day("google-ai", 20, 1),
                day("bing", 7, 0),
                day("youtube", 500, null, "youtube"),
              ],
            }
          : {},
      );
    });
    const read = await readAnalytics([source], 91, new Date("2026-12-25T12:00:00Z"), () => "t");
    expect(new Set(asked.map((a) => a.split(" ")[1]))).toEqual(new Set(["2026-09-28"]));
    if (!read.channels) throw new Error("no channels");
    const top = impressionWeeks(read.channels).weeks.reduce((sum, w) => sum + w.impressions, 0);
    expect(top).toBe(607);
    expect(channelTotals(channelRows(read.channels, null)).impressions).toBe(top);
  });
});

describe("readStats", () => {
  it("zero-fills the quiet days, sums the goals and names the imported days", () => {
    const s = readStats(
      {
        totals: { visitors: 5, pageviews: 9 },
        bots: { visitors: 1, pageviews: 2 },
        days: [
          { day: "2026-11-01", visitors: 3, pageviews: 4, imported: true },
          { day: "2026-11-03", visitors: 2, pageviews: 5, imported: false },
        ],
        pages: [{ key: "/", visitors: 5, pageviews: 9 }],
        referrers: [{ key: "datafast.example", visitors: 2, pageviews: null }],
        goals: [
          { name: "signup", count: 3, visitors: 2, days: [] },
          { name: "buy", count: 1, visitors: 1, days: [] },
        ],
      },
      "2026-11-01",
      "2026-11-03",
    );
    expect(s.daily).toEqual([
      { day: "2026-11-01", visitors: 3, pageviews: 4 },
      { day: "2026-11-02", visitors: 0, pageviews: 0 },
      { day: "2026-11-03", visitors: 2, pageviews: 5 },
    ]);
    expect(s.goals_total).toBe(4);
    expect(s.imported).toEqual(["2026-11-01"]);
    expect(s.referrers[0].pageviews).toBeNull();
    expect(s.countries).toEqual([]);
  });
});

describe("readStats revenue", () => {
  it("keeps every currency's net, payments, gross, refunded, paid and refunds", () => {
    const s = readStats(
      {
        revenue: {
          amounts: [
            { currency: "usd", amount: 0, payments: 2, gross: 9900, refunded: 9900, paid: 1, refunds: 1 },
            { currency: "eur", amount: 1250, payments: 1, gross: 1250, refunded: 0, paid: 1, refunds: 0 },
          ],
        },
      },
      "2026-11-22",
      "2026-11-28",
    );
    expect(s.revenue?.amounts).toEqual([
      { currency: "usd", amount: 0, payments: 2, gross: 9900, refunded: 9900, paid: 1, refunds: 1 },
      { currency: "eur", amount: 1250, payments: 1, gross: 1250, refunded: 0, paid: 1, refunds: 0 },
    ]);
  });

  it("reads no revenue key as not wired up, and an empty list as no payments", () => {
    expect(readStats({}, "2026-11-22", "2026-11-28").revenue).toBeUndefined();
    expect(readStats({ revenue: { amounts: [] } }, "2026-11-22", "2026-11-28").revenue).toEqual({ amounts: [] });
  });
});

describe("readStats funnels", () => {
  const funnel = {
    site: "example.com",
    funnel: "Landing to paid",
    totals: { entered: 36, completed: 2, conversion: 5.6 },
    steps: [
      { name: "Landing page", kind: "page", value: "/", visitors: 36, conversion: 100, dropoff: 0 },
      { name: "Paid", kind: "payment", value: null, visitors: 0, conversion: 0, dropoff: 100 },
    ],
  };

  it("reads every funnel and its steps as the analytics service answers them", () => {
    expect(readStats({ funnels: [funnel] }, "2026-11-22", "2026-11-28").funnels).toEqual([funnel]);
  });

  it("reads no funnel from a service that answers none, and keeps a null conversion and drop-off", () => {
    expect(readStats({}, "2026-11-22", "2026-11-28").funnels).toEqual([]);
    const [one] = readStats(
      {
        funnels: [
          {
            funnel: "Empty",
            totals: { entered: 0, completed: 0, conversion: null },
            steps: [{ name: "A", kind: "goal", value: "signup", visitors: 0, conversion: 0, dropoff: null }],
          },
        ],
      },
      "2026-11-22",
      "2026-11-28",
    ).funnels;
    expect(one.totals.conversion).toBeNull();
    expect(one.steps[0]).toEqual({
      name: "A",
      kind: "goal",
      value: "signup",
      visitors: 0,
      conversion: 0,
      dropoff: null,
    });
  });
});

describe("readSource", () => {
  it("asks /api/stats for each site with the bearer token and the window", async () => {
    const urls: string[] = [];
    const auth: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      urls.push(url);
      auth.push((init.headers as Record<string, string>).Authorization);
      if (url.includes("site=b.example.com")) return new Response("{}", { status: 401, statusText: "Unauthorized" });
      return Response.json({ ok: true, totals: { visitors: 7, pageviews: 11 }, days: [] });
    });
    const r = await readSource(source, 7, now, () => "t0ken");
    expect(urls[0]).toBe(
      "https://analytics.example.com/api/stats?site=example.com&from=2026-11-22&to=2026-11-28&limit=20",
    );
    expect(auth).toEqual(["Bearer t0ken", "Bearer t0ken"]);
    expect(r.sites[0].stats?.totals).toEqual({ visitors: 7, pageviews: 11 });
    expect(r.sites[0].stats?.daily).toHaveLength(7);
    expect(r.sites[1]).toEqual({ site: "b.example.com", error: "HTTP 401" });
  });

  it("reads nothing and names the key when the token is not set", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const r = await readSource(source, 28, now, () => "");
    expect(r.error).toBe("no token: set ANALYTICS_TOKEN in .env");
    expect(r.sites).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("analyticsRows", () => {
  it("lists every site of every source and keeps a source's error", () => {
    const { rows, errors } = analyticsRows({
      days: 7,
      sources: [
        { name: "a", from: "x", to: "y", sites: [{ site: "one.example.com", error: "HTTP 500" }] },
        { name: "b", from: "x", to: "y", error: "no token: set K in .env", sites: [] },
      ],
    });
    expect(rows.map((r) => r.id)).toEqual(["a|one.example.com"]);
    expect(errors).toEqual(["b: no token: set K in .env"]);
  });
});

describe("the sites are listed by total visitors", () => {
  const stats = (visitors: number) => ({
    totals: { visitors, pageviews: visitors * 2 },
    bots: { visitors: 0, pageviews: 0 },
    goals_total: 0,
    daily: [],
    pages: [],
    referrers: [],
    goals: [],
    countries: [],
    devices: [],
    browsers: [],
    imported: [],
    funnels: [],
  });

  it("puts the site with the most visitors first, across every source", () => {
    const { rows } = analyticsRows({
      days: 7,
      sources: [
        {
          name: "a",
          from: "x",
          to: "y",
          sites: [
            { site: "few.com", stats: stats(1) },
            { site: "most.com", stats: stats(69) },
          ],
        },
        { name: "b", from: "x", to: "y", sites: [{ site: "some.com", stats: stats(27) }] },
      ],
    });
    expect(rows.map((r) => r.site)).toEqual(["most.com", "some.com", "few.com"]);
  });

  it("breaks a tie A to Z, and puts a site that did not answer last", () => {
    const { rows } = analyticsRows({
      days: 7,
      sources: [
        {
          name: "a",
          from: "x",
          to: "y",
          sites: [
            { site: "down.com", error: "HTTP 500" },
            { site: "zed.com", stats: stats(27) },
            { site: "abe.com", stats: stats(27) },
          ],
        },
      ],
    });
    expect(rows.map((r) => r.site)).toEqual(["abe.com", "zed.com", "down.com"]);
  });
});

describe("the analytics config key", () => {
  it("is a known key, and a bad source is named", () => {
    expect(unknownConfigKeys({ analytics: [source] })).toEqual([]);
    expect(badConfigValues({ analytics: [source] })).toEqual([]);
    expect(
      badConfigValues({ analytics: [{ name: "x", url: "ftp://a", key: "", sites: "a.com", tz: "Mars/Base" }] }),
    ).toEqual([
      "analytics[0] (x).url is not an http or https address",
      "analytics[0] (x).key is not the name of a key in .env",
      "analytics[0] (x).sites is not a list of site names",
      'analytics[0] (x).tz "Mars/Base" is not a time zone',
    ]);
  });
});
