import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Blocker, Hold, Row } from "@/lib/server/board";
import type { CardSource } from "@/lib/server/card-source";
import type { Reason } from "@/lib/server/text";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-poll-sources-"));
const CONFIG = path.join(dir, "config.json");
process.env.COLLECTOR_CONFIG = CONFIG;

const asked = { reasons: [] as string[][], blockers: [] as string[][], holds: [] as string[][] };

const boardRow = (number: number, lane: string): Row => ({
  repo: "collector",
  number,
  title: `Board ${number}`,
  url: `https://github.com/example-org/collector/issues/${number}`,
  lane,
  priority: "P1",
  created: "2026-12-01T00:00:00Z",
  labels: [lane, "P1", "bug"],
});

const storeRow = (number: number): Row => ({
  repo: "dividend-solo",
  number,
  title: `Store ${number}`,
  url: `#/card/example-org/dividend-solo/${number}`,
  lane: "agent-in-progress",
  priority: null,
  created: "2026-12-02T00:00:00Z",
  labels: ["kind:shell"],
});

const hold: Hold = {
  from: "2026-12-09",
  why: "The owner chose tomorrow",
  to: "needs-info",
  time: "09:00",
  after: [],
};

const blockers: Blocker[] = [
  { ref: "collector#41", url: "https://github.com/example-org/collector/issues/41", open: true },
];

const board: Row[] = [boardRow(12, "needs-info"), boardRow(13, "blocked"), boardRow(14, "needs-info")];

function fakeSource(
  rows: Row[],
  answer: { reason: Reason | null; blockers: Blocker[]; hold: Hold | null },
): CardSource {
  const mine = new Set(rows.map((r) => r.url));
  const own = (all: Row[]) => all.filter((r) => mine.has(r.url));
  return {
    rows: async () => rows,
    holds: (all) => {
      const want = own(all);
      asked.holds.push(want.map((r) => r.url));
      return new Map(want.map((r) => [r.url, answer.hold]));
    },
    reasons: async (all) => {
      const want = own(all);
      asked.reasons.push(want.map((r) => r.url));
      return new Map(want.map((r) => [r.url, answer.reason]));
    },
    blockers: async (all) => {
      const want = own(all);
      asked.blockers.push(want.map((r) => r.url));
      return new Map(want.map((r) => [r.url, answer.blockers]));
    },
  };
}

const reason: Reason = {
  text: "I need your call on the copy.",
  url: "https://github.com/example-org/collector/issues/14",
  at: "2026-12-01T00:00:00Z",
};

const github = fakeSource(board, { reason, blockers, hold });
const store = fakeSource([storeRow(317)], { reason: null, blockers: [], hold: null });

beforeAll(() => {
  fs.writeFileSync(
    CONFIG,
    JSON.stringify({
      statuses: { waiting: ["needs-info"], working: ["agent-in-progress"], done: ["closed"] },
      board: {
        lanes: { "needs-info": null, blocked: null, "agent-in-progress": null },
        priorities: { P0: "P0", P1: "P1", P2: "P2" },
      },
      tickets: { all: ["needs-info", "blocked", "agent-in-progress"], count: ["needs-info"] },
    }),
  );
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const shownReason = (view: { tickets: { tickets: { number: number; reason?: Reason | null }[] } }) =>
  view.tickets.tickets.find((t) => t.number === 14)?.reason ?? null;

describe("the poll path takes a list of sources", () => {
  it("merges the rows of every source, with each card's own reason, hold and blockers", async () => {
    const { pollSources, boardRows, view } = await import("@/lib/server/board");
    await pollSources([github, store], "test");
    const filled = () => shownReason(view()) && boardRows()?.find((r) => r.number === 13)?.blockers?.length;
    for (let tries = 0; tries < 100 && !filled(); tries++) await new Promise((r) => setTimeout(r, 10));

    expect(boardRows()?.map((r) => `${r.repo}#${r.number}`)).toEqual([
      "collector#12",
      "collector#13",
      "collector#14",
      "dividend-solo#317",
    ]);
    expect(view().tickets.tickets.map((t) => [t.repo, t.number, t.lane])).toEqual([
      ["collector", 12, "needs-info"],
      ["collector", 14, "needs-info"],
    ]);
    expect(view().work.cards.map((c) => [c.repo, c.number, c.lane])).toEqual([
      ["collector", 12, "needs-info"],
      ["collector", 13, "blocked"],
      ["collector", 14, "needs-info"],
      ["dividend-solo", 317, "agent-in-progress"],
    ]);

    const blocked = boardRows()?.find((r) => r.number === 13);
    expect(blocked?.hold).toEqual(hold);
    expect(blocked?.blockers).toEqual(blockers);
    expect(asked.holds.flat()).toContain(storeRow(317).url);
    expect(asked.blockers.flat()).toEqual(["https://github.com/example-org/collector/issues/13"]);

    expect(asked.reasons.flat().sort()).toEqual([
      "https://github.com/example-org/collector/issues/12",
      "https://github.com/example-org/collector/issues/14",
    ]);
    expect(shownReason(view())).toEqual(reason);
  });

  it("reads the same cards on the next poll", async () => {
    const { pollSources, boardRows, view } = await import("@/lib/server/board");
    const rowsOf = () => (boardRows() || []).map((r) => [r.repo, r.number, r.lane, r.hold, r.blockers]);
    const before = JSON.stringify(rowsOf());
    await pollSources([github, store], "test");
    expect(JSON.stringify(rowsOf())).toBe(before);
    expect(view().work.cards).toHaveLength(4);
  });
});
