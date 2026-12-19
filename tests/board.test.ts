import { describe, expect, it } from "vitest";
import { diffBoard, isEmpty, laneSet, type Row, workCards } from "@/lib/server/board";
import {
  BOARD_QUERY,
  blockerQuery,
  blockersOf,
  looksLikeEmptyGlitch,
  parseBoard,
  reasonOf,
} from "@/lib/server/board-source";
import type { Board } from "@/lib/server/config";

const board: Board = {
  lanes: { "needs-info": "o1", "ready-for-agent": "o2", "verify-in-progress": null },
  priorities: { P0: "p0", P1: "p1", P2: "p2" },
  label_repos: ["acme/labels"],
};
const issue = (repo: string, number: number, labels: string[] = [], state = "OPEN") => ({
  number,
  title: `T${number}`,
  url: `https://github.com/acme/${repo}/issues/${number}`,
  createdAt: "2026-10-01T00:00:00Z",
  state,
  repository: { name: repo },
  labels: { nodes: labels.map((name) => ({ name })) },
});

describe("parseBoard", () => {
  const data = {
    rateLimit: { cost: 1, remaining: 4900, resetAt: "x" },
    search: {
      pageInfo: { hasNextPage: true, endCursor: "s1" },
      nodes: [
        issue("labels", 6, ["enhancement", "verify-in-progress", "P2", "P1"]),
        issue("labels", 7, ["enhancement"]),
        issue("labels", 8, ["needs-triage"], "CLOSED"),
        {},
      ],
    },
  };
  const page = parseBoard(data, board, laneSet(board, ["needs-triage"]));

  it("takes the lane and the top priority from the labels", () => {
    expect(page.rows.map((r) => [r.number, r.lane, r.priority])).toEqual([[6, "verify-in-progress", "P1"]]);
  });
  it("keeps the issue's labels and the paging state", () => {
    expect(page.rows[0].labels).toEqual(["enhancement", "verify-in-progress", "P2", "P1"]);
    expect(page.search).toEqual({ hasNextPage: true, endCursor: "s1" });
    expect(page.searchNodes).toBe(4);
    expect(page.cost?.cost).toBe(1);
  });
});

describe("BOARD_QUERY", () => {
  it("reads only the label search", () => {
    expect(BOARD_QUERY).toContain("search(query:$q");
    expect(BOARD_QUERY).toContain("rateLimit");
    expect(BOARD_QUERY).not.toContain("node(id");
  });
});

describe("diffBoard", () => {
  const row = (n: number, lane: string, extra: Partial<Row> = {}): Row => ({
    repo: "app",
    number: n,
    title: `T${n}`,
    url: `u${n}`,
    lane,
    priority: null,
    created: "",
    labels: [],
    ...extra,
  });
  it("sees moves, new and gone tickets, and edits", () => {
    const d = diffBoard(
      [row(1, "a"), row(2, "a"), row(3, "a")],
      [row(1, "b"), row(3, "a", { priority: "P0" }), row(4, "a")],
    );
    expect(d.moved.map((m) => [m.row.number, m.from, m.row.lane])).toEqual([[1, "a", "b"]]);
    expect(d.added.map((r) => r.number)).toEqual([4]);
    expect(d.removed.map((r) => r.number)).toEqual([2]);
    expect(d.changed.map((r) => r.number)).toEqual([3]);
  });
  it("is empty when nothing changed", () => {
    expect(isEmpty(diffBoard([row(1, "a")], [row(1, "a")]))).toBe(true);
  });
});

describe("reasonOf", () => {
  const comments = [
    { createdAt: "2026-10-01T00:00:00Z", url: "c1", body: "Started the build." },
    { createdAt: "2026-10-02T00:00:00Z", url: "c2", body: "## Note\nThe tests pass. I need your call on the copy." },
    { createdAt: "2026-10-03T00:00:00Z", url: "c3", body: "Later chatter." },
  ];
  it("takes the comment just before the lane label went on, and its strongest sentence", () => {
    const r = reasonOf(
      {
        comments: { nodes: comments },
        timelineItems: { nodes: [{ createdAt: "2026-10-02T01:00:00Z", label: { name: "needs-info" } }] },
      },
      "needs-info",
    );
    expect(r).toEqual({ text: "I need your call on the copy.", url: "c2", at: "2026-10-02T00:00:00Z" });
  });
  it("falls back to the newest comment that reads like a reason", () => {
    const r = reasonOf({ comments: { nodes: comments }, timelineItems: { nodes: [] } }, "needs-info");
    expect(r?.url).toBe("c2");
  });
});

describe("workCards", () => {
  const row = (n: number, lane: string): Row => ({
    repo: "app",
    number: n,
    title: `T${n}`,
    url: `https://github.com/acme/app/issues/${n}`,
    lane,
    priority: null,
    created: "2026-10-01T00:00:00Z",
    labels: [],
  });
  it("holds the `all` lanes, and leaves out the statuses that mean done (collector#53)", () => {
    const rows = [row(1, "agent-in-progress"), row(2, "closed"), row(3, "code-review"), row(4, "needs-triage")];
    expect(workCards(rows, ["agent-in-progress", "closed", "code-review"], ["closed"]).map((c) => c.number)).toEqual([
      1, 3,
    ]);
    expect(workCards(rows, ["agent-in-progress", "needs-triage"], ["needs-triage"]).map((c) => c.number)).toEqual([1]);
    expect(workCards(rows, ["agent-in-progress", "closed", "code-review"], []).map((c) => c.number)).toEqual([1, 2, 3]);
  });

  it("holds each card once when a board read returns it more than once (agent-stack#475 three times, 2026-11-25)", () => {
    const rows = [row(475, "scheduled"), row(1, "agent-in-progress"), row(475, "scheduled"), row(475, "scheduled")];
    expect(workCards(rows, ["agent-in-progress", "scheduled"], []).map((c) => c.number)).toEqual([475, 1]);
  });
});

