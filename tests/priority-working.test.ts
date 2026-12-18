import { describe, expect, it } from "vitest";
import { p0Rows, weekWaitRows } from "@/lib/priority";

const OLD = "2026-10-01T00:00:00Z";
const NOW = Date.parse("2026-12-04T00:00:00Z") / 1000;
const HELD = [
  "agent-in-progress",
  "verify-in-progress",
  "code-review",
  "changes-requested",
  "ready-to-merge",
  "merging",
];

const card = (number: number, lane: string, blockers: string[] = []) => ({
  repo: "beacon",
  number,
  lane,
  title: `beacon#${number}`,
  url: `https://github.com/example-org/beacon/issues/${number}`,
  created: OLD,
  blockers: blockers.map((ref) => ({ ref, url: "", open: true })),
});

describe("a card an agent works on now is not a priority task", () => {
  it.each(HELD)("leaves a stale card in %s out, since nothing waits on the owner", (lane) => {
    expect(weekWaitRows([card(739, lane)], NOW)).toEqual([]);
  });

  it("still lists a stale card that waits on the owner, or on no one", () => {
    const rows = weekWaitRows([card(1, "needs-info"), card(2, "ready-for-agent"), card(3, "needs-triage")], NOW);
    expect(rows.map((r) => r.card.number).sort()).toEqual([1, 3]);
  });

  it("leaves out a card blocked by a card an agent works on, since agents are moving the chain", () => {
    const rows = weekWaitRows([card(144, "blocked", ["beacon#739"]), card(739, "agent-in-progress")], NOW);
    expect(rows.map((r) => r.card.number)).toEqual([]);
  });

  it.each(HELD)("leaves a P0 card in %s out", (lane) => {
    expect(p0Rows([{ ...card(9, lane), priority: "P0" }])).toEqual([]);
  });

  it("still lists a P0 card no agent holds", () => {
    expect(p0Rows([{ ...card(9, "ready-for-agent"), priority: "P0" }])).toHaveLength(1);
  });
});
