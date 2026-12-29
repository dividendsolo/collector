import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cfg: {} as any,
  roster: null as string[] | null,
  store: [] as string[],
  stats: null as any,
  ghCalls: 0,
  strangers: [
    { url: "https://github.com/stranger-org/some-repo/issues/1" },
    { url: "https://github.com/other-org/whatever/pull/2" },
  ],
}));

vi.mock("@/lib/server/board", () => ({
  ready: async () => {},
  boardRows: () => mocks.strangers,
  readStatusRepos: async () => mocks.roster,
  storeRoster: () => mocks.store,
  workView: () => ({ cards: [] }),
}));

vi.mock("@/lib/server/config", () => ({
  config: () => mocks.cfg,
  projectRepos: (cfg: any) => (Array.isArray(cfg?.projects) ? cfg.projects : []),
}));

vi.mock("@/lib/server/run", () => ({
  run: async () => {
    mocks.ghCalls++;
    return [null, "not called"];
  },
}));

vi.mock("@/components/data", async () => {
  const actual = await vi.importActual<typeof import("@/components/data")>("@/components/data");
  return {
    ...actual,
    useApi: () => ({ data: mocks.stats }),
    useLive: () => ({ board: { work: { loaded: true, cards: [] } } }),
  };
});

const { NO_NAMED_REPOS, readWorkStats, searchQuery, workOwners, workRepos } = await import("@/lib/server/workstats");
const { WorkPanel } = await import("@/components/dashboard");

describe("the Work panel counts only repos the config names", () => {
  beforeEach(() => {
    mocks.cfg = {};
    mocks.roster = null;
    mocks.store = [];
    mocks.stats = null;
    mocks.ghCalls = 0;
  });

  it("takes no repo from a card URL on the board when the config names none", async () => {
    const repos = await workRepos();
    expect(repos).toEqual([]);
    const owners = workOwners(repos);
    expect(owners).toEqual([]);
    expect(searchQuery("closed", "2026-12-16", owners)).toBe("");
    expect(searchQuery("merged", "2026-12-16", owners)).toBe("");
  });

  it("takes repos from projects, github_repos and the store's own roster", async () => {
    mocks.cfg = { projects: ["acme/app"], github_repos: [{ repo: "acme/web" }] };
    mocks.roster = ["acme/shelf"];
    mocks.store = ["acme/store"];
    expect((await workRepos()).sort()).toEqual(["acme/app", "acme/shelf", "acme/store", "acme/web"]);
  });

  it("reports no counts and the reason, with no GitHub search, when no repo is named", async () => {
    const stats = await readWorkStats([]);
    expect(stats.closed_today).toBeNull();
    expect(stats.closed_today_cards).toEqual([]);
    expect(stats.closed_30d).toBeNull();
    expect(stats.merged_today).toBeNull();
    expect(stats.merged_30d).toBeNull();
    expect(stats.pushed_today).toBeNull();
    expect(stats.pushed_30d).toBeNull();
    expect(stats.deploys).toEqual([]);
    expect(stats.error).toBe(NO_NAMED_REPOS);
    expect(mocks.ghCalls).toBe(0);
  });

  it("shows the reason on the panel instead of the counts", async () => {
    mocks.stats = await readWorkStats([]);
    const html = renderToStaticMarkup(createElement(WorkPanel));
    expect(html).toContain(NO_NAMED_REPOS);
    expect(html).not.toContain("Open cards");
    expect(html).not.toContain("Closed today");
    expect(html).not.toContain("PRs merged today");
    expect(html).not.toContain("Deploys today");
  });
});
