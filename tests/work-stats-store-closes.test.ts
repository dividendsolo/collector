import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cards: [] as any[],
  events: {} as Record<string, any[]>,
  gh: [] as string[][],
}));

vi.mock("@/lib/server/config", () => ({
  config: () => ({ store: { url: "http://127.0.0.1:4100", key: "CARD_STORE_KEY" } }),
  enabled: () => true,
  projectRepos: () => [],
}));

vi.mock("@/lib/server/card-store", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/card-store")>("@/lib/server/card-store");
  return {
    ...actual,
    readStoreCards: async () => mocks.cards,
    readStoreEvents: async (repo: string, number: number) => mocks.events[`${repo}#${number}`] ?? [],
  };
});

vi.mock("@/lib/server/run", () => ({
  run: async (cmd: string[]) => {
    mocks.gh.push(cmd);
    if (cmd.includes("search/issues")) return [{ total_count: 0, items: [] }, null];
    if (cmd.includes("graphql"))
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

const { readWorkStats } = await import("@/lib/server/workstats");

const closeEvent = (at: string) => ({
  at,
  who: "status",
  field: "status",
  oldValue: "ready-for-agent",
  newValue: "closed",
});

describe("the Work panel counts closes from the card store", () => {
  beforeEach(() => {
    mocks.cards = [];
    mocks.events = {};
    mocks.gh = [];
  });

  it("adds a store card closed today to the GitHub count", async () => {
    const now = Date.now();
    const today = new Date(now).toISOString();
    const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString();
    mocks.cards = [
      { repo: "acme/store", number: 3, title: "Closed today", status: "closed", updatedAt: today },
      { repo: "acme/store", number: 4, title: "Closed earlier", status: "closed", updatedAt: today },
      { repo: "acme/store", number: 5, title: "Imported with no close event", status: "closed", updatedAt: today },
    ];
    mocks.events = {
      "acme/store#3": [closeEvent(today)],
      "acme/store#4": [closeEvent(twoDaysAgo)],
      "acme/store#5": [{ at: today, who: "status", field: "import", oldValue: null, newValue: null }],
    };

    const stats = await readWorkStats(["acme/store", "acme/issues"]);

    expect(stats.closed_today).toBe(1);
    expect(stats.closed_30d).toBe(2);
    expect(stats.closed_today_cards).toEqual([
      {
        repo: "acme/store",
        number: 3,
        title: "Closed today",
        url: "#/card/acme/store/3",
        closed_at: today,
      },
    ]);
  });

  it("counts a GitHub issue close next to the store closes", async () => {
    const today = new Date().toISOString();
    mocks.cards = [{ repo: "acme/store", number: 3, title: "Store card", status: "closed", updatedAt: today }];
    mocks.events = { "acme/store#3": [closeEvent(today)] };
    mocks.gh.length = 0;

    const stats = await readWorkStats(["acme/store", "acme/issues"]);

    expect(stats.error).toBeNull();
    expect(stats.closed_today).toBe(1);
    expect(mocks.gh.some((cmd) => cmd.includes("search/issues") && cmd.some((a) => a.includes("is:issue")))).toBe(true);
  });
});