describe("looksLikeEmptyGlitch", () => {
  const row = (repo: string): Row => ({
    repo,
    number: 1,
    title: "T",
    url: `https://github.com/acme/${repo}/issues/1`,
    lane: "needs-info",
    priority: null,
    created: "2026-10-01T00:00:00Z",
    labels: [],
  });
  it("an empty search right after a read with cards is the glitch", () => {
    expect(looksLikeEmptyGlitch({ searchNodes: 0 }, [row("labels")])).toBe(true);
  });
  it("a search that answers, or a first read, is real", () => {
    expect(looksLikeEmptyGlitch({ searchNodes: 5 }, [row("labels")])).toBe(false);
    expect(looksLikeEmptyGlitch({ searchNodes: 0 }, null)).toBe(false);
    expect(looksLikeEmptyGlitch({ searchNodes: 0 }, [])).toBe(false);
  });
});

describe("blockersOf", () => {
  const node = (n: number, state: string) => ({
    number: n,
    state,
    url: `https://github.com/acme/analytics/issues/${n}`,
    repository: { name: "analytics" },
  });
  it("names the open blockers of a blocked card", () => {
    const issue = { blockedBy: { nodes: [node(8, "OPEN"), node(5, "CLOSED")] } };
    expect(blockersOf(issue)).toEqual([
      { ref: "analytics#8", url: "https://github.com/acme/analytics/issues/8", open: true },
    ]);
  });
  it("names the closed ones when every blocker is closed (code not deployed yet)", () => {
    expect(blockersOf({ blockedBy: { nodes: [node(5, "CLOSED")] } }).map((b) => b.ref)).toEqual(["analytics#5"]);
  });
  it("is empty for an issue with no blockers", () => {
    expect(blockersOf({ blockedBy: { nodes: [] } })).toEqual([]);
    expect(blockersOf(null)).toEqual([]);
  });
  it("asks for the blocked-by cards of each card, one alias per card", () => {
    const q = blockerQuery([{ url: "https://github.com/acme/analytics/issues/7" }]);
    expect(q).toContain('i0: repository(owner:"acme",name:"analytics"){ issue(number:7)');
    expect(q).toContain("blockedBy(first:10)");
  });
});

describe("workCards blocked", () => {
  it("carries a blocked card's blockers to the page", () => {
    const blockers = [{ ref: "analytics#8", url: "https://github.com/acme/analytics/issues/8", open: true }];
    const rows: Row[] = [
      {
        repo: "analytics",
        number: 7,
        title: "T7",
        url: "https://github.com/acme/analytics/issues/7",
        lane: "blocked",
        priority: "P2",
        created: "2026-11-03T00:00:00Z",
        labels: ["blocked", "P2"],
        blockers,
      },
    ];
    expect(workCards(rows, ["blocked"], ["closed"])[0].blockers).toEqual(blockers);
  });
});

describe("the label repos come from status (the owner, 2026-11-10)", () => {
  it("takes the repo list status prints, so a new repo shows without a config edit", async () => {
    const { labelReposFrom } = await import("@/lib/server/sources");
    const board = { label_repos: ["example-org/situation"] } as unknown as Board;
    expect(labelReposFrom(board, ["example-org/situation", "example-org/darndest", "example-org/quarry"])).toEqual([
      "example-org/situation",
      "example-org/darndest",
      "example-org/quarry",
    ]);
  });

  it("falls back to config.json when status cannot answer", async () => {
    const { labelReposFrom } = await import("@/lib/server/sources");
    const board = { label_repos: ["example-org/situation"] } as unknown as Board;
    expect(labelReposFrom(board, null)).toEqual(["example-org/situation"]);
    expect(labelReposFrom(board, [])).toEqual(["example-org/situation"]);
  });
});

describe("when a card entered its status", () => {
  it("reads the label events in the board query itself, so it costs no extra call", () => {
    expect(BOARD_QUERY).toMatch(/timelineItems\(last:\d+,itemTypes:\[LABELED_EVENT\]\)/);
  });

  it("is the newest time the card's current status label was added", () => {
    const node = {
      ...issue("app", 9, ["ready-for-agent"]),
      timelineItems: {
        nodes: [
          { createdAt: "2026-12-02T14:34:09Z", label: { name: "ready-for-agent" } },
          { createdAt: "2026-12-02T17:09:47Z", label: { name: "agent-in-progress" } },
          { createdAt: "2026-12-02T17:21:29Z", label: { name: "ready-for-agent" } },
          { createdAt: "2026-12-02T17:30:00Z", label: { name: "kind:ui" } },
        ],
      },
    };
    const page = parseBoard({ search: { nodes: [node] } }, board, laneSet(board));
    expect(page.rows[0].since).toBe("2026-12-02T17:21:29Z");
    expect(workCards(page.rows, ["ready-for-agent"], [])[0].since).toBe("2026-12-02T17:21:29Z");
  });

  it("falls back to the card's creation when no event names the status", () => {
    const page = parseBoard({ search: { nodes: [issue("app", 9, ["ready-for-agent"])] } }, board, laneSet(board));
    expect(page.rows[0].since).toBe("2026-10-01T00:00:00Z");
  });
});
