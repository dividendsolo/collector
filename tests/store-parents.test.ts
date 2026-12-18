import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const BACKUP = join(ROOT, "store", "backup.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });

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

const call = (path: string, init: RequestInit = {}, at = port) =>
  fetch(`http://127.0.0.1:${at}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const setParent = (repo: string, number: number, body: unknown) =>
  call(`/v1/cards/${repo}/${number}/parent`, { method: "PUT", body: JSON.stringify(body) });

const view = async (repo: string, number: number) => {
  const answer = await call(`/v1/cards/${repo}/${number}`);
  return (await answer.json()) as { card: Record<string, unknown> };
};

const parentOf = async (repo: string, number: number) => {
  const answer = await call(`/v1/cards/${repo}/${number}/parent`);
  return (await answer.json()) as { parent: { repo: string; number: number; status: string } | null };
};

const subIssuesOf = async (repo: string, number: number) => {
  const answer = await call(`/v1/cards/${repo}/${number}/sub-issues`);
  return (await answer.json()) as {
    subIssuesSummary: { total: number; completed: number };
    subIssues: { repo: string; number: number; title: string; status: string }[];
  };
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

const store = (path: string, port: number) =>
  spawn("bun", [STORE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: path,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

const ready = async (child: ChildProcess | undefined, at: number) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`the store exited with ${child.exitCode}: ${output}`);
    }
    const answered = await call("/v1/cards", {}, at)
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-cards-parents-"));
  db = join(dir, "cards.db");
  port = await freePort();
  server = store(db, port);
  server.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  server.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready(server, port);
  expect(seed("scratch/one", 1, "ready-for-agent").status).toBe(0);
  expect(seed("scratch/one", 2, "agent-in-progress").status).toBe(0);
  expect(seed("scratch/two", 7, "needs-triage").status).toBe(0);
  expect(seed("scratch/two", 8, "ready-for-agent").status).toBe(0);
});

afterAll(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("a card's parent (collector#620)", () => {
  it("sets it, across repos, and reads it on the write, the parent call, the view and the list", async () => {
    const written = await setParent("scratch/two", 7, { who: "owner", parent: "scratch/one#1" });
    expect(written.status).toBe(200);
    const answered = (await written.json()) as { card: { parent: unknown } };
    expect(answered.card.parent).toEqual({
      repo: "scratch/one",
      number: 1,
      title: "card 1",
      status: "ready-for-agent",
    });
    expect(await parentOf("scratch/two", 7)).toEqual({ parent: answered.card.parent });
    expect((await view("scratch/two", 7)).card.parent).toEqual(answered.card.parent);

    const listed = (await (await call("/v1/cards?repo=scratch/two")).json()) as {
      cards: { number: number; parent: unknown }[];
    };
    expect(listed.cards.find((card) => card.number === 7)?.parent).toEqual(answered.card.parent);

    const found = (await (await call("/v1/search?q=card&repo=scratch/two")).json()) as {
      cards: { number: number; parent: unknown }[];
    };
    expect(found.cards.find((card) => card.number === 7)?.parent).toEqual(answered.card.parent);

    const said = (await events("scratch/two", 7)).filter((event) => event.field === "parent");
    expect(said.map((event) => [event.oldValue, event.newValue])).toEqual([[null, "scratch/one#1"]]);
  });

  it("leaves the card alone when the same parent is set again", async () => {
    const before = (await view("scratch/two", 7)).card;
    const again = await setParent("scratch/two", 7, { who: "owner", parent: "scratch/one#1" });
    expect(again.status).toBe(200);
    const after = (await view("scratch/two", 7)).card;
    expect(after.updatedAt).toBe(before.updatedAt);
    expect((await events("scratch/two", 7)).filter((event) => event.field === "parent")).toHaveLength(1);
  });

  it("reads a parent's sub-cards with each sub-card's state, and counts the total and the completed", async () => {
    const linked = await setParent("scratch/one", 2, { who: "owner", parent: "scratch/one#1" });
    expect(linked.status).toBe(200);

    const read = await subIssuesOf("scratch/one", 1);
    expect(read.subIssuesSummary).toEqual({ total: 2, completed: 0 });
    expect(read.subIssues.map((sub) => [sub.repo, sub.number, sub.status])).toEqual([
      ["scratch/one", 2, "agent-in-progress"],
      ["scratch/two", 7, "needs-triage"],
    ]);

    const card = (await view("scratch/one", 1)).card;
    expect(card.subIssuesSummary).toEqual({ total: 2, completed: 0 });
    expect(card.subIssues).toEqual(read.subIssues);

    const closed = await call("/v1/cards/scratch/one/2", {
      method: "PATCH",
      body: JSON.stringify({ who: "owner", status: "closed" }),
    });
    expect(closed.status).toBe(200);
    expect((await subIssuesOf("scratch/one", 1)).subIssuesSummary).toEqual({ total: 2, completed: 1 });
    expect((await view("scratch/one", 1)).card.subIssuesSummary).toEqual({ total: 2, completed: 1 });
  });

  it("removes the parent with null, and writes one event each way", async () => {
    const cleared = await setParent("scratch/one", 2, { who: "owner", parent: null });
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { card: { parent: unknown } }).card.parent).toBeNull();
    expect(await parentOf("scratch/one", 2)).toEqual({ parent: null });
    expect((await view("scratch/one", 2)).card.parent).toBeNull();
    expect((await subIssuesOf("scratch/one", 1)).subIssuesSummary).toEqual({ total: 1, completed: 0 });

    const said = (await events("scratch/one", 2)).filter((event) => event.field === "parent");
    expect(said.map((event) => [event.oldValue, event.newValue])).toEqual([
      [null, "scratch/one#1"],
      ["scratch/one#1", null],
    ]);
  });

  it("refuses a card as its own parent, and a parent that would make a loop", async () => {
    const itself = await setParent("scratch/two", 8, { who: "owner", parent: "scratch/two#8" });
    expect(itself.status).toBe(400);
    expect(((await itself.json()) as { error: string }).error).toContain("its own parent");

    const loop = await setParent("scratch/one", 1, { who: "owner", parent: "scratch/two#7" });
    expect(loop.status).toBe(400);
    expect(((await loop.json()) as { error: string }).error).toContain("loop");

    expect((await view("scratch/one", 1)).card.parent).toBeNull();
    expect((await view("scratch/two", 8)).card.parent).toBeNull();
    expect((await events("scratch/one", 1)).filter((event) => event.field === "parent")).toHaveLength(0);
  });

  it("refuses a parent the store does not hold, writing nothing", async () => {
    const missing = await setParent("scratch/two", 8, { who: "owner", parent: "scratch/two#99" });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toContain("scratch/two#99");
    expect((await view("scratch/two", 8)).card.parent).toBeNull();
  });

  it("wants a card ref and a who, and names a card it does not hold", async () => {
    expect((await setParent("scratch/two", 8, { who: "owner", parent: "not a card" })).status).toBe(400);
    expect((await setParent("scratch/two", 8, { parent: "scratch/one#1" })).status).toBe(400);
    expect((await setParent("scratch/three", 1, { who: "owner", parent: null })).status).toBe(404);
    expect((await call("/v1/cards/scratch/three/1/parent")).status).toBe(404);
    expect((await call("/v1/cards/scratch/three/1/sub-issues")).status).toBe(404);
    expect((await call("/v1/cards/scratch/two/8/parent", { method: "POST" })).status).toBe(405);
    expect((await call("/v1/cards/scratch/two/8/sub-issues", { method: "PUT" })).status).toBe(405);
  });
});

describe("a restored copy of the store keeps the links (collector#620)", () => {
  it("keeps a card's parent and its sub-cards in the snapshot the backup takes", async () => {
    const copy = join(dir, "restored.db");
    const taken = spawnSync("bun", [BACKUP, "snapshot", "--db", db, "--out", copy], { encoding: "utf8" });
    expect(taken.status).toBe(0);
    expect(JSON.parse(taken.stdout)).toEqual({ cards: 4, events: 8, attachments: 0 });

    const restoredPort = await freePort();
    const restored = store(copy, restoredPort);
    try {
      await ready(restored, restoredPort);
      const read = (await (await call("/v1/cards/scratch/one/1", {}, restoredPort)).json()) as {
        card: { subIssuesSummary: unknown; subIssues: unknown };
      };
      expect(read.card.subIssuesSummary).toEqual({ total: 1, completed: 0 });
      expect(read.card.subIssues).toEqual([
        { repo: "scratch/two", number: 7, title: "card 7", status: "needs-triage" },
      ]);

      const parent = (await (await call("/v1/cards/scratch/two/7/parent", {}, restoredPort)).json()) as {
        parent: unknown;
      };
      expect(parent.parent).toEqual({
        repo: "scratch/one",
        number: 1,
        title: "card 1",
        status: "ready-for-agent",
      });
    } finally {
      restored.kill();
    }
  });
});
