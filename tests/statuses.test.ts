import { describe, expect, it } from "vitest";
import {
  AGENT_STACK_STATUSES,
  CREW_CHECKED_LABEL,
  heldBackList,
  isAgentStack,
  STATUS_GROUPS,
  statusSets,
  waitingList,
  waitingOrder,
  waitingRank,
} from "@/lib/statuses";

const ticket = (id: string, lane: string, extra: Record<string, unknown> = {}) => ({
  id,
  lane,
  priority: null,
  created: "2026-10-01",
  ...extra,
});

describe("statusSets", () => {
  it("is the agent stack's own statuses when config.json sets nothing", () => {
    expect(statusSets({})).toEqual(AGENT_STACK_STATUSES);
    expect(statusSets()).toEqual({
      waiting: ["ready-for-human", "needs-manual-qa", "needs-info", "needs-triage"],
      working: ["agent-in-progress", "verify-in-progress"],
      done: ["closed"],
    });
    expect(isAgentStack(statusSets({}))).toBe(true);
  });

  it("takes the set the file names, and the agent stack's for the sets it does not", () => {
    const s = statusSets({ statuses: { waiting: ["blocked-on-me", "review-me"] } });
    expect(s.waiting).toEqual(["blocked-on-me", "review-me"]);
    expect(s.working).toEqual(AGENT_STACK_STATUSES.working);
    expect(s.done).toEqual(AGENT_STACK_STATUSES.done);
    expect(isAgentStack(s)).toBe(false);
    expect(isAgentStack(statusSets({ statuses: { done: ["shipped"] } }))).toBe(false);
  });

  it("keeps tickets.each as the waiting set, so a config that already set it changes not at all", () => {
    expect(statusSets({ tickets: { each: ["needs-info"] } }).waiting).toEqual(["needs-info"]);
    expect(statusSets({ tickets: { each: ["needs-info"] }, statuses: { waiting: ["blocked-on-me"] } }).waiting).toEqual(
      ["blocked-on-me"],
    );
    expect(statusSets({ statuses: { waiting: [] } }).waiting).toEqual([]);
  });

  it("sorts tickets.each by the agent stack's order, so the list matches main card for card", () => {
    const each = ["needs-triage", "my-own-lane", "needs-info", "needs-manual-qa", "ready-for-human"];
    const s = statusSets({ tickets: { each } });
    expect(s.waiting).toEqual(["ready-for-human", "needs-manual-qa", "needs-info", "needs-triage", "my-own-lane"]);
    const tickets = [
      ticket("#4", "needs-triage", { priority: "P1", labels: [CREW_CHECKED_LABEL] }),
      ticket("#3", "needs-info", { priority: "P1" }),
      ticket("#2", "needs-manual-qa", { priority: "P1" }),
      ticket("#1", "ready-for-human", { priority: "P1" }),
      ticket("#5", "my-own-lane", { priority: "P1" }),
    ];
    expect(waitingList(tickets, s.waiting).map((t) => t.id)).toEqual(["#4", "#1", "#2", "#3", "#5"]);
    expect(statusSets({ tickets: { each }, statuses: { waiting: ["needs-triage", "needs-info"] } }).waiting).toEqual([
      "needs-triage",
      "needs-info",
    ]);
  });

  it("ignores a set that is not a list of names", () => {
    expect(statusSets({ statuses: { waiting: "blocked-on-me" as never } }).waiting).toEqual(
      AGENT_STACK_STATUSES.waiting,
    );
    expect(statusSets({ statuses: { waiting: ["blocked-on-me", 3 as never] } }).waiting).toEqual(["blocked-on-me"]);
  });
});

