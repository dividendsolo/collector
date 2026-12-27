import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOLLOW_UP_DAYS, type FollowUpProposal, followUpRows, type PriorityRow, priorityRows } from "@/lib/priority";
import { proposalRowId } from "@/lib/proposals";

const at = (day: string) => Date.parse(`${day}T12:00:00Z`) / 1000;

const proposal = (over: Partial<FollowUpProposal> = {}): FollowUpProposal => ({
  id: "p1",
  client: "Ada Lovelace",
  status: "pending",
  sent_at: "2026-12-08",
  ...over,
});

const texts = (rows: PriorityRow[]) => rows.map((row) => row.text);

describe("a proposal sent with no answer", () => {
  it("asks for a follow-up in Priority tasks at four days, naming the client and the send day", () => {
    const [row] = followUpRows([proposal()], "2026-12-12");
    expect(row).toMatchObject({
      level: "warn",
      group: "money",
      text: "Follow up with Ada Lovelace: sent Dec 8",
      href: `#/proposals?to=${proposalRowId("p1")}`,
    });
    expect(FOLLOW_UP_DAYS).toBe(4);
  });

  it("says nothing while it is still fresh", () => {
    expect(followUpRows([proposal()], "2026-12-11")).toEqual([]);
    expect(followUpRows([proposal()], "2026-12-09")).toEqual([]);
  });

  it("says nothing once it is answered, whatever the day", () => {
    for (const status of ["approved", "rejected", "signed"] as const)
      expect(followUpRows([proposal({ status })], "2026-12-20")).toEqual([]);
  });

  it("says nothing for a draft, since a draft was never sent", () => {
    expect(followUpRows([proposal({ status: "draft", sent_at: null })], "2026-12-20")).toEqual([]);
  });

  it("puts the longest waiting first", () => {
    const rows = followUpRows(
      [
        proposal({ id: "new", client: "Grace Hopper", sent_at: "2026-12-14" }),
        proposal({ id: "old", client: "Ada Lovelace", sent_at: "2026-12-01" }),
      ],
      "2026-12-20",
    );
    expect(texts(rows as PriorityRow[])).toEqual([
      "Follow up with Ada Lovelace: sent Dec 1",
      "Follow up with Grace Hopper: sent Dec 14",
    ]);
  });

  it("has a row id on the Proposals page to reach", () => {
    expect(proposalRowId("0123-abc")).toBe("proposal-0123-abc");
    expect(readFileSync("components/proposals.tsx", "utf8")).toContain("id={proposalRowId(p.id)}");
  });
});

describe("a follow-up row in the Priority tasks panel", () => {
  const now = at("2026-12-12");
  const key = "proposal|p1|follow-up";

  it("sits in the panel with the rest, from the proposals the page already reads", () => {
    const { live } = priorityRows({ proposals: [proposal()], now });
    expect(texts(live)).toEqual(["Follow up with Ada Lovelace: sent Dec 8"]);
    expect(live[0].group).toBe("money");
    expect(live[0].ack?.key).toBe(key);
  });

  it("asks again four days after it is acknowledged", () => {
    const acked = (day: string) => {
      const { live, acknowledged } = priorityRows({
        proposals: [proposal()],
        acks: [key],
        ackTimes: { [key]: now * 1000 },
        now: at(day),
      });
      return { live: texts(live), acknowledged: texts(acknowledged) };
    };
    expect(acked("2026-12-12")).toEqual({
      live: [],
      acknowledged: ["Follow up with Ada Lovelace: sent Dec 8"],
    });
    expect(acked("2026-12-15")).toEqual({ live: [], acknowledged: [] });
    expect(acked("2026-12-16")).toEqual({ live: ["Follow up with Ada Lovelace: sent Dec 8"], acknowledged: [] });
  });

  it("leaves an ordinary acknowledgment alone, since it carries no time to come back", () => {
    const row = {
      level: "warn" as const,
      text: "a failed job",
      group: "jobs" as const,
      ack: { key: "job|1", next: null },
    };
    const later = priorityRows({
      warnings: [row],
      acks: ["job|1"],
      ackTimes: { "job|1": at("2026-11-01") * 1000 },
      now,
    });
    expect(later.live).toEqual([]);
  });
});
