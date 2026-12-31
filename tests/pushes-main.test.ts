import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pushes: [] as any[],
  queries: [] as string[],
  gone: [] as string[],
}));

vi.mock("@/lib/server/config", () => ({
  config: () => ({}),
  enabled: () => true,
  projectRepos: () => [],
}));

vi.mock("@/lib/server/board", () => ({
  ready: async () => {},
  readStatusRepos: async () => null,
  storeRoster: () => [],
  workView: () => ({ cards: [] }),
}));

vi.mock("@/lib/server/run", () => ({
  run: async (cmd: string[]) => {
    const query = cmd.find((a) => a.startsWith("query=")) ?? "";
    mocks.queries.push(query);
    if (mocks.gone.some((name) => query.includes(`name:"${name}"`)))
      return [null, "gh: Could not resolve to a Repository with the name 'acme/gone'."];
    if (query.includes("defaultBranchRef")) return [mocks.pushes.shift() ?? null, null];
    if (query.includes("search/issues")) return [{ total_count: 0, items: [] }, null];
    if (query.includes("contributionsCollection"))
      return [
        {
          data: {
            viewer: {
              contributionsCollection: { contributionCalendar: { totalContributions: 0, weeks: [] } },
            },
          },
        },
        null,
      ];
    return [null, "not called"];
  },
}));

vi.mock("@/lib/server/machines", () => ({
  snapshot: { get: async () => ({ machines: [] }) },
}));

const { countPushes, readWorkStats } = await import("@/lib/server/workstats");

describe("pushes to main", () => {
  beforeEach(() => {
    mocks.pushes = [];
    mocks.queries = [];
    mocks.gone = [];
  });

  it("counts each first-parent landing once and leaves out PR merges", () => {
    const head = "d4";
    const commits = [
      {
        oid: "d4",
        committedDate: "2026-12-29T12:00:00Z",
        parents: { nodes: [{ oid: "c3" }] },
        associatedPullRequests: { totalCount: 0 },
      },
      {
        oid: "side",
        committedDate: "2026-12-29T12:00:00Z",
        parents: { nodes: [{ oid: "c3" }] },
        associatedPullRequests: { totalCount: 0 },
      },
      {
        oid: "c3",
        committedDate: "2026-12-28T12:00:00Z",
        parents: { nodes: [{ oid: "c2" }] },
        associatedPullRequests: { totalCount: 0 },
      },
      {
        oid: "c2",
        committedDate: "2026-12-28T10:00:00Z",
        parents: { nodes: [{ oid: "c1" }] },
        associatedPullRequests: { totalCount: 1 },
      },
      {
        oid: "c1",
        committedDate: "2026-12-20T10:00:00Z",
        parents: { nodes: [{ oid: "old" }] },
        associatedPullRequests: { totalCount: 0 },
      },
      {
        oid: "old",
        committedDate: "2026-11-20T10:00:00Z",
        parents: { nodes: [{ oid: "older" }] },
        associatedPullRequests: { totalCount: 0 },
      },
    ];
    const monthMs = Date.parse("2026-12-01T05:00:00Z");
    const midnightMs = Date.parse("2026-12-29T05:00:00Z");
    expect(countPushes(head, commits, midnightMs, monthMs)).toEqual({ today: 1, month: 3 });
  });

  it("reads pushes from the default branch into the Work stats", async () => {
    const today = new Date().toISOString();
    const twoDays = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const old = new Date(Date.now() - 45 * 86_400_000).toISOString();
    mocks.pushes = [
      {
        data: {
          repository: {
            defaultBranchRef: {
              target: {
                oid: "b",
                history: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      oid: "b",
                      committedDate: today,
                      parents: { nodes: [{ oid: "a" }] },
                      associatedPullRequests: { totalCount: 0 },
                    },
                    {
                      oid: "a",
                      committedDate: twoDays,
                      parents: { nodes: [{ oid: "pr" }] },
                      associatedPullRequests: { totalCount: 0 },
                    },
                    {
                      oid: "pr",
                      committedDate: today,
                      parents: { nodes: [{ oid: "old" }] },
                      associatedPullRequests: { totalCount: 1 },
                    },
                    {
                      oid: "old",
                      committedDate: old,
                      parents: { nodes: [] },
                      associatedPullRequests: { totalCount: 0 },
                    },
                  ],
                },
              },
            },
          },
        },
      },
    ];

    const stats = await readWorkStats(["acme/app"]);

    expect(stats.pushed_today).toBe(1);
    expect(stats.pushed_30d).toBe(2);
    expect(mocks.queries.some((q) => q.includes("defaultBranchRef"))).toBe(true);
  });

  it("reports no push count when the history read fails", async () => {
    mocks.pushes = [null];
    const stats = await readWorkStats(["acme/app"]);
    expect(stats.pushed_today).toBeNull();
    expect(stats.pushed_30d).toBeNull();
  });

  const page = (from: number, more: boolean) => ({
    data: {
      repository: {
        defaultBranchRef: {
          target: {
            oid: "c0",
            history: {
              pageInfo: { hasNextPage: more, endCursor: more ? `p${from}` : null },
              nodes: Array.from({ length: 100 }, (_, i) => ({
                oid: `c${from + i}`,
                committedDate: new Date(Date.now() - 2 * 86_400_000).toISOString(),
                parents: { nodes: [{ oid: `c${from + i + 1}` }] },
                associatedPullRequests: { totalCount: 0 },
              })),
            },
          },
        },
      },
    },
  });

  it("counts a busy repo with more than a thousand commits in the month", async () => {
    mocks.pushes = Array.from({ length: 13 }, (_, i) => page(i * 100, i < 12));
    const stats = await readWorkStats(["acme/app"]);
    expect(stats.pushed_30d).toBe(1300);
  });

  it("counts a repo GitHub does not have as no pushes, so it never blanks the others", async () => {
    mocks.gone = ["gone"];
    mocks.pushes = [page(0, false)];
    const stats = await readWorkStats(["acme/app", "acme/gone"]);
    expect(stats.pushed_30d).toBe(100);
  });

  it("draws the pushed stat with its 30-day line", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { WorkPanelView } = await import("@/components/work-panel");
    const html = renderToStaticMarkup(
      createElement(WorkPanelView, { stats: { pushed_today: 3, pushed_30d: 12 }, open: 1 }),
    );
    expect(html).toContain("Pushed to main today");
    expect(html).toContain("12 in 30 days");
  });
});
