import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const REPO = "abide/abide";
const OTHER = "scratch/fresh";
const KEY_NAME = "CARD_STORE_TEST_KEY";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });

const dir = mkdtempSync(join(tmpdir(), "collector-cards-floor-"));
const configPath = join(dir, "config.json");
const db = join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;
process.env[KEY_NAME] = WORKMAC;

let port = 0;
let server: ChildProcess | undefined;
let output = "";

const base = () => `http://127.0.0.1:${port}`;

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

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answer = await fetch(`${base()}/v1/cards`, {
      headers: { authorization: `Bearer ${WORKMAC}` },
    }).catch(() => null);
    if (answer?.status === 200) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const seed = (number: number) =>
  spawnSync(
    "bun",
    [
      SEED,
      "--repo",
      REPO,
      "--number",
      String(number),
      "--title",
      "A card imported from GitHub",
      "--status",
      "closed",
      "--priority",
      "P2",
      "--type",
      "feature",
      "--area",
      "agents",
      "--who",
      "owner",
    ],
    { encoding: "utf8", env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db } },
  );

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const floorPath = (repo = REPO) => `/v1/repos/${repo}/floor`;

const readFloor = async (repo = REPO) => {
  const answer = await store(floorPath(repo));
  expect(answer.status).toBe(200);
  return (await answer.json()).floor;
};

const putFloor = (floor: unknown, repo = REPO) =>
  store(floorPath(repo), { method: "PUT", body: JSON.stringify({ floor }) });

const cardOf = (repo = REPO) =>
  store("/v1/cards", {
    method: "POST",
    body: JSON.stringify({
      repo,
      title: "A card made over the API",
      status: "needs-triage",
      priority: "P2",
      type: "feature",
      area: "agents",
      who: "owner",
    }),
  });

const madeNumber = async (repo = REPO) => {
  const answer = await cardOf(repo);
  expect(answer.status).toBe(201);
  return (await answer.json()).card.number as number;
};

beforeAll(async () => {
  port = await freePort();
  writeFileSync(configPath, JSON.stringify({ projects: [REPO], store: { url: base(), key: KEY_NAME } }));
  server = spawn("bun", [STORE], {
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
  const sqlite = new DatabaseSync(db);
  sqlite.exec("UPDATE store_settings SET numbering = 'per-repo' WHERE id = 1");
  sqlite.close();
  const seeded = seed(118);
  if (seeded.status !== 0) throw new Error(`the seed failed: ${seeded.stderr}`);
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

describe("a repo's number floor (collector#540)", () => {
  it("numbers a new card after the repo's highest while the repo has no floor", async () => {
    expect(await readFloor()).toBeNull();
    expect(await madeNumber()).toBe(119);
  });

  it("numbers a new card after the floor when the floor is the higher one", async () => {
    const written = await putFloor(119);
    expect(written.status).toBe(200);
    expect(await written.json()).toEqual({ repo: REPO, floor: 119 });
    expect(await readFloor()).toBe(119);
    expect(await madeNumber()).toBe(120);
  });

  it("numbers a new card after a floor above the repo's highest card", async () => {
    expect((await putFloor(500)).status).toBe(200);
    expect(await madeNumber()).toBe(501);
  });

  it("refuses a floor below the one held, and the floor stays", async () => {
    const refused = await putFloor(118);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain("500");
    expect(await readFloor()).toBe(500);
  });

  it("takes a floor the repo already holds as no change", async () => {
    expect((await putFloor(500)).status).toBe(200);
    expect(await readFloor()).toBe(500);
  });

  it("keeps each repo's floor to itself", async () => {
    expect(await readFloor(OTHER)).toBeNull();
    expect(await madeNumber(OTHER)).toBe(1);
    expect((await putFloor(40, OTHER)).status).toBe(200);
    expect(await madeNumber(OTHER)).toBe(41);
    expect(await readFloor()).toBe(500);
  });

  it("wants a whole number of one or more, and writes nothing when it refuses", async () => {
    for (const floor of [0, -1, 1.5, "nine", null, undefined]) expect((await putFloor(floor)).status).toBe(400);
    expect((await store(floorPath(), { method: "PUT", body: JSON.stringify({ floor: 900, nope: 1 }) })).status).toBe(
      400,
    );
    expect((await store(floorPath(), { method: "PUT", body: "not json" })).status).toBe(400);
    expect(await readFloor()).toBe(500);
  });

  it("names a repo it does not know, a method it does not answer, and a call with no key", async () => {
    expect((await store(floorPath("not-a-repo"))).status).toBe(400);
    expect((await putFloor(600, "not-a-repo")).status).toBe(400);
    expect((await store(floorPath(), { method: "DELETE" })).status).toBe(405);
    expect((await fetch(`${base()}${floorPath()}`)).status).toBe(401);
  });
});
