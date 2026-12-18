import { describe, expect, it } from "vitest";
import { changeText, weeklyChange } from "@/components/analytics";

describe("weeklyChange: first dot to last full week, with the compound rate a week", () => {
  it("leaves out the week still in progress", () => {
    const c = weeklyChange([296, 283, 285, 297, 330, 448, 534, 418, 710, 992, 1271, 1338, 2016, 0], true);
    expect(c).toMatchObject({ from: 296, to: 2016, weeks: 12 });
    expect(c?.weekly).toBeCloseTo(0.173, 3);
  });

  it("keeps the last week when it is complete", () => {
    expect(weeklyChange([100, 200, 400], false)).toMatchObject({ from: 100, to: 400, weeks: 2, weekly: 1 });
  });

  it("starts at the first week with data", () => {
    expect(weeklyChange([0, 0, 50, 100], false)).toMatchObject({ from: 50, to: 100, weeks: 1, weekly: 1 });
  });

  it("is null with fewer than two weeks of data", () => {
    expect(weeklyChange([0, 0, 40], false)).toBeNull();
    expect(weeklyChange([10, 20], true)).toBeNull();
    expect(weeklyChange([], false)).toBeNull();
  });

  it("reads as from, arrow, to and the rate a week", () => {
    expect(changeText({ from: 296, to: 2016, weeks: 12, weekly: 0.1733 })).toBe("296 → 2,016 · +581% · +17% a week");
    expect(changeText({ from: 400, to: 100, weeks: 2, weekly: -0.5 })).toBe("400 → 100 · −75% · −50% a week");
  });
});
