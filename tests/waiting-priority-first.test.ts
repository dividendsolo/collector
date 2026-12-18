import { describe, expect, it } from "vitest";
import { AGENT_STACK_STATUSES, waitingList } from "@/lib/statuses";

const row = (id: string, lane: string, priority: string, created: string, since: string) => ({
  id,
  lane,
  priority,
  created: `${created}T12:00:00Z`,
  since: `${since}T12:00:00Z`,
});

const board = [
  row("dividend-solo#355", "needs-info", "P1", "2026-11-17", "2026-11-17"),
  row("dividend-solo#317", "needs-info", "P2", "2026-11-16", "2026-11-17"),
  row("dividend-solo#326", "needs-info", "P2", "2026-11-16", "2026-11-17"),
  row("beacon#392", "ready-for-human", "P2", "2026-11-18", "2026-11-18"),
  row("beacon#338", "needs-info", "P2", "2026-11-16", "2026-11-18"),
  row("quarry#49", "ready-for-human", "P2", "2026-11-23", "2026-11-23"),
  row("pointy#59", "needs-info", "P2", "2026-11-18", "2026-11-24"),
  row("quarry#63", "needs-info", "P1", "2026-11-24", "2026-11-24"),
  row("agent-stack#515", "ready-for-human", "P2", "2026-11-24", "2026-11-24"),
  row("situation#1165", "needs-info", "P1", "2026-11-25", "2026-11-25"),
  row("situation#1158", "ready-for-human", "P2", "2026-11-25", "2026-11-25"),
];

const order = () => waitingList(board, AGENT_STACK_STATUSES.waiting);

describe("The owner's rule for Waiting on you: priority first, always", () => {
  it("puts every P1 above every P2", () => {
    const ps = order().map((r) => r.priority);
    expect(ps).toEqual([...ps].sort());
  });

  it("puts the oldest Opened date first inside each priority, so the ages only go down", () => {
    const rows = order();
    for (const p of ["P1", "P2"]) {
      const opened = rows.filter((r) => r.priority === p).map((r) => r.created);
      expect(opened).toEqual([...opened].sort());
    }
  });

  it("shows the screenshot board of 2026-12-07 in this order", () => {
    expect(order().map((r) => r.id)).toEqual([
      "dividend-solo#355",
      "quarry#63",
      "situation#1165",
      "dividend-solo#317",
      "dividend-solo#326",
      "beacon#338",
      "beacon#392",
      "pointy#59",
      "quarry#49",
      "agent-stack#515",
      "situation#1158",
    ]);
  });
});
