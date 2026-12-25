import { describe, expect, it } from "vitest";
import type { ChannelDay, ChannelReport } from "@/lib/channels";
import { impressionWeeks, quarterRange } from "@/lib/server/impressions";

const report = (days: Partial<ChannelDay>[]): ChannelReport => ({
  from: "2026-11-02",
  to: "2026-11-12",
  days: days.map((d) => ({
    source: "google",
    site: "beacon.example",
    day: "2026-11-02",
    impressions: 1,
    clicks: 0,
    ...d,
  })),
  visitors: [],
  pages: [],
  referrers: [],
  terms: [],
  errors: [],
});

describe("the weekly impressions read", () => {
  it("asks from a Monday, so the first week is whole", () => {
    expect(quarterRange("2026-12-25")).toEqual({ from: "2026-09-21", to: "2026-12-25" });
    expect(quarterRange("2026-12-21")).toEqual({ from: "2026-09-21", to: "2026-12-21" });
  });

  it("gathers days into Monday weeks, per site", () => {
    const read = impressionWeeks(
      report([
        { impressions: 500 },
        { day: "2026-11-08", site: "northwind.example", impressions: 210 },
        { day: "2026-11-09", impressions: 992 },
      ]),
    );
    expect(read.weeks).toEqual([
      { week: "2026-11-02", impressions: 710, bySite: { "beacon.example": 500, "northwind.example": 210 } },
      { week: "2026-11-09", impressions: 992, bySite: { "beacon.example": 992 } },
    ]);
    expect(read.through).toBe("2026-11-09");
  });

  it("adds every source up, but never Google's AI answers a second time", () => {
    const read = impressionWeeks(
      report([
        { impressions: 100 },
        { source: "google-ai", impressions: 40 },
        { source: "bing", impressions: 7, day: "2026-11-03" },
        { source: "youtube", site: "youtube", impressions: 900, clicks: null },
      ]),
    );
    expect(read.weeks).toEqual([
      { week: "2026-11-02", impressions: 1007, bySite: { "beacon.example": 107, youtube: 900 } },
    ]);
  });

  it("measures growth only over days every source has, so a new source is not growth", () => {
    const read = impressionWeeks(
      report([
        { day: "2026-11-03" },
        { day: "2026-11-20" },
        { source: "bing", day: "2026-11-02" },
        { source: "bing", day: "2026-11-19" },
        { source: "youtube", site: "youtube", day: "2026-11-11" },
        { source: "youtube", site: "youtube", day: "2026-11-21" },
      ]),
    );
    expect(read).toMatchObject({ from: "2026-11-11", through: "2026-11-19" });
    expect(impressionWeeks(report([{ day: "2026-11-03" }])).from).toBe("2026-11-02");
  });

  it("answers nothing for nothing", () => {
    expect(impressionWeeks(report([]))).toEqual({ weeks: [], from: "2026-11-02", through: null });
  });
});
