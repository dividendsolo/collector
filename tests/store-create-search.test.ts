import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const REPO = "example-org/collector";
const OTHER = "scratch/other";
const KEY_NAME = "CARD_STORE_TEST_KEY";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const MAC = "127.0.0.1:4000";

const dir = mkdtempSync(join(tmpdir(), "collector-cards-search-"));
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
    const answer = await fetch(`${base()}/v1/cards`, { headers: { authorization: `Bearer ${WORKMAC}` } }).catch(
      () => null,
    );
    if (answer?.status === 200) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const oldStore = () => {
  const sqlite = new DatabaseSync(db);
  sqlite.exec("CREATE TABLE __migrations (name text PRIMARY KEY NOT NULL, at integer NOT NULL)");
  for (const file of ["0000_cards.sql", "0001_claims.sql"]) {
    sqlite.exec(readFileSync(join(ROOT, "store", "migrations", file), "utf8"));
    sqlite.prepare("INSERT INTO __migrations (name, at) VALUES (?, ?)").run(file, Date.now());
  }
  const at = Date.parse("2026-12-02T20:00:00.000Z");
  const add = sqlite.prepare(
    "INSERT INTO cards (repo, number, title, body, status, priority, type, area, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  add.run(
    REPO,
    1,
    "A seeded card about the wristband",
    "the notes of the first card",
    "ready-for-agent",
    "P1",
    "feature",
    "agents",
    at,
    at,
  );
  add.run(REPO, 3, "Another seeded card", "", "needs-triage", "P2", "feature", null, at, at);
  add.run(OTHER, 7, "A card in another repo", "", "needs-triage", "P2", "chore", null, at, at);
  sqlite
    .prepare(
      "INSERT INTO events (card_id, at, who, field, old_value, new_value) VALUES (1, ?, 'owner', 'comment', NULL, ?)",
    )
    .run(at, "the bouncer checks the wristband before the ride");
  sqlite.close();
};

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const create = (body: Record<string, unknown>) => store("/v1/cards", { method: "POST", body: JSON.stringify(body) });

const cardOf = (over: Record<string, unknown> = {}) => ({
  repo: REPO,
  title: "A card made over the API",
  status: "needs-triage",
  priority: "P2",
  type: "feature",
  area: "agents",
  who: "owner",
  ...over,
});

const found = async (path: string) => {
  const answer = await store(path);
  expect(answer.status).toBe(200);
  return (await answer.json()).cards as { repo: string; number: number; title: string }[];
};

const numbers = async (path: string) => (await found(path)).map((card) => card.number);

const comment = async (number: number, text: string) => {
  const answer = await store(`/v1/cards/${REPO}/${number}/comments`, {
    method: "POST",
    body: JSON.stringify({ who: "owner", body: text }),
  });
  expect(answer.status).toBe(200);
};

let route: { GET: (req: Request) => Response | Promise<Response> };

beforeAll(async () => {
  port = await freePort();
  writeFileSync(configPath, JSON.stringify({ projects: [REPO], store: { url: base(), key: KEY_NAME } }));
  oldStore();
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
  route = await import("@/app/api/card-search/route");
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

describe("a card created over the API takes the repo's next number (collector#424)", () => {
  it("answers the card with the number after the repo's highest, and its first event", async () => {
    expect((await create(cardOf({ number: 99 }))).status).toBe(400);

    const answer = await create(cardOf());
    expect(answer.status).toBe(201);
    const { card, events } = await answer.json();
    expect(card).toMatchObject({ repo: REPO, number: 4, title: "A card made over the API", status: "needs-triage" });
    expect(card.area).toBe("agents");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ who: "owner", field: "card", oldValue: null, newValue: null });

    const next = await (await create(cardOf({ title: "The one after it", body: "with a description" }))).json();
    expect(next.card.number).toBe(5);
    expect(next.card.body).toBe("with a description");
  });

  it("counts each repo by itself, so a new repo starts at 1", async () => {
    const answer = await create(cardOf({ repo: "scratch/fresh", title: "The first card of a repo" }));
    expect(answer.status).toBe(201);
    expect((await answer.json()).card.number).toBe(1);
    expect((await (await create(cardOf({ repo: "scratch/fresh" }))).json()).card.number).toBe(2);
  });

  it("wants a title, a who and every value from one of its lists, and writes nothing when it refuses", async () => {
    expect((await create(cardOf({ title: "" }))).status).toBe(400);
    expect((await create(cardOf({ who: undefined }))).status).toBe(400);
    expect((await create(cardOf({ repo: "not-a-repo" }))).status).toBe(400);
    expect((await create(cardOf({ status: "made-up" }))).status).toBe(400);
    expect((await create(cardOf({ priority: "P9" }))).status).toBe(400);
    expect((await create(cardOf({ type: "idea" }))).status).toBe(400);
    expect((await create(cardOf({ area: "bugs" }))).status).toBe(400);
    expect((await (await create(cardOf({ status: "made-up" }))).json()).error).toContain("status");
    expect(await numbers(`/v1/cards?repo=${REPO}`)).toEqual([1, 3, 4, 5]);
  });

  it("answers no key, and names a method the create call does not answer", async () => {
    expect((await fetch(`${base()}/v1/cards`, { method: "POST", body: "{}" })).status).toBe(401);
    expect((await store("/v1/cards", { method: "DELETE" })).status).toBe(405);
  });
});

