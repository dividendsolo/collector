import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as httpserver } from "node:http";
import { createServer as netserver } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { route } from "@/components/app";
import { fullRepo, p0Rows, triageRow } from "@/lib/priority";
import { laneSet } from "@/lib/server/board";
import { cardUrl, readStoreCards, STORE_LIMIT, STORE_MAX_PAGES, storedCards, storeRows } from "@/lib/server/card-store";
import type { Board } from "@/lib/server/config";
import { currentWork } from "@/lib/work";

const ROOT = process.cwd();
const ROUTE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });

const board: Board = {
  lanes: { "ready-for-agent": null, "needs-info": null },
  priorities: { P0: "P0", P1: "P1", P2: "P2" },
  label_repos: ["acme/on-github"],
};
const lanes = laneSet(board, ["needs-triage", "agent-in-progress"]);

const card = (over: Record<string, unknown> = {}) => ({
  repo: "scratch/one",
  number: 1,
  title: "A seeded card",
  body: "",
  status: "ready-for-agent",
  priority: "P1",
  type: "feature",
  area: "agents",
  createdAt: "2026-12-02T20:32:27.391Z",
  updatedAt: "2026-12-02T20:40:00.000Z",
  ...over,
});

describe("storeRows", () => {
  it("gives the board a row whose lane is the card's status and whose priority is its own", () => {
    const [row] = storeRows([card() as any], board, lanes, board.label_repos || []);
    expect(row).toMatchObject({
      repo: "one",
      number: 1,
      lane: "ready-for-agent",
      priority: "P1",
      type: "feature",
      area: "agents",
      labels: [],
      since: "2026-12-02T20:40:00.000Z",
    });
    expect(row.url).toBe(cardUrl("scratch/one", 1));
    expect(fullRepo(row)).toBe("scratch/one");
  });

  it("carries the date a scheduled card waits for", () => {
    const notBefore = { at: "2027-03-16", status: "ready-for-agent", reason: "no API yet" };
    const [row] = storeRows([card({ status: "scheduled", notBefore }) as any], board, new Set(["scheduled"]), []);
    expect(row.hold).toMatchObject({ from: "2027-03-16", why: "no API yet" });
  });

  it("keeps the card's own labels, so a crew-checked card counts in the triage row", () => {
    const [row] = storeRows(
      [card({ status: "needs-triage", labels: ["crew-checked", "bug"] }) as any],
      board,
      lanes,
      [],
    );
    expect(row.labels).toEqual(["crew-checked", "bug"]);
    expect(triageRow([row])).toMatchObject({ text: "1 card needs triage", cardRef: { repo: "one", number: 1 } });
    const [unmarked] = storeRows([card({ status: "needs-triage" }) as any], board, lanes, []);
    expect(triageRow([unmarked])).toBeNull();
  });

  it("drops a store card an agent is running from Current work, the same as a GitHub card", () => {
    const rows = storeRows([card({ status: "agent-in-progress" }) as any], board, lanes, []);
    const run = { type: "build", kind: "build", machine: "workmac", repo: "one", card: 1, seconds: 60 };
    expect(currentWork(rows as any, [], [run], ["needs-info"], 0)).toHaveLength(0);
    expect(currentWork(rows as any, [], [], ["needs-info"], 0)).toHaveLength(1);
  });

  it("links a P0 store card's Priority tasks row to its Card journey page, and a GitHub P0 row to its issue", () => {
    const [row] = storeRows([card({ priority: "P0" }) as any], board, lanes, []);
    const issue = "https://github.com/acme/on-github/issues/7";
    const [store, github] = p0Rows([row, { ...row, repo: "on-github", number: 7, url: issue }]);
    expect(route(String(store.url))).toMatchObject({ page: "card", lit: "work", card: ["one", 1] });
    expect(store.act).toEqual({
      kind: "debug",
      debug: { unblock: { repo: "scratch/one", number: 1 } },
      label: "Unblock",
    });
    expect(github.url).toBe(issue);
  });

  it("leaves out a repo the GitHub list still holds, and a status the board does not read", () => {
    expect(storeRows([card({ repo: "acme/on-github" }) as any], board, lanes, board.label_repos || [])).toEqual([]);
    expect(storeRows([card({ status: "closed" }) as any], board, lanes, [])).toEqual([]);
  });

  it("keeps a card whose priority the board's setting does not name, with no priority", () => {
    const [row] = storeRows([card({ priority: "P3" }) as any], board, lanes, []);
    expect(row.lane).toBe("ready-for-agent");
    expect(row.priority).toBeNull();
  });

  it("has no kind label for a card with no area", () => {
    const [row] = storeRows([card({ area: null }) as any], board, lanes, []);
    expect(row.labels).toEqual([]);
  });
});