describe("waitingList", () => {
  it("shows only the set's lanes, in the set's order", () => {
    const tickets = [
      ticket("a", "needs-triage", { priority: "P0" }),
      ticket("b", "review-me"),
      ticket("c", "ready-for-human"),
      ticket("d", "blocked-on-me", { priority: "P2" }),
      ticket("e", "blocked-on-me", { priority: "P1" }),
    ];
    expect(waitingList(tickets, ["blocked-on-me", "review-me"]).map((t) => t.id)).toEqual(["e", "d", "b"]);
    expect(waitingList(tickets, ["blocked-on-me", "review-me"]).map((t) => t.lane)).not.toContain("needs-triage");
  });

  it("sorts triage by priority, then every other card by priority, then the oldest Opened date", () => {
    const rows = [
      ticket("p1-triage", "needs-triage", { priority: "P1", labels: [CREW_CHECKED_LABEL] }),
      ticket("p2-human", "ready-for-human", { priority: "P2", since: "2026-10-03" }),
      ticket("p1-info", "needs-info", { priority: "P1", since: "2026-10-01" }),
      ticket("p1-human-new", "ready-for-human", { priority: "P1", since: "2026-10-20" }),
      ticket("p1-qa", "needs-manual-qa", { priority: "P1", since: "2026-10-05" }),
      ticket("p0-triage", "needs-triage", { priority: "P0", created: "2026-10-21" }),
    ];
    expect(waitingList(rows, AGENT_STACK_STATUSES.waiting).map((r) => r.id)).toEqual([
      "p0-triage",
      "p1-triage",
      "p1-human-new",
      "p1-qa",
      "p1-info",
      "p2-human",
    ]);
  });

  it("puts a P2 needs-triage card above a P0 card in any other status", () => {
    const rows = [
      ticket("p0-human", "ready-for-human", { priority: "P0" }),
      ticket("p2-triage", "needs-triage", { priority: "P2", labels: [CREW_CHECKED_LABEL] }),
    ];
    expect(waitingList(rows, AGENT_STACK_STATUSES.waiting).map((r) => r.id)).toEqual(["p2-triage", "p0-human"]);
  });

  it("leaves the list it was given alone", () => {
    const rows = [ticket("b", "review-me"), ticket("a", "blocked-on-me")];
    const before = rows.map((r) => r.id);
    waitingList(rows, ["blocked-on-me", "review-me"]);
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});

describe("waitingRank and waitingOrder", () => {
  it("ranks a lane the set does not name last, and a missing lane too", () => {
    expect(waitingRank(["blocked-on-me"], "blocked-on-me")).toBe(0);
    expect(waitingRank(["blocked-on-me"], "needs-info")).toBe(1);
    expect(waitingRank(["blocked-on-me"], null)).toBe(1);
  });
  it("is the comparator the list is sorted with", () => {
    const rows = [ticket("b", "review-me"), ticket("a", "blocked-on-me")];
    expect([...rows].sort(waitingOrder(["blocked-on-me", "review-me"])).map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("the Waiting on you order", () => {
  const each = ["ready-for-human", "needs-manual-qa", "needs-info", "needs-triage"];
  const card = (id: string, lane: string, since: string, priority: string | null = null, labels: string[] = []) => ({
    id,
    lane,
    priority,
    labels,
    created: "2026-10-01T00:00:00Z",
    since,
  });

  it("puts needs-triage first, then every other card by priority, then the oldest Opened date", () => {
    const rows = [
      { ...card("human-new", "ready-for-human", "2026-12-03T00:00:00Z", "P1"), created: "2026-12-02T00:00:00Z" },
      { ...card("info-old", "needs-info", "2026-11-17T00:00:00Z", "P3"), created: "2026-11-10T00:00:00Z" },
      card("triage", "needs-triage", "2026-12-04T00:00:00Z", null, [CREW_CHECKED_LABEL]),
      { ...card("human-old", "ready-for-human", "2026-11-20T00:00:00Z", "P2"), created: "2026-11-19T00:00:00Z" },
      { ...card("qa-mid", "needs-manual-qa", "2026-11-25T00:00:00Z", "P2"), created: "2026-11-24T00:00:00Z" },
    ];
    expect(waitingList(rows, each).map((r) => r.id)).toEqual([
      "triage",
      "human-new",
      "human-old",
      "qa-mid",
      "info-old",
    ]);
  });

  it("keeps P0 first inside needs-triage", () => {
    const rows = [
      card("t-old", "needs-triage", "2026-11-01T00:00:00Z", "P2", [CREW_CHECKED_LABEL]),
      card("t-p0", "needs-triage", "2026-12-04T00:00:00Z", "P0"),
    ];
    expect(waitingList(rows, each).map((r) => r.id)).toEqual(["t-p0", "t-old"]);
  });
});

describe("waitingList and the waiting crew", () => {
  it("leaves out a needs-triage card the crew has not read, and keeps it once crew-checked is on", () => {
    const row = { id: "a", lane: "needs-triage", priority: "P2", since: "2026-12-04T00:00:00Z" };
    expect(waitingList([row], AGENT_STACK_STATUSES.waiting)).toEqual([]);
    expect(waitingList([{ ...row, labels: [] }], AGENT_STACK_STATUSES.waiting)).toEqual([]);
    expect(
      waitingList([{ ...row, labels: [CREW_CHECKED_LABEL] }], AGENT_STACK_STATUSES.waiting).map((r) => r.id),
    ).toEqual(["a"]);
  });

  it("keeps a P0 needs-triage card whatever its labels, and leaves every other lane alone", () => {
    const rows = [
      { id: "p0", lane: "needs-triage", priority: "P0", labels: [], since: "2026-12-04T00:00:00Z" },
      { id: "unread", lane: "needs-triage", priority: "P2", labels: [], since: "2026-12-03T00:00:00Z" },
      { id: "info", lane: "needs-info", priority: "P2", labels: [], since: "2026-12-02T00:00:00Z" },
      { id: "human", lane: "ready-for-human", priority: "P2", labels: [], since: "2026-12-01T00:00:00Z" },
    ];
    expect(waitingList(rows, AGENT_STACK_STATUSES.waiting).map((r) => r.id)).toEqual(["p0", "human", "info"]);
  });

  it("lists exactly the held-back cards, in the waiting order", () => {
    const rows = [
      { id: "p1", lane: "needs-triage", priority: "P1", labels: [], since: "2026-12-03T00:00:00Z" },
      { id: "p2-old", lane: "needs-triage", priority: "P2", labels: [], since: "2026-12-01T00:00:00Z" },
      { id: "read", lane: "needs-triage", priority: "P2", labels: [CREW_CHECKED_LABEL], since: "2026-12-02T00:00:00Z" },
      { id: "p0", lane: "needs-triage", priority: "P0", labels: [], since: "2026-12-04T00:00:00Z" },
      { id: "info", lane: "needs-info", priority: "P2", labels: [], since: "2026-12-02T00:00:00Z" },
    ];
    expect(heldBackList(rows).map((r) => r.id)).toEqual(["p1", "p2-old"]);
    expect(heldBackList([])).toEqual([]);
  });

  it("leaves out a card the crew is checking, and shows it again once the label is off", () => {
    const rows = [
      { id: "a", lane: "needs-info", created: "2026-11-01", checking: true },
      { id: "b", lane: "needs-info", created: "2026-11-02" },
    ];
    expect(waitingList(rows, ["needs-info"]).map((r) => r.id)).toEqual(["b"]);
    expect(waitingList([{ ...rows[0], checking: false }, rows[1]], ["needs-info"]).map((r) => r.id)).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("the Card flow page's groups", () => {
  it("names the three sets in the order the page reads them", () => {
    expect(STATUS_GROUPS.map((g) => g.key)).toEqual(["waiting", "working", "done"]);
    expect(STATUS_GROUPS.every((g) => g.label && g.does)).toBe(true);
  });
});
