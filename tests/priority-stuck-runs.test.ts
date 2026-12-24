import { describe, expect, it } from "vitest";
import { weekWaitRows } from "@/lib/priority";
import type { CardRun } from "@/lib/runs";

const now = Date.parse("2026-12-13T18:00:00Z") / 1000;
const daysAgo = (d: number) => new Date((now - d * 86_400) * 1000).toISOString();

const runAgo = (days: number, failed = false, role = "build"): CardRun => ({ at: now - days * 86_400, role, failed });

const card = (number: number, lane: string, run?: CardRun | null, days = 10) => ({
  repo: "collector",
  number,
  title: `card ${number}`,
  url: `https://github.com/example-org/collector/issues/${number}`,
  lane,
  created: daysAgo(days),
  since: daysAgo(days),
  ...(run === undefined ? {} : { run }),
});

const row = (lane: string, run?: CardRun | null) => weekWaitRows([card(1, lane, run)], now)[0];

describe("a card waiting its turn in the foreman's queue (collector#626)", () => {
  it("never has a Priority task row, whatever has run on it", () => {
    const runs: (CardRun | null | undefined)[] = [
      undefined,
      null,
      runAgo(3),
      runAgo(1.2),
      runAgo(2 / 24),
      runAgo(2 / 24, true),
      runAgo(40, true),
    ];
    for (const run of runs) {
      expect(weekWaitRows([card(1, "ready-for-agent", run)], now)).toEqual([]);
    }
  });

  it("hides the queue card seen for 8 days while a card that waits on the owner keeps its row", () => {
    const rows = weekWaitRows(
      [card(1001, "ready-for-agent", null), card(1002, "needs-info", null), card(1385, "ready-for-agent")],
      now,
    );
    expect(rows.map((r) => `${r.card.repo}#${r.card.number}`)).toEqual(["collector#1002"]);
  });
});

describe("an agent card more than a week old (collector#600)", () => {
  it("is not a Priority task while a run moved it in the last day", () => {
    expect(weekWaitRows([card(1, "code-review", runAgo(2 / 24))], now)).toEqual([]);
  });

  it("never has a row while a build or a verify run holds it, whatever has run on it", () => {
    for (const lane of ["agent-in-progress", "verify-in-progress"]) {
      for (const run of [undefined, null, runAgo(3), runAgo(2 / 24, true)]) {
        expect(weekWaitRows([card(1, lane, run)], now)).toEqual([]);
      }
    }
  });

  it("says how long nothing has run on it", () => {
    expect(row("code-review", runAgo(3))).toMatchObject({
      text: "collector#1 code-review, no run in 3 days",
      lane: "code-review",
    });
    expect(row("code-review", runAgo(1.2))?.text).toBe("collector#1 code-review, no run in 1 day");
  });

  it("says when its newest run failed, even when that run is recent", () => {
    expect(row("changes-requested", runAgo(2 / 24, true))).toMatchObject({
      text: "collector#1 changes-requested, last build failed",
      level: "error",
    });
    expect(row("code-review", { at: now - 3600, role: "review", failed: true })?.text).toBe(
      "collector#1 code-review, last review failed",
    );
  });

  it("keeps a card in an agent status that no run has ever worked", () => {
    expect(row("changes-requested", null)).toMatchObject({
      text: "collector#1 changes-requested, no run on record",
    });
    expect(row("code-review", null)).toMatchObject({
      text: "collector#1 code-review, no run on record",
    });
  });

  it("keeps an agent card out until the run read answers, as it did before this rule", () => {
    for (const lane of ["agent-in-progress", "code-review", "changes-requested"]) {
      expect(row(lane)).toBeUndefined();
    }
  });

  it("keeps a card that waits on the owner, whatever has run on it", () => {
    for (const lane of ["needs-info", "needs-triage", "ready-for-human", "needs-manual-qa", "blocked"]) {
      expect(row(lane, runAgo(2 / 24))?.text).toContain("10 days on the board");
      expect(row(lane, null)?.text).toContain("10 days on the board");
    }
  });

  it("keeps a status the foreman moves by itself out of the panel", () => {
    for (const lane of ["verify-in-progress", "ready-to-merge", "merging"]) {
      expect(weekWaitRows([card(1, lane, null)], now)).toEqual([]);
    }
  });

  it("draws a stuck card first, the longest on the board first", () => {
    const rows = weekWaitRows([card(2, "code-review", runAgo(5), 12), card(3, "code-review", runAgo(2), 9)], now);
    expect(rows.map((r) => r.card.number)).toEqual([2, 3]);
    expect(rows.map((r) => r.queue)).toEqual([1, 2]);
  });
});
