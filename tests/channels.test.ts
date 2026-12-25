import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelDetail, ChannelsView, ChannelTable, shownRows } from "@/components/channels";
import {
  type ChannelReport,
  channelRows,
  channelSites,
  channelTotals,
  ringSlices,
  shareText,
  topKeys,
  topTerms,
  wholeWeeks,
} from "@/lib/channels";
import { joinReports, readChannelRange, readChannels } from "@/lib/server/channels";

const A = "beacon.example";
const B = "northwind.example";
const DAY = "2026-12-20";

const REPORT: ChannelReport = {
  from: "2026-12-01",
  to: "2026-12-25",
  days: [
    { source: "google", site: A, day: DAY, impressions: 800, clicks: 10 },
    { source: "google", site: B, day: "2026-12-23", impressions: 200, clicks: 5 },
    { source: "google-ai", site: A, day: DAY, impressions: 100, clicks: 4 },
    { source: "bing", site: A, day: DAY, impressions: 0, clicks: 0 },
    { source: "youtube", site: "youtube", day: DAY, impressions: 5000, clicks: null },
  ],
  visitors: [
    { site: A, channel: "google", visitors: 12 },
    { site: A, channel: "direct", visitors: 60 },
    { site: B, channel: "ai", visitors: 8 },
  ],
  pages: [
    { site: A, channel: "google", key: "/a", visitors: 3 },
    { site: B, channel: "google", key: "/b", visitors: 9 },
    { site: B, channel: "ai", key: "/c", visitors: 8 },
  ],
  referrers: [{ site: B, channel: "ai", key: "chatgpt.com", visitors: 8 }],
  terms: [
    { site: A, key: "low", impressions: 5, clicks: 1, position: 2 },
    { site: B, key: "high", impressions: 50, clicks: 0, position: null },
  ],
  errors: [],
};

const row = (site: string | null, id: string) => channelRows(REPORT, site).find((r) => r.id === id);
const view = (over: { site?: string | null; table?: boolean; direct?: boolean; report?: ChannelReport } = {}) =>
  renderToStaticMarkup(
    createElement(ChannelsView, { report: REPORT, site: null, table: false, direct: true, ...over }),
  );

afterEach(() => vi.unstubAllGlobals());

describe("the channel numbers", () => {
  it("takes the AI answers out of Google search, so the two add up to Google's total", () => {
    expect(row(null, "google")).toMatchObject({ impressions: 900, clicks: 11, visitors: 12 });
    expect(row(null, "google-ai")).toMatchObject({ impressions: 100, clicks: 4, visitors: null });
  });

  it("tells a measured zero from a thing nobody measured", () => {
    expect(row(null, "bing")).toMatchObject({ impressions: 0, clicks: 0, visitors: 0 });
    expect(row(B, "bing")?.impressions).toBeNull();
    expect(row(null, "ai")).toMatchObject({ impressions: null, clicks: null, visitors: 8 });
    expect(row(null, "x")?.impressions).toBeNull();
  });

  it("leaves YouTube's whole-channel count out of one site", () => {
    expect(row(null, "youtube")?.impressions).toBe(5000);
    expect(row(A, "youtube")?.impressions).toBeNull();
    const ids = shownRows(channelRows(REPORT, A), "impressions", A).map((r) => r.id);
    expect(ids).toEqual(["google", "google-ai", "bing", "x"]);
  });

  it("works the click-through out only from channels whose clicks are known", () => {
    const totals = channelTotals(channelRows(REPORT, null));
    expect(totals).toEqual({ impressions: 6000, clicks: 15, seen: 1000, visitors: 80 });
  });

  it("writes shares to one decimal, and never rounds a little down to nothing", () => {
    expect([shareText(165, 1000), shareText(1, 5000), shareText(0, 50), shareText(1, 0)]).toEqual([
      "16.5%",
      "<0.1%",
      "0.0%",
      "–",
    ]);
  });

  it("lists sites by visitors, without the YouTube channel", () => {
    expect(channelSites(REPORT)).toEqual([A, B]);
  });

  it("ranks a channel's pages and searches, for one site or all", () => {
    expect(topKeys(REPORT.pages, "google", null).map((r) => r.key)).toEqual(["/b", "/a"]);
    expect(topKeys(REPORT.pages, "google", A).map((r) => r.key)).toEqual(["/a"]);
    expect(topTerms(REPORT, null).map((t) => t.key)).toEqual(["high", "low"]);
  });

  it("fills the ring once, in order, and draws no slice for nothing", () => {
    const slices = ringSlices(
      [
        { id: "google", value: 75 },
        { id: "bing", value: 0 },
        { id: "ai", value: 25 },
      ],
      1,
    );
    expect(slices).toEqual([
      { id: "google", start: 0.5, length: 74 },
      { id: "ai", start: 75.5, length: 24 },
    ]);
    expect(ringSlices([{ id: "x", value: 4 }], 1)).toEqual([{ id: "x", start: 0, length: 100 }]);
    expect(ringSlices([{ id: "x", value: 0 }], 1)).toEqual([]);
  });
});

