import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORE_OK } from "../lib/server/card-source";
import { type Board, badConfigValues, type Config } from "../lib/server/config";
import { type ComposeOptions, cardSources } from "../lib/server/sources";

const asked = vi.hoisted(() => [] as string[][]);
vi.mock("../lib/server/run", () => ({
  run: async (args: string[]) => {
    asked.push(args);
    return [{ data: { search: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } }, ""];
  },
}));

const KEY = "0123456789abcdef0123456789abcdef";
const BOARD: Board = {
  lanes: { "needs-triage": null, "ready-for-agent": null },
  priorities: { P0: "P0" },
  label_repos: ["a/one"],
};

const options = (extra: Partial<ComposeOptions> = {}): ComposeOptions => ({
  lanes: new Set(["needs-triage", "ready-for-agent"]),
  commandLanes: [],
  roster: ["a/one", "b/two"],
  rows: null,
  storeLast: [],
  store: STORE_OK,
  storeRepos: null,
  ...extra,
});

const storeOn = async (asked: string[]) => {
  const server = createServer((request, response) => {
    asked.push(request.url || "");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ cards: [] }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as { port: number }).port;
  return { port, close: () => new Promise<void>((done) => server.close(() => done())) };
};

afterEach(() => {
  delete process.env.CARD_STORE_KEY;
});

describe("the cards setting (collector#12)", () => {
  it("accepts local, github and server, and names any other value", () => {
    for (const cards of ["local", "github", "server"] as const) expect(badConfigValues({ cards })).toEqual([]);
    expect(badConfigValues({ cards: "cloud" as never })).toContain('cards "cloud" is not one of local, github, server');
  });

  it("with cards local: reads the card store, and reads no GitHub source even with a board and a tickets command", async () => {
    const asked: string[] = [];
    const store = await storeOn(asked);
    process.env.CARD_STORE_KEY = KEY;
    const cfg: Config = {
      cards: "local",
      store: { url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" },
      board: BOARD,
      tickets: { command: ["/nonexistent/status"] },
    };
    const composed = await cardSources(cfg, options());
    await store.close();
    expect(asked.length).toBeGreaterThan(0);
    expect(composed.sources).toHaveLength(1);
    expect(composed.storeRepos?.size).toBe(0);
  });

  it("with cards server: reads the store at the address it names, the same way as one on this Mac", async () => {
    const asked: string[] = [];
    const store = await storeOn(asked);
    process.env.CARD_STORE_KEY = KEY;
    const cfg: Config = {
      cards: "server",
      store: { url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" },
      tickets: { command: ["/nonexistent/status"] },
    };
    const composed = await cardSources(cfg, options());
    await store.close();
    expect(asked.length).toBeGreaterThan(0);
    expect(composed.sources).toHaveLength(1);
  });

  it("with cards github: reads no store, and reads the GitHub source", async () => {
    const asked: string[] = [];
    const store = await storeOn(asked);
    process.env.CARD_STORE_KEY = KEY;
    const cfg: Config = {
      cards: "github",
      store: { url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" },
      board: BOARD,
    };
    const composed = await cardSources(cfg, options({ rows: [] }));
    await store.close();
    expect(asked).toEqual([]);
    expect(composed.sources).toHaveLength(1);
    expect(composed.store).toEqual(STORE_OK);
  });

  it("with no cards setting: keeps reading the store and the board together, as before", async () => {
    const asked: string[] = [];
    const store = await storeOn(asked);
    process.env.CARD_STORE_KEY = KEY;
    const cfg: Config = { store: { url: `http://127.0.0.1:${store.port}`, key: "CARD_STORE_KEY" }, board: BOARD };
    const composed = await cardSources(cfg, options({ rows: [] }));
    await store.close();
    expect(asked.length).toBeGreaterThan(0);
    expect(composed.sources).toHaveLength(2);
  });

  it("with cards github and no status command: the GitHub source searches the repos the install saved", async () => {
    asked.length = 0;
    const cfg: Config = { cards: "github", board: BOARD };
    const composed = await cardSources(cfg, options({ roster: null, rows: [] }));
    expect(composed.sources).toHaveLength(1);
    await composed.sources[0].rows();
    const query = asked.flat().find((arg) => arg.startsWith("q="));
    expect(query).toBe("q=repo:a/one is:issue is:open");
  });
});
