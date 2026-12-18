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
  return ((await answer.json()) as { events: { field: string; oldValue: string | null; newValue: string | null }[] })
    .events;
};

const seed = (repo: string, number: number, status: string) =>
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
      status,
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
  dir = mkdtempSync(join(tmpdir(), "collector-cards-links-"));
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
  expect(seed("scratch/one", 1, "ready-for-agent").status).toBe(0);
  expect(seed("scratch/two", 7, "needs-triage").status).toBe(0);
  expect(seed("scratch/two", 8, "ready-for-agent").status).toBe(0);
});

afterAll(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("a card's blockers (collector#426)", () => {
  it("names the cards that block it, across repos, on the view and the list", async () => {
    const written = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/two#7"] });
    expect(written.status).toBe(200);
    const answered = (await written.json()) as { card: { blockedBy: unknown } };
    expect(answered.card.blockedBy).toEqual([
      { repo: "scratch/two", number: 7, title: "card 7", status: "needs-triage" },
    ]);

    expect((await view("scratch/one", 1)).card.blockedBy).toEqual(answered.card.blockedBy);

    const listed = (await (await call("/v1/cards?repo=scratch/one")).json()) as {
      cards: { number: number; blockedBy: unknown }[];
    };
    expect(listed.cards.find((card) => card.number === 1)?.blockedBy).toEqual(answered.card.blockedBy);

    const found = (await (await call("/v1/search?q=card&repo=scratch/one")).json()) as {
      cards: { number: number; blockedBy: unknown }[];
    };
    expect(found.cards.find((card) => card.number === 1)?.blockedBy).toEqual(answered.card.blockedBy);
  });

  it("takes the whole set, so a blocker can be added, replaced and cleared", async () => {
    const two = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/two#7", "scratch/two#8"] });
    expect(two.status).toBe(200);
    expect(((await two.json()) as { card: { blockedBy: { number: number }[] } }).card.blockedBy).toHaveLength(2);

    const same = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/two#07", "scratch/two#08"] });
    expect(
      ((await same.json()) as { card: { blockedBy: { number: number }[] } }).card.blockedBy.map((link) => link.number),
    ).toEqual([7, 8]);

    const one = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/two#8"] });
    const card = ((await one.json()) as { card: { blockedBy: { number: number }[] } }).card;
    expect(card.blockedBy.map((link) => link.number)).toEqual([8]);

    const cleared = await write("scratch/one", 1, { who: "owner", blockedBy: [] });
    expect(((await cleared.json()) as { card: { blockedBy: unknown[] } }).card.blockedBy).toEqual([]);

    const said = await events("scratch/one", 1);
    const links = said.filter((event) => event.field === "blocked-by");
    expect(links.map((event) => [event.oldValue, event.newValue])).toEqual([
      [null, "scratch/two#7"],
      [null, "scratch/two#8"],
      ["scratch/two#7", null],
      ["scratch/two#8", null],
    ]);
  });

  it("refuses a blocker the store does not hold, and a card that blocks itself, writing nothing", async () => {
    const missing = await write("scratch/one", 1, {
      who: "owner",
      status: "needs-info",
      blockedBy: ["scratch/two#99"],
    });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toContain("scratch/two#99");

    const before = (await view("scratch/one", 1)).card;
    expect(before.status).toBe("ready-for-agent");
    expect(before.blockedBy).toEqual([]);

    const itself = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/one#1"] });
    expect(itself.status).toBe(400);
    expect(((await itself.json()) as { error: string }).error).toContain("itself");
  });

  it("leaves the blockers alone when the body names no blockedBy (collector#458)", async () => {
    const linked = await write("scratch/one", 1, { who: "owner", blockedBy: ["scratch/two#7"] });
    expect(linked.status).toBe(200);
    expect(
      ((await linked.json()) as { card: { blockedBy: { number: number }[] } }).card.blockedBy.map(
        (link) => link.number,
      ),
    ).toEqual([7]);

    const before = (await events("scratch/one", 1)).filter((event) => event.field === "blocked-by").length;

    const moved = await write("scratch/one", 1, { who: "owner", status: "needs-info" });
    expect(moved.status).toBe(200);
    const card = ((await moved.json()) as { card: { status: string; blockedBy: { number: number }[] } }).card;
    expect(card.status).toBe("needs-info");
    expect(card.blockedBy.map((link) => link.number)).toEqual([7]);

    expect((await view("scratch/one", 1)).card.blockedBy).toEqual(card.blockedBy);

    const after = (await events("scratch/one", 1)).filter((event) => event.field === "blocked-by").length;
    expect(after).toBe(before);
  });
});

describe("a card's not-before (collector#426)", () => {
  it("keeps the date, the status it moves to and the reason, and clears it", async () => {
    const dated = await write("scratch/two", 8, {
      who: "owner",
      notBefore: { at: "2026-12-05", status: "ready-for-agent", reason: "waiting on the store" },
    });
    expect(dated.status).toBe(200);
    expect(((await dated.json()) as { card: { notBefore: unknown } }).card.notBefore).toEqual({
      at: "2026-12-05",
      status: "ready-for-agent",
      reason: "waiting on the store",
    });
    expect((await view("scratch/two", 8)).card.notBefore).toEqual({
      at: "2026-12-05",
      status: "ready-for-agent",
      reason: "waiting on the store",
    });

    const timed = await write("scratch/two", 8, {
      who: "owner",
      notBefore: { at: "2026-12-05T14:30", status: "needs-info", reason: "a call at 2:30" },
    });
    expect(((await timed.json()) as { card: { notBefore: { at: string } } }).card.notBefore.at).toBe(
      "2026-12-05T14:30",
    );

    const cleared = await write("scratch/two", 8, { who: "owner", notBefore: null });
    expect(((await cleared.json()) as { card: { notBefore: unknown } }).card.notBefore).toBeNull();

    const said = (await events("scratch/two", 8)).filter((event) => event.field === "not-before");
    expect(JSON.parse(said[0].newValue ?? "null")).toEqual({
      at: "2026-12-05",
      status: "ready-for-agent",
      reason: "waiting on the store",
    });
    expect(said.at(-1)?.newValue).toBeNull();
  });

  it("refuses a date it cannot read, a target outside the list and a schedule with no reason", async () => {
    const bodies = [
      { who: "owner", notBefore: { at: "2026-02-31", status: "ready-for-agent", reason: "a day that is not" } },
      { who: "owner", notBefore: { at: "next tuesday", status: "ready-for-agent", reason: "no date at all" } },
      { who: "owner", notBefore: { at: "2026-12-05 14:30", status: "ready-for-agent", reason: "an off shape" } },
      { who: "owner", notBefore: { at: "2026-12-05", status: "made-up", reason: "a lane that is not" } },
      { who: "owner", notBefore: { at: "2026-12-05", status: "ready-for-agent", reason: "   " } },
    ];
    for (const body of bodies) {
      const refused = await write("scratch/two", 8, body);
      expect(refused.status).toBe(400);
    }
    const before = await write("scratch/two", 8, {
      who: "owner",
      status: "needs-info",
      notBefore: { at: "2026-02-31", status: "ready-for-agent", reason: "a day that is not" },
    });
    expect(before.status).toBe(400);
    const card = (await view("scratch/two", 8)).card;
    expect(card.notBefore).toBeNull();
    expect(card.status).toBe("ready-for-agent");
  });
});
