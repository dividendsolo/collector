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
const BUILDBOX = "abcdefabcdefabcdefabcdefabcdefab";
const OUTSIDER = "11111111111111111111111111111111";
const KEYS = JSON.stringify({ workmac: WORKMAC, buildbox: BUILDBOX });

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

const call = (path: string, key: string | null = WORKMAC) =>
  fetch(`http://127.0.0.1:${port}${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {} });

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
    const answered = await call("/v1/cards")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-cards-"));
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
}, 30_000);

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe("the card store", () => {
  it("answers the list for a machine key and refuses anything else", async () => {
    await expect(call("/v1/cards").then((answer) => answer.json())).resolves.toEqual({ cards: [] });
    expect((await call("/v1/cards", null)).status).toBe(401);
    expect((await call("/v1/cards", OUTSIDER)).status).toBe(401);
    expect((await call("/v1/cards", BUILDBOX)).status).toBe(200);
  });

  it("answers one seeded card from both calls, and only with the key", async () => {
    const seeded = seed(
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
    expect(seeded.status).toBe(0);
    const card = JSON.parse(seeded.stdout);

    const listed = await (await call("/v1/cards?repo=scratch/one")).json();
    expect(listed.cards).toEqual([card]);

    const viewed = await call("/v1/cards/scratch/one/1");
    expect(viewed.status).toBe(200);
    await expect(viewed.json()).resolves.toEqual({ card });

    expect((await call("/v1/cards/scratch/one/1", null)).status).toBe(401);
    expect(card.status).toBe("ready-for-agent");
    expect(card.priority).toBe("P1");
    expect(card.title).toBe("A seeded card");
  });

  it("names a card it does not hold, and a call it does not answer", async () => {
    const missing = await call("/v1/cards/scratch/one/7");
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toEqual({ error: "no card scratch/one#7" });
    expect((await call("/v1/cards/scratch/one")).status).toBe(404);
    expect((await call("/v1/cards?status=made-up")).status).toBe(400);
    expect((await call("/v1/cards?nope=1")).status).toBe(400);
  });

  it("refuses a value we did not define, and a number it already holds", () => {
    const refused = seed(
      "--repo",
      "scratch/one",
      "--number",
      "2",
      "--title",
      "Made up",
      "--status",
      "made-up",
      "--priority",
      "P1",
      "--type",
      "feature",
      "--area",
      "infra",
      "--who",
      "owner",
    );
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain("status");

    const again = seed(
      "--repo",
      "scratch/one",
      "--number",
      "1",
      "--title",
      "Again",
      "--status",
      "ready-for-agent",
      "--priority",
      "P1",
      "--type",
      "feature",
      "--area",
      "infra",
      "--who",
      "owner",
    );
    expect(again.status).toBe(2);
    expect(again.stderr).toContain("scratch/one#1 is already in the store");
  });

  it("never serves a store with no keys", () => {
    const bare = spawnSync("bun", [ROUTE], {
      encoding: "utf8",
      env: { ...process.env, CARD_STORE_KEYS: "", CARD_STORE_DB: join(dir, "bare.db") },
    });
    expect(bare.status).toBe(1);
    expect(bare.stderr).toContain("CARD_STORE_KEYS");
  });
});
