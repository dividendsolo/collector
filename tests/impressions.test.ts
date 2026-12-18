import { describe, expect, it } from "vitest";
import { IMPRESSIONS_SQL, impressionWeeks } from "@/lib/server/impressions";

describe("the weekly impressions read", () => {
  it("asks for whole weeks of the window, per site, summed, oldest first", () => {
    expect(IMPRESSIONS_SQL).toMatch(/date_trunc\('week', day\)/);
    expect(IMPRESSIONS_SQL).toMatch(/sum\(impressions\)/);
    expect(IMPRESSIONS_SQL).toMatch(/from gsc_rows/);
    expect(IMPRESSIONS_SQL).toMatch(/site/);
    expect(IMPRESSIONS_SQL).toMatch(/group by 1, 2/);
  });

  it("gathers each week's sites into one row, with its own total", () => {
    const rows = [
      { week: "2026-11-02T00:00:00.000Z", site: "beacon.example", impressions: "500" },
      { week: "2026-11-02T00:00:00.000Z", site: "northwind.example", impressions: "210" },
      { week: "2026-11-09T00:00:00.000Z", site: "beacon.example", impressions: "992" },
    ];
    expect(impressionWeeks(rows)).toEqual([
      { week: "2026-11-02", impressions: 710, bySite: { "beacon.example": 500, "northwind.example": 210 } },
      { week: "2026-11-09", impressions: 992, bySite: { "beacon.example": 992 } },
    ]);
  });

  it("drops a row with no week, and reads a missing count as zero", () => {
    expect(impressionWeeks([{ week: null, site: "a", impressions: "5" }])).toEqual([]);
    expect(impressionWeeks([{ week: "2026-11-02", site: "a", impressions: null }])).toEqual([
      { week: "2026-11-02", impressions: 0, bySite: { a: 0 } },
    ]);
  });

  it("answers nothing for nothing, so a failed read is an empty line, not a crash", () => {
    expect(impressionWeeks(undefined)).toEqual([]);
    expect(impressionWeeks([])).toEqual([]);
  });
});
