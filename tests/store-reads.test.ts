import { beforeEach, describe, expect, it, vi } from "vitest";
import { laneSet } from "@/lib/server/board";
import { cardUrl, githubRepos, storeReason, storeRows, storeTip } from "@/lib/server/card-store";
import type { Board } from "@/lib/server/config";

const board: Board = {
  lanes: { "needs-info": null, blocked: null },
  priorities: { P0: "P0", P1: "P1", P2: "P2" },
};
const lanes = laneSet(board, ["needs-info", "blocked", "agent-in-progress"]);

const card = (over: Record<string, unknown> = {}) => ({
  repo: "example-org/dividend-solo",
  number: 317,
  title: "SEO: the /work-with-me and /lab titles carry no brand or no query",
  body: "**The owner's step:** approve the titles.\n\n## Why this exists\n\nThe titles carry no brand.",
  status: "agent-in-progress",
  priority: "P2",
  type: "feature",
  area: "seo",
  labels: [],
  attachments: [],
  blockedBy: [],
  notBefore: null,
  createdAt: "2026-11-16T12:00:00.000Z",
  updatedAt: "2026-12-07T17:45:39.468Z",
  ...over,
});

describe("a repo whose cards are in the store is read from the store, never from GitHub labels", () => {
  const roster = ["example-org/dividend-solo", "example-org/studio", "example-org/omarchy4mac", "example-org/skills"];

  it("reads GitHub labels only for the roster repos the store holds no card for", () => {
    const inStore = new Set(["example-org/dividend-solo", "example-org/studio"]);
    expect(githubRepos(roster, inStore)).toEqual(["example-org/omarchy4mac", "example-org/skills"]);
  });

  it("reads every roster repo from GitHub when the store has never answered", () => {
    expect(githubRepos(roster, null)).toEqual(roster);
  });

  it("shows dividend-solo#317 in its store status, not its stale GitHub needs-info label", () => {
    const inStore = new Set(["example-org/dividend-solo"]);
    const rows = storeRows([card() as never], board, lanes, githubRepos(roster, inStore));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ repo: "dividend-solo", number: 317, lane: "agent-in-progress" });
  });
});

describe("a store card's blockers come from the store", () => {
  it("lists the open blockers by ref, linked to their card page", () => {
    const [row] = storeRows(
      [
        card({
          status: "blocked",
          blockedBy: [
            { repo: "example-org/situation", number: 1165, title: "x", status: "needs-info" },
            { repo: "example-org/collector", number: 536, title: "y", status: "closed" },
          ],
        }) as never,
      ],
      board,
      lanes,
      [],
    );
    expect(row.blockers).toEqual([{ ref: "situation#1165", url: cardUrl("example-org/situation", 1165), open: true }]);
  });
});

describe("the card hover reads a store card", () => {
  it("shows the store card's title, its text and its card page", () => {
    expect(storeTip(card() as never)).toEqual({
      title: "SEO: the /work-with-me and /lab titles carry no brand or no query",
      text: expect.any(String),
      url: cardUrl("example-org/dividend-solo", 317),
      status: "agent-in-progress",
    });
  });
});

describe("a store card's reason line in Waiting on you", () => {
  it("is the Ask posted after the card entered its status", () => {
    const reason = storeReason(
      {
        card: card({ status: "needs-info" }) as never,
        events: [
          {
            at: "2026-11-17T22:32:00.000Z",
            who: "x",
            field: "status",
            oldValue: "code-review",
            newValue: "needs-info",
          },
        ],
        comments: [
          {
            id: 1,
            at: "2026-11-17T22:20:47.000Z",
            who: "x",
            body: "## Owner QA proof\n\nThe two titles.",
            attachments: [],
          },
          {
            id: 2,
            at: "2026-11-17T22:32:07.000Z",
            who: "x",
            body: "**Ask (decision):** Approve the two new titles? Reply yes, or with other words.",
            attachments: [],
          },
        ],
      } as never,
      "needs-info",
    );
    expect(reason).toMatchObject({ text: expect.stringContaining("Approve the two new titles") });
    expect(reason?.url).toBe(cardUrl("example-org/dividend-solo", 317));
  });
});

const calls = vi.hoisted(() => ({
  store: vi.fn(async (_repo: string, _n: number) => null as unknown),
  run: vi.fn(async (_cmd: string[], _o?: unknown) => [null, "gh: refused"] as [unknown, string | null]),
}));
vi.mock("@/lib/server/card-store", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/card-store")>("@/lib/server/card-store");
  return { ...actual, readStoreCardFor: calls.store };
});
vi.mock("@/lib/server/run", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/run")>("@/lib/server/run");
  return { ...actual, run: calls.run };
});

describe("the /api/card hover answer", () => {
  beforeEach(() => {
    calls.store.mockReset();
    calls.run.mockClear();
  });

  it("answers a moved repo's card from the store without asking GitHub", async () => {
    calls.store.mockResolvedValue({ card: card(), events: [], comments: [] });
    const { card: hover } = await import("@/lib/server/card");
    const got = await hover("dividend-solo", 9317);
    expect(got).toMatchObject({ title: card().title, url: cardUrl("example-org/dividend-solo", 317) });
    expect(calls.run).not.toHaveBeenCalled();
  });
});

describe("a store card's Card journey comes from the store's history", () => {
  it("turns each status change into a move, with the Ask posted beside it as the reason", async () => {
    const { storeTimeline, journeyMoves } = await import("@/lib/server/journey");
    const read = storeTimeline({
      card: card({ status: "needs-info" }),
      events: [
        { at: "2026-11-16T12:00:00.000Z", who: "dividendsolo", field: "card", oldValue: null, newValue: null },
        {
          at: "2026-11-16T12:00:01.000Z",
          who: "dividendsolo",
          field: "status",
          oldValue: null,
          newValue: "needs-triage",
        },
        {
          at: "2026-11-17T22:32:07.000Z",
          who: "dividendsolo",
          field: "status",
          oldValue: "code-review",
          newValue: "needs-info",
        },
      ],
      comments: [
        {
          id: 2,
          at: "2026-11-17T22:32:07.500Z",
          who: "dividendsolo",
          body: "**Ask (decision):** Approve the two new titles?",
          attachments: [],
        },
      ],
    } as never);
    expect(read.issue).toMatchObject({
      title: card().title,
      state: "OPEN",
      url: cardUrl("example-org/dividend-solo", 317),
    });
    const moves = journeyMoves(read.pages);
    expect(moves.map((m) => m.status)).toEqual(["needs-triage", "needs-info"]);
    expect(moves[1].why).toContain("Approve the two new titles");
  });
});