describe("search reads titles, descriptions and comments (collector#424)", () => {
  it("indexes a database that already held cards and comments when the migration runs", async () => {
    expect(await numbers("/v1/search?q=wristband")).toEqual([1]);
    expect(await numbers("/v1/search?q=ride")).toEqual([1]);
  });

  it("finds a card by a word in its title, and a word in its description", async () => {
    const answer = await create(cardOf({ title: "Supabase shows a project code", body: "a consent screen in front" }));
    expect(answer.status).toBe(201);
    expect(await numbers("/v1/search?q=supabase")).toEqual([6]);
    expect(await numbers("/v1/search?q=consent")).toEqual([6]);
  });

  it("finds a card by a word from one of its comments", async () => {
    await comment(1, "a fresh comment about the loading screen");
    expect(await numbers("/v1/search?q=loading")).toEqual([1]);
  });

  it("puts the card with an exact number first when the search is a plain number", async () => {
    const answer = await create(cardOf({ title: "A card about the 4th thing", body: "mentions 4" }));
    expect(answer.status).toBe(201);
    expect((await answer.json()).card.number).toBe(7);
    expect(await numbers("/v1/search?q=4")).toEqual([4, 7]);
  });

  it("takes the words as words: punctuation never reaches the query parser", async () => {
    for (const q of ["(", '"', "*", "100%", "a AND (", "sign-in", "—"]) {
      expect((await store(`/v1/search?q=${encodeURIComponent(q)}`)).status).toBe(200);
    }
    expect((await fetch(`${base()}/v1/search?q=wristband`)).status).toBe(401);
    expect((await store("/v1/search")).status).toBe(400);
    expect((await store("/v1/search?q=wristband&nope=1")).status).toBe(400);
  });

  it("reads one repo alone, and stops at the limit", async () => {
    const mine = await found(`/v1/search?q=card&repo=${REPO}`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((card) => card.repo === REPO)).toBe(true);
    expect(await found("/v1/search?q=card&limit=1")).toHaveLength(1);
  });

  it("answers nothing for a word no card holds", async () => {
    expect(await found("/v1/search?q=nothingmatchesthis")).toEqual([]);
  });
});

describe("a card is filed under idea like any other area (collector#472)", () => {
  it("creates it with area idea and reads that area back", async () => {
    const answer = await create(cardOf({ title: "An idea worth a card", area: "idea" }));
    expect(answer.status).toBe(201);
    const { card } = await answer.json();
    expect(card.area).toBe("idea");
    const read = await store(`/v1/cards/${REPO}/${card.number}`);
    expect(read.status).toBe(200);
    expect((await read.json()).card.area).toBe("idea");
  });

  it("still refuses an area it does not know, with idea in the list it names", async () => {
    const refused = await create(cardOf({ area: "ideas" }));
    expect(refused.status).toBe(400);
    expect(JSON.stringify(await refused.json())).toContain("idea");
  });
});

describe("Collector's search box reads the store through its own route (collector#424)", () => {
  it("answers the cards a word finds", async () => {
    const answer = await route.GET(
      new Request(`http://${MAC}/api/card-search?q=wristband`, { headers: { host: MAC } }),
    );
    expect(answer.status).toBe(200);
    const { cards } = await answer.json();
    expect(cards.map((card: { repo: string; number: number }) => `${card.repo}#${card.number}`)).toEqual([`${REPO}#1`]);
  });

  it("wants a word, and answers this machine's own address only", async () => {
    expect((await route.GET(new Request(`http://${MAC}/api/card-search`, { headers: { host: MAC } }))).status).toBe(
      400,
    );
    const elsewhere = await route.GET(
      new Request("http://someone.example.com/api/card-search?q=wristband", {
        headers: { host: "someone.example.com" },
      }),
    );
    expect(elsewhere.status).toBe(403);
  });
});
