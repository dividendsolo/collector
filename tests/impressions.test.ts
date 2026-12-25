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

  it("gathers Google's days into Monday weeks, per site", () => {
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

  it("never adds Google's AI answers a second time, nor another engine", () => {
    const read = impressionWeeks(
      report([
        { impressions: 100 },
        { source: "google-ai", impressions: 40 },
        { source: "bing", impressions: 7, day: "2026-11-11" },
      ]),
    );
    expect(read.weeks.map((w) => w.impressions)).toEqual([100]);
    expect(read.through).toBe("2026-11-02");
  });

  it("answers nothing for nothing", () => {
    expect(impressionWeeks(report([]))).toEqual({ weeks: [], from: "2026-11-02", through: null });
  });
});
