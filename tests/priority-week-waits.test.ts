import { describe, expect, it } from "vitest";
import { PRIORITY_GROUPS, priorityOrder, weekWaitRows } from "@/lib/priority";

const now = Date.parse("2026-12-04T17:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((now - d * 86_400) * 1000).toISOString();
const card = (number: number, lane: string, days: number, inLane = days) => ({
  repo: "pointy",
  number,
  title: `card ${number}`,
  url: `https://github.com/example-org/pointy/issues/${number}`,
  lane,
  priority: "P2",
  created: daysAgo(days),
  since: daysAgo(inLane),
});

describe("a card that has been on the board more than seven days", () => {
  it("is a Priority task even when it moved status lately, and says both counts", () => {
    const [row] = weekWaitRows([card(272, "ready-for-human", 32, 3)], now);
    expect(row).toMatchObject({ text: "pointy#272 ready-for-human, 32 days on the board" });
  });

  it("is a Priority task, one row per card, the longest on the board first", () => {
    const rows = weekWaitRows(
      [card(1, "blocked", 10), card(2, "needs-info", 17), card(3, "ready-for-human", 8), card(4, "blocked", 6)],
      now,
    );
    expect(rows.map((r) => r.card.number)).toEqual([2, 1, 3, 4]);
    expect(rows[0]).toMatchObject({
      level: "error",
      group: "stale",
      text: "pointy#2 needs-info, 17 days on the board",
    });
  });

  it("leaves a scheduled card out, since it waits for its date on purpose", () => {
    expect(weekWaitRows([card(5, "scheduled", 29)], now)).toEqual([]);
  });

  it("sits below failed jobs and money warnings, above the briefs", () => {
    expect(PRIORITY_GROUPS.indexOf("stale")).toBe(PRIORITY_GROUPS.indexOf("money") + 1);
    const [first] = priorityOrder([
      ...weekWaitRows([card(6, "blocked", 9)], now),
      { group: "jobs" as const },
      { group: "briefs" as const },
    ]);
    expect(first.group).toBe("jobs");
  });
});