describe("wholeWeeks, the only weeks a growth rate may use", () => {
  const weeks = ["2026-12-07", "2026-12-14", "2026-12-21"].map((week) => ({ week }));

  it("drops a week that began before the data, and one the data has not finished", () => {
    expect(wholeWeeks(weeks, "2026-12-08", "2026-12-20").map((w) => w.week)).toEqual(["2026-12-14"]);
    expect(wholeWeeks(weeks, "2026-12-07", "2026-12-19").map((w) => w.week)).toEqual(["2026-12-07"]);
    expect(wholeWeeks(weeks, "2026-12-07", "2026-12-27")).toHaveLength(3);
  });
});

describe("the channel panel", () => {
  it("draws a ring for impressions and one for visitors, each with its own total", () => {
    const html = view();
    expect(html).toContain("<strong>6,000</strong><span>impressions</span>");
    expect(html).toContain("<strong>80</strong><span>visitors</span>");
    expect(html).toContain('aria-label="80 visitors by channel: Direct / unknown 75.0%, Google search 15.0%');
  });

  it("says a channel is not collected, instead of showing zero", () => {
    expect(view().match(/not collected yet/g)).toHaveLength(1);
    const none = view({ report: { ...REPORT, days: REPORT.days.filter((d) => d.source !== "youtube") } });
    expect(none.match(/not collected yet/g)).toHaveLength(2);
  });

  it("hides direct visits from the ring and its total", () => {
    const html = view({ direct: false });
    expect(html).not.toContain("Direct / unknown");
    expect(html).toContain("<strong>20</strong><span>visitors</span>");
  });

  it("gives the exact numbers in the table", () => {
    const html = view({ table: true });
    expect(html).toContain("900");
    expect(html).toContain("1.2%");
    expect(html).toContain("4.0%");
    expect(html).toContain("1.5%");
    expect(html).not.toContain("ch-ring");
  });

  it("says how late Google is, and only when it is", () => {
    expect(view()).toContain("run to Dec 23");
    expect(view({ report: { ...REPORT, to: "2026-12-23" } })).not.toContain("run to");
  });

  it("opens a channel to its pages, with searches for Google and referrers for the rest", () => {
    const open = (id: "google" | "ai" | "direct" | "google-ai") =>
      renderToStaticMarkup(createElement(ChannelDetail, { report: REPORT, id, site: null, close: () => {} }));
    expect(open("google")).toContain("Google search</th>");
    expect(open("google")).not.toContain("Came from");
    expect(open("ai")).toContain("chatgpt.com");
    expect(open("direct")).not.toContain("Came from");
    expect(open("google-ai")).toContain("does not say which searches");
  });

  it("marks the picked channel in the table", () => {
    const html = renderToStaticMarkup(
      createElement(ChannelTable, { rows: channelRows(REPORT, null), picked: "bing", pick: () => {} }),
    );
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});

describe("reading the channels", () => {
  const source = { name: "ours", url: "https://a.example/", key: "T", sites: [A], tz: "UTC" };
  const range = { from: "2026-12-01", to: "2026-12-07" };

  it("keeps the configured sites and the YouTube channel, and nothing else", () => {
    const read = readChannels(REPORT, [A]);
    expect(read.days.map((d) => d.site)).toEqual([A, A, A, "youtube"]);
    expect(read.visitors.every((v) => v.site === A)).toBe(true);
    expect(read.terms).toHaveLength(1);
    expect(readChannels({ visitors: [{ site: A, channel: "new", visitors: 2 }] }, [A]).visitors[0].channel).toBe(
      "other",
    );
    expect(readChannels(null, [A]).days).toEqual([]);
  });

  it("asks one address with the token, and says what failed", async () => {
    const asked = vi.fn(async () => Response.json(REPORT));
    vi.stubGlobal("fetch", asked);
    expect((await readChannelRange(source, range, () => "t")).errors).toEqual([]);
    expect(asked.mock.calls[0]).toMatchObject([
      "https://a.example/api/channels?from=2026-12-01&to=2026-12-07",
      { headers: { Authorization: "Bearer t" } },
    ]);
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    expect((await readChannelRange(source, range, () => "t")).errors).toEqual(["ours: HTTP 404"]);
    expect((await readChannelRange(source, range, () => "")).errors[0]).toContain("no token");
  });

  it("joins sources into one report", () => {
    expect(joinReports([REPORT, { ...REPORT, errors: ["b: down"] }])).toMatchObject({
      from: "2026-12-01",
      errors: ["b: down"],
    });
    expect(joinReports([]).days).toEqual([]);
  });
});
