import { describe, expect, it } from "vitest";
import { weekWaitRows } from "@/lib/priority";

const NOW = Date.parse("2026-12-07T21:00:00Z") / 1000;
const OLD = "2026-11-16T00:00:00Z";
const card = (repo: string, number: number, lane: string, blockers: string[] = []) => ({
  repo,
  number,
  lane,
  created: OLD,
  title: `${repo} ${number}`,
  url: `https://github.com/example-org/${repo}/issues/${number}`,
  blockers: blockers.map((ref) => ({ ref, url: "", open: true })),
});
const refs = (rows: ReturnType<typeof weekWaitRows>) => rows.map((r) => `${r.card.repo}#${r.card.number}`);

describe("a card waiting on a scheduled card is not a Priority task (the owner, 2026-12-07)", () => {
  it("leaves out a blocked card whose chain ends at a scheduled card", () => {
    const rows = weekWaitRows(
      [
        card("pointy", 68, "blocked", ["collector#552"]),
        card("collector", 552, "scheduled"),
        card("pointy", 49, "ready-for-human"),
      ],
      NOW,
    );
    expect(refs(rows)).toEqual(["pointy#49"]);
  });

  it("leaves out a card two links away from a scheduled card", () => {
    const rows = weekWaitRows(
      [
        card("pointy", 69, "blocked", ["pointy#68"]),
        card("pointy", 68, "blocked", ["collector#552"]),
        card("collector", 552, "scheduled"),
      ],
      NOW,
    );
    expect(rows).toEqual([]);
  });

  it("keeps a blocked card whose chain ends at a card nobody scheduled", () => {
    const rows = weekWaitRows(
      [card("pointy", 70, "blocked", ["collector#553"]), card("collector", 553, "needs-triage")],
      NOW,
    );
    expect(refs(rows)).toContain("pointy#70");
  });
});
