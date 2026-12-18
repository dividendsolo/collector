import { describe, expect, it } from "vitest";
import { weekWaitRows } from "@/lib/priority";

const NOW = Date.parse("2026-12-14T19:30:00Z") / 1000;
const OLD = "2026-12-04T21:57:05Z";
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

describe("a blocked card whose chain ends at agent work is not a Priority task (the owner, 2026-12-14)", () => {
  it("leaves out collector#522 and #524 while collector#521 is in verify-in-progress", () => {
    const rows = weekWaitRows(
      [
        card("collector", 522, "blocked", ["collector#521"]),
        card("collector", 523, "blocked", ["collector#521"]),
        card("collector", 524, "blocked", ["collector#523"]),
        card("collector", 521, "verify-in-progress"),
      ],
      NOW,
    );
    expect(refs(rows)).toEqual([]);
  });

  it("leaves out a chain that ends at any status an agent moves", () => {
    for (const lane of [
      "ready-for-agent",
      "agent-in-progress",
      "verify-in-progress",
      "code-review",
      "changes-requested",
      "ready-to-merge",
      "merging",
    ]) {
      const rows = weekWaitRows(
        [card("collector", 600, "blocked", ["collector#601"]), card("collector", 601, lane)],
        NOW,
      );
      expect(refs(rows)).not.toContain("collector#600");
    }
  });

  it("keeps a chain that ends at a card that waits on the owner", () => {
    const rows = weekWaitRows(
      [
        card("collector", 532, "blocked", ["collector#530"]),
        card("collector", 530, "blocked", ["agent-stack#945"]),
        card("agent-stack", 945, "needs-info"),
      ],
      NOW,
    );
    expect(refs(rows)).toEqual(["collector#532", "collector#530", "agent-stack#945"]);
  });
});
