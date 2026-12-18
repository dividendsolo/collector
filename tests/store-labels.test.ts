import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const ROUTE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const KEY = `Bearer ${WORKMAC}`;

let dir = "";
let db = "";
let port = 0;
let server: ChildProcess | undefined;
let output = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

const call = (path: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: { authorization: KEY, "content-type": "application/json", ...init.headers },
  });

const write = (repo: string, number: number, body: unknown) =>
  call(`/v1/cards/${repo}/${number}`, { method: "PATCH", body: JSON.stringify(body) });

const view = async (repo: string, number: number) => {
  const answer = await call(`/v1/cards/${repo}/${number}`);
  return (await answer.json()) as { card: Record<string, unknown> };
};

const events = async (repo: string, number: number) => {
  const answer = await call(`/v1/cards/${repo}/${number}/events`);
  return (
    (await answer.json()) as {
      events: { who: string; field: string; oldValue: string | null; newValue: string | null }[];
    }
  ).events;
};

const seed = (repo: string, number: number) =>
  spawnSync(
    "bun",
    [
      SEED,
      "--repo",
      repo,
      "--number",
      String(number),
      "--title",
      `card ${number}`,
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
    ],
    { encoding: "utf8", env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db } },
  );

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answered = await call("/v1/cards")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-cards-labels-"));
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
  expect(seed("scratch/one", 1).status).toBe(0);
  expect(seed("scratch/one", 2).status).toBe(0);
});

afterAll(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("a card's labels (collector#455)", () => {
  it("writes the whole set, answers it sorted, and makes one event per label", async () => {
    const written = await write("scratch/one", 1, { who: "owner", labels: ["ui-day", "workmac"] });
    expect(written.status).toBe(200);
    const answer = (await written.json()) as { card: { labels: string[] } };
    expect(answer.card.labels).toEqual(["ui-day", "workmac"]);

    expect((await view("scratch/one", 1)).card.labels).toEqual(["ui-day", "workmac"]);

    const said = (await events("scratch/one", 1)).filter((event) => event.field === "label");
    expect(said.map((event) => [event.who, event.oldValue, event.newValue])).toEqual([
      ["owner", null, "ui-day"],
      ["owner", null, "workmac"],
    ]);
  });

  it("carries the labels on the list and the search answer too", async () => {
    const listed = (await (await call("/v1/cards?repo=scratch/one")).json()) as {
      cards: { number: number; labels: string[] }[];
    };
    expect(listed.cards.find((card) => card.number === 1)?.labels).toEqual(["ui-day", "workmac"]);

    const found = (await (await call("/v1/search?q=card&repo=scratch/one")).json()) as {
      cards: { number: number; labels: string[] }[];
    };
    expect(found.cards.find((card) => card.number === 1)?.labels).toEqual(["ui-day", "workmac"]);
  });

  it("replaces the set, clears it, and leaves it alone when the body names no labels", async () => {
    const replaced = await write("scratch/one", 1, { who: "owner", labels: ["local", "workmac", "local"] });
    expect(((await replaced.json()) as { card: { labels: string[] } }).card.labels).toEqual(["local", "workmac"]);

    const other = await write("scratch/one", 1, { who: "owner", status: "needs-info" });
    expect(other.status).toBe(200);
    expect(((await other.json()) as { card: { labels: string[] } }).card.labels).toEqual(["local", "workmac"]);

    const cleared = await write("scratch/one", 1, { who: "owner", labels: [] });
    expect(((await cleared.json()) as { card: { labels: string[] } }).card.labels).toEqual([]);
    expect((await view("scratch/one", 1)).card.labels).toEqual([]);

    const said = (await events("scratch/one", 1)).filter((event) => event.field === "label");
    expect(said.slice(-4).map((event) => [event.oldValue, event.newValue])).toEqual([
      ["ui-day", null],
      [null, "local"],
      ["local", null],
      ["workmac", null],
    ]);
  });

  it("refuses an empty label and one past 50 characters, writing nothing", async () => {
    expect((await write("scratch/one", 2, { who: "owner", labels: ["hold"] })).status).toBe(200);

    for (const labels of [[""], ["   "], ["x".repeat(51)], ["hold", ""]]) {
      const refused = await write("scratch/one", 2, { who: "owner", status: "needs-info", labels });
      expect(refused.status, JSON.stringify(labels)).toBe(400);
    }

    const refused = await write("scratch/one", 2, { who: "owner", labels: [7] });
    expect(refused.status).toBe(400);

    const card = (await view("scratch/one", 2)).card;
    expect(card.labels).toEqual(["hold"]);
    expect(card.status).toBe("ready-for-agent");
    expect((await events("scratch/one", 2)).filter((event) => event.field === "label")).toHaveLength(1);
  });

  it("takes a 50 character label and trims the ones around it", async () => {
    const fifty = "y".repeat(50);
    const written = await write("scratch/one", 2, { who: "owner", labels: [fifty, "  spaced  "] });
    expect(written.status).toBe(200);
    expect(((await written.json()) as { card: { labels: string[] } }).card.labels).toEqual(["spaced", fifty]);
  });
});
