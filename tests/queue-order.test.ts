import { describe, expect, it } from "vitest";
import { foremanQueue, queuePosition } from "@/lib/queue";
import { workCards } from "@/lib/server/board";
import { storeRows } from "@/lib/server/card-store";

const card = (repo: string, number: number, lane: string, priority: string | null, since: string) => ({
  repo,
  number,
  lane,
  priority,
  created: "2026-11-01T00:00:00Z",
  since,
  title: `card ${repo}#${number}`,
  url: `https://github.com/acme/${repo}/issues/${number}`,
});

const products = ["alpha", "bravo", "charlie", "delta", "echo"];

const board = [
  card("alpha", 6, "changes-requested", "P1", "2026-12-01T00:00:00Z"),
  card("alpha", 5, "code-review", "P2", "2026-12-01T00:00:00Z"),
  card("bravo", 3, "ready-for-agent", "P0", "2026-12-06T00:00:00Z"),
  card("charlie", 9, "ready-for-agent", "P0", "2026-12-05T00:00:00Z"),
  card("delta", 4, "ready-for-agent", "P1", "2026-12-06T00:00:00Z"),
  card("echo", 8, "ready-for-agent", "P1", "2026-12-06T00:00:00Z"),
  card("xray", 1, "ready-for-agent", "P1", "2026-12-06T00:00:00Z"),
  card("yankee", 7, "ready-for-agent", "P1", "2026-12-06T00:00:00Z"),
  card("zulu", 2, "ready-for-agent", "P1", "2026-12-06T00:00:00Z"),
  card("alpha", 10, "ready-for-agent", null, "2026-12-01T00:00:00Z"),
  card("alpha", 4, "agent-in-progress", "P0", "2026-12-07T00:00:00Z"),
  card("delta", 2, "blocked", "P0", "2026-12-07T00:00:00Z"),
  card("delta", 3, "ready-to-merge", "P0", "2026-12-07T00:00:00Z"),
];

const order = (cards: typeof board, list: string[] = products) =>
  foremanQueue(cards, list).map((c) => `${c.repo}#${c.number}`);

const p1Builds = () => board.filter((c) => c.priority === "P1" && c.lane === "ready-for-agent");

describe("the foreman's queue", () => {
  it("puts a review first, then a kickback, then the builds", () => {
    expect(order(board).slice(0, 3)).toEqual(["alpha#5", "alpha#6", "charlie#9"]);
  });

  it("orders a whole mixed board position by position", () => {
    expect(order(board)).toEqual([
      "alpha#5",
      "alpha#6",
      "charlie#9",
      "bravo#3",
      "delta#4",
      "echo#8",
      "xray#1",
      "zulu#2",
      "yankee#7",
      "alpha#10",
    ]);
  });

  it("sorts P0 before P1 before P2 before none inside one stage", () => {
    const builds = board.filter((c) => c.lane === "ready-for-agent");
    expect(order(builds)).toEqual([
      "charlie#9",
      "bravo#3",
      "delta#4",
      "echo#8",
      "xray#1",
      "zulu#2",
      "yankee#7",
      "alpha#10",
    ]);
  });

  it("gives the same priority the longest wait first", () => {
    const early = p1Builds().map((c) => (c.repo === "yankee" ? { ...c, since: "2026-11-30T00:00:00Z" } : c));
    expect(order(early)).toEqual(["yankee#7", "delta#4", "echo#8", "xray#1", "zulu#2"]);
  });

  it("breaks a wait tie by the product order the page reads, then the card number", () => {
    expect(order(p1Builds())).toEqual(["delta#4", "echo#8", "xray#1", "zulu#2", "yankee#7"]);
  });

  it("reads a product the list names whole, and puts a repo it does not name after the ones it does", () => {
    expect(order(p1Builds(), ["acme/echo", "acme/delta"]).slice(0, 2)).toEqual(["echo#8", "delta#4"]);
    expect(order(p1Builds(), products).slice(2)).toEqual(["xray#1", "zulu#2", "yankee#7"]);
  });

  it("carries no product order of its own: with none set, a wait tie goes by the card number", () => {
    expect(order(p1Builds(), [])).toEqual(["xray#1", "zulu#2", "delta#4", "yankee#7", "echo#8"]);
  });

  it("does not depend on the order the board rows arrive in", () => {
    const shuffled = [board[5], board[0], board[9], board[2], board[7], board[1]];
    expect(order(shuffled)).toEqual(order([...shuffled].reverse()));
  });

  it("counts only cards the foreman picks up: not one in progress, blocked or merging", () => {
    const queued = order(board);
    expect(queued).not.toContain("alpha#4");
    expect(queued).not.toContain("delta#2");
    expect(queued).not.toContain("delta#3");
  });

  it("finds a card's position from its repo, with or without the owner", () => {
    const ref = { repo: "charlie", number: 9 };
    expect(queuePosition(board, ref, products)).toBe(3);
    expect(queuePosition(board, { repo: "acme/charlie", number: 9 }, products)).toBe(3);
    expect(queuePosition(board, { repo: "delta", number: 2 }, products)).toBeNull();
  });

  it("keeps a card-store card at its creation-time place, the way the foreman takes it", () => {
    const stored = (number: number, createdAt: string, updatedAt: string) => ({
      repo: "acme/alpha",
      number,
      title: `card ${number}`,
      body: "",
      status: "ready-for-agent",
      priority: "P1",
      createdAt,
      updatedAt,
      labels: [],
      blockedBy: [],
    });
    const lanes = { lanes: { "ready-for-agent": null }, priorities: { P1: "P1" } };
    const rows = storeRows(
      [
        stored(617, "2026-11-20T00:00:00Z", "2026-12-07T00:00:00Z"),
        stored(613, "2026-11-25T00:00:00Z", "2026-11-26T00:00:00Z"),
      ] as never,
      lanes as never,
      new Set(["ready-for-agent"]),
      [],
    );
    expect(rows.find((r) => r.number === 617)?.since).toBe("2026-12-07T00:00:00Z");
    expect(order(rows as never)).toEqual(["alpha#617", "alpha#613"]);
    const work = workCards(rows, ["ready-for-agent"], []);
    expect(order(work as never)).toEqual(["alpha#617", "alpha#613"]);
  });
});