describe("storedCards", () => {
  it("keeps the cards a store answers and drops anything that is not a card", () => {
    const answer = { cards: [card(), card({ number: "2" }), card({ repo: "scratch" }), { title: "x" }] };
    expect(storedCards(answer).map((c) => c.number)).toEqual([1]);
    expect(storedCards({ cards: "no" })).toEqual([]);
  });
});

let dir = "";
let db = "";
let port = 0;
let server: ChildProcess | undefined;
let output = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = netserver();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

const seed = (...args: string[]) =>
  spawnSync("bun", [SEED, ...args], {
    encoding: "utf8",
    env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db },
  });

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    }
    const answered = await fetch(`http://127.0.0.1:${port}/v1/cards`, {
      headers: { authorization: `Bearer ${WORKMAC}` },
    })
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-board-store-"));
  db = join(dir, "cards.db");
  port = await freePort();
  server = spawn("bun", [ROUTE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  server.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready();
  const made = seed(
    "--repo",
    "scratch/one",
    "--number",
    "1",
    "--title",
    "A seeded card",
    "--status",
    "ready-for-agent",
    "--priority",
    "P1",
    "--type",
    "feature",
    "--area",
    "agents",
    "--who",
    "owner",
  );
  if (made.status !== 0) throw new Error(`the seed failed: ${made.stderr}`);
}, 30_000);

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe("the board reads a moved repo's cards from the store (collector#421)", () => {
  const store = () => ({ url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" });

  it("shows a seeded card for a scratch repo with its status and priority", async () => {
    process.env.CARD_STORE_KEY = WORKMAC;
    const cards = await readStoreCards(store());
    const rows = storeRows(cards, board, lanes, board.label_repos || []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      repo: "one",
      number: 1,
      title: "A seeded card",
      lane: "ready-for-agent",
      priority: "P1",
      type: "feature",
      area: "agents",
      labels: [],
    });
  });

  it("refuses a key the store does not hold, so the board can say the read failed", async () => {
    process.env.CARD_STORE_KEY = "ffffffffffffffffffffffffffffffff";
    await expect(readStoreCards(store())).rejects.toThrow(/401/);
    delete process.env.CARD_STORE_KEY;
    await expect(readStoreCards(store())).rejects.toThrow(/CARD_STORE_KEY/);
  });

  it("stops reading a store that never answers its last page", async () => {
    const flood = httpserver((_request, answer) => {
      answer.writeHead(200, { "content-type": "application/json" });
      answer.end(JSON.stringify({ cards: Array.from({ length: STORE_LIMIT }, () => card()) }));
    });
    await new Promise<void>((done) => flood.listen(0, "127.0.0.1", () => done()));
    const address = flood.address();
    const at = typeof address === "object" && address ? address.port : 0;
    process.env.CARD_STORE_KEY = WORKMAC;
    try {
      await expect(readStoreCards({ url: `http://127.0.0.1:${at}`, key: "CARD_STORE_KEY" })).rejects.toThrow(
        new RegExp(String(STORE_MAX_PAGES)),
      );
    } finally {
      await new Promise<void>((done) => flood.close(() => done()));
    }
  });
});
