import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const RENUMBER = join(ROOT, "store", "renumber.ts");
const MIGRATIONS = join(ROOT, "store", "migrations");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const GIF = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

interface Booted {
  base: string;
  server: ChildProcess;
  output: () => string;
}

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

const boot = async (db: string, files: string): Promise<Booted> => {
  const port = await freePort();
  let output = "";
  const server = spawn("bun", [STORE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
      CARD_STORE_FILES: files,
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
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null && server.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answer = await fetch(`${base}/v1/cards`, { headers: { authorization: `Bearer ${WORKMAC}` } }).catch(
      () => null,
    );
    if (answer?.status === 200) return { base, server, output: () => output };
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const api = (base: string, path: string, init: RequestInit = {}) =>
  fetch(`${base}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const apiJson = async <T = Record<string, unknown>>(base: string, path: string, init: RequestInit = {}): Promise<T> => {
  const answer = await api(base, path, init);
  expect(answer.status, `${path}: ${answer.status}`).toBe(200);
  return (await answer.json()) as T;
};

const renumber = (db: string, files: string, args: string[]) =>
  spawnSync("bun", [RENUMBER, "--db", db, "--files", files, ...args], { encoding: "utf8" });

const raw = <T>(db: string, run: (sqlite: DatabaseSync) => T): T => {
  const sqlite = new DatabaseSync(db);
  try {
    sqlite.exec("PRAGMA busy_timeout = 5000");
    return run(sqlite);
  } finally {
    sqlite.close();
  }
};

const setPerRepo = (db: string): void => {
  raw(db, (sqlite) => sqlite.exec("UPDATE store_settings SET numbering = 'per-repo' WHERE id = 1"));
};

const settingsOf = (db: string) =>
  raw(db, (sqlite) => {
    const row = sqlite.prepare("SELECT numbering, next_number FROM store_settings WHERE id = 1").get() as {
      numbering: string;
      next_number: number;
    };
    return { numbering: row.numbering, nextNumber: Number(row.next_number) };
  });

const cardRows = (db: string) =>
  raw(db, (sqlite) =>
    (
      sqlite.prepare("SELECT id, repo, number, status, type, created_at FROM cards ORDER BY id").all() as {
        id: number;
        repo: string;
        number: number;
        status: string;
        type: string;
        created_at: number;
      }[]
    ).map((row) => ({ ...row })),
  );

const eventCount = (db: string) =>
  Number(
    raw(db, (sqlite) => {
      const row = sqlite.prepare("SELECT count(*) AS n FROM events").get() as { n: number };
      return row.n;
    }),
  );

const oldNames = (db: string) =>
  raw(db, (sqlite) =>
    (
      sqlite.prepare("SELECT repo, number, card_id FROM card_old_names ORDER BY id").all() as {
        repo: string;
        number: number;
        card_id: number;
      }[]
    ).map((row) => ({ ...row })),
  );

const imported = async (base: string, over: Record<string, unknown>) => {
  const body = {
    repo: "alpha/one",
    number: 1,
    title: "Card one",
    body: "a description",
    status: "ready-for-agent",
    priority: "P1",
    type: "feature",
    area: "agents",
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-01T10:00:00Z",
    who: "owner",
    ...over,
  };
  const answer = await api(base, "/v1/import", { method: "POST", body: JSON.stringify(body) });
  expect(answer.status, JSON.stringify(await answer.clone().json())).toBe(201);
  return ((await answer.json()) as { card: { id?: number; number: number } }).card;
};

const created = (base: string, repo: string, title = "A card made over the API") =>
  api(base, "/v1/cards", {
    method: "POST",
    body: JSON.stringify({
      repo,
      title,
      status: "needs-triage",
      priority: "P2",
      type: "feature",
      area: "agents",
      who: "owner",
    }),
  });

const madeNumbers = async (base: string, repos: string[]) => {
  const numbers: number[] = [];
  for (const repo of repos) {
    const answer = await created(base, repo);
    expect(answer.status).toBe(201);
    numbers.push(((await answer.json()) as { card: { number: number } }).card.number);
  }
  return numbers;
};

const legacyMigrations = (db: string, through?: string) => {
  const sqlite = new DatabaseSync(db);
  sqlite.exec("CREATE TABLE __migrations (name text PRIMARY KEY NOT NULL, at integer NOT NULL)");
  const files = readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .filter((file) => through === undefined || file <= through);
  for (const file of files) {
    sqlite.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
    sqlite.prepare("INSERT INTO __migrations (name, at) VALUES (?, ?)").run(file, Date.now());
  }
  return sqlite;
};

describe("a store's saved number mode (collector#73)", () => {
  let dir = "";
  let db = "";
  let files = "";
  let booted: Booted | undefined;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "collector-numbers-fresh-"));
    db = join(dir, "cards.db");
    files = join(dir, "files");
    booted = await boot(db, files);
    expect(settingsOf(db)).toEqual({ numbering: "one-sequence", nextNumber: 1 });
  }, 40_000);

  afterAll(() => {
    booted?.server.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it("starts a brand-new store in one sequence from 1 across every repo", async () => {
    expect(await madeNumbers(running(booted).base, ["alpha/one", "beta/two", "alpha/one"])).toEqual([1, 2, 3]);
    const first = await apiJson<{ cards: { repo: string; number: number }[] }>(
      running(booted).base,
      "/v1/cards/by-number/1",
    );
    expect(first.cards.map((card) => [card.repo, card.number])).toEqual([["alpha/one", 1]]);
    const filtered = await apiJson<{ cards: { repo: string; number: number }[] }>(
      running(booted).base,
      "/v1/cards?number=2",
    );
    expect(filtered.cards.map((card) => [card.repo, card.number])).toEqual([["beta/two", 2]]);
  });

  it("never hands one number to two creates at the same time", async () => {
    const answers = await Promise.all(
      Array.from({ length: 16 }, (_, index) =>
        created(running(booted).base, index % 2 === 0 ? "alpha/one" : "beta/two"),
      ),
    );
    expect(answers.every((answer) => answer.status === 201)).toBe(true);
    const numbers = await Promise.all(
      answers.map(async (answer) => ((await answer.json()) as { card: { number: number } }).card.number),
    );
    expect(new Set(numbers).size).toBe(16);
    expect([...numbers].sort((left, right) => left - right)).toEqual(
      Array.from({ length: 16 }, (_, index) => index + 4),
    );
    expect(await madeNumbers(running(booted).base, ["alpha/one"])).toEqual([20]);
  });

  it("refuses a number filter that is not a whole number, and a method by-number does not answer", async () => {
    expect((await api(running(booted).base, "/v1/cards?number=abc")).status).toBe(400);
    expect((await api(running(booted).base, "/v1/cards?number=0")).status).toBe(400);
    expect((await api(running(booted).base, "/v1/cards/by-number/1", { method: "DELETE" })).status).toBe(405);
  });
});

describe("an existing store keeps per-repo numbers after the upgrade (collector#73)", () => {
  let dir = "";
  let db = "";
  let files = "";
  let booted: Booted | undefined;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "collector-numbers-legacy-"));
    db = join(dir, "cards.db");
    files = join(dir, "files");
    const sqlite = legacyMigrations(db, "0015_proposal_source.sql");
    const at = Date.parse("2026-11-01T10:00:00.000Z");
    const add = sqlite.prepare(
      "INSERT INTO cards (repo, number, title, body, status, priority, type, area, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    add.run("alpha/one", 1, "Existing one", "", "ready-for-agent", "P1", "feature", "agents", at, at);
    add.run("beta/two", 1, "Existing two", "", "needs-triage", "P2", "bug", "ui", at, at);
    sqlite.close();
    booted = await boot(db, files);
  }, 40_000);

  afterAll(() => {
    booted?.server.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it("saves the per-repo mode, keeps each repo's numbers, and finds every card with one number", async () => {
    expect(settingsOf(db).numbering).toBe("per-repo");
    const both = await apiJson<{ cards: { repo: string; number: number }[] }>(
      running(booted).base,
      "/v1/cards/by-number/1",
    );
    expect(both.cards.map((card) => [card.repo, card.number])).toEqual([
      ["alpha/one", 1],
      ["beta/two", 1],
    ]);
    expect(await madeNumbers(running(booted).base, ["alpha/one", "beta/two", "gamma/three"])).toEqual([2, 2, 1]);
  });
});

describe("renumbering an existing store keeps every old name and link (collector#73)", () => {
  let dir = "";
  let db = "";
  let files = "";
  let booted: Booted | undefined;
  let eventsBefore = 0;
  let oldIds: number[] = [];

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "collector-numbers-switch-"));
    db = join(dir, "cards.db");
    files = join(dir, "files");
    booted = await boot(db, files);
    setPerRepo(db);
    const base = booted.base;
    await imported(base, {
      number: 1,
      title: "Oldest open",
      createdAt: "2026-11-01T10:00:00Z",
      updatedAt: "2026-11-01T10:00:00Z",
      comments: [{ who: "owner", at: "2026-11-01T12:00:00Z", body: "the first note" }],
    });
    await imported(base, {
      number: 2,
      title: "A slice with files",
      createdAt: "2026-11-02T10:00:00Z",
      updatedAt: "2026-11-02T10:00:00Z",
      status: "needs-triage",
      type: "bug",
      attachments: [{ name: "board.png", type: "image/png", data: PNG }],
      comments: [
        {
          who: "owner",
          at: "2026-11-02T12:00:00Z",
          body: "a comment with a file",
          attachments: [{ name: "flat.png", type: "image/png", data: PNG }],
        },
      ],
    });
    await imported(base, {
      number: 3,
      repo: "beta/two",
      title: "Blocked across repos",
      createdAt: "2026-11-03T10:00:00Z",
      updatedAt: "2026-11-03T10:00:00Z",
    });
    await imported(base, {
      number: 4,
      title: "Closed and left alone",
      createdAt: "2026-10-01T10:00:00Z",
      updatedAt: "2026-10-01T10:00:00Z",
      status: "closed",
    });
    await imported(base, {
      number: 5,
      repo: "beta/two",
      title: "Another repo with a file",
      createdAt: "2026-11-04T10:00:00Z",
      updatedAt: "2026-11-04T10:00:00Z",
      attachments: [{ name: "tiny.gif", type: "image/gif", data: GIF }],
    });
    const parent = await api(base, "/v1/cards/alpha/one/2/parent", {
      method: "PUT",
      body: JSON.stringify({ who: "owner", parent: "alpha/one#1" }),
    });
    expect(parent.status).toBe(200);
    const link = await api(base, "/v1/cards/beta/two/3", {
      method: "PATCH",
      body: JSON.stringify({ who: "owner", blockedBy: ["alpha/one#1"] }),
    });
    expect(link.status).toBe(200);
    const labels = await api(base, "/v1/cards/alpha/one/1", {
      method: "PATCH",
      body: JSON.stringify({ who: "owner", labels: ["ui-day", "waiting-check"] }),
    });
    expect(labels.status).toBe(200);
    eventsBefore = eventCount(db);
    oldIds = cardRows(db).map((card) => card.id);
  }, 40_000);

  afterAll(() => {
    booted?.server.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it("prints the old-to-new list on a dry run and changes nothing", () => {
    const before = cardRows(db);
    const beforeSettings = settingsOf(db);
    const beforeEvents = eventCount(db);
    const run = renumber(db, files, ["--start", "2001", "--dry-run"]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split("\n")).toEqual([
      "alpha/one#1 -> alpha/one#2001",
      "alpha/one#2 -> alpha/one#2002",
      "beta/two#3 -> beta/two#2003",
      "beta/two#5 -> beta/two#2004",
    ]);
    expect(cardRows(db)).toEqual(before);
    expect(settingsOf(db)).toEqual(beforeSettings);
    expect(eventCount(db)).toBe(beforeEvents);
    expect(oldNames(db)).toEqual([]);
    expect(existsSync(join(files, "alpha", "one", "2"))).toBe(true);
    expect(existsSync(join(files, "alpha", "one", "2002"))).toBe(false);
  });

  it("renumbers open cards oldest first, leaves closed cards alone, and moves their files", () => {
    const beforeCards = cardRows(db);
    const run = renumber(db, files, ["--start", "2001"]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split("\n")).toEqual([
      "alpha/one#1 -> alpha/one#2001",
      "alpha/one#2 -> alpha/one#2002",
      "beta/two#3 -> beta/two#2003",
      "beta/two#5 -> beta/two#2004",
    ]);
    expect(settingsOf(db)).toEqual({ numbering: "one-sequence", nextNumber: 2005 });
    const after = cardRows(db);
    expect(after.map((card) => [card.repo, card.number])).toEqual([
      ["alpha/one", 2001],
      ["alpha/one", 2002],
      ["beta/two", 2003],
      ["alpha/one", 4],
      ["beta/two", 2004],
    ]);
    expect(after.map((card) => card.created_at)).toEqual(beforeCards.map((card) => card.created_at));
    expect(after.map((card) => card.status)).toEqual(beforeCards.map((card) => card.status));
    expect(after.map((card) => card.type)).toEqual(beforeCards.map((card) => card.type));
    expect(oldNames(db)).toEqual([
      { repo: "alpha/one", number: 1, card_id: oldIds[0] },
      { repo: "alpha/one", number: 2, card_id: oldIds[1] },
      { repo: "beta/two", number: 3, card_id: oldIds[2] },
      { repo: "beta/two", number: 5, card_id: oldIds[4] },
    ]);
    expect(eventCount(db)).toBe(eventsBefore + 4);
    const movedEvents = raw(db, (sqlite) =>
      (
        sqlite
          .prepare(
            "SELECT e.card_id, e.who, e.old_value, e.new_value FROM events e WHERE e.field = 'number' ORDER BY e.id",
          )
          .all() as { card_id: number; who: string; old_value: string; new_value: string }[]
      ).map((row) => ({ ...row })),
    );
    expect(movedEvents).toEqual([
      { card_id: oldIds[0], who: "renumber", old_value: "1", new_value: "2001" },
      { card_id: oldIds[1], who: "renumber", old_value: "2", new_value: "2002" },
      { card_id: oldIds[2], who: "renumber", old_value: "3", new_value: "2003" },
      { card_id: oldIds[4], who: "renumber", old_value: "5", new_value: "2004" },
    ]);
    expect(existsSync(join(files, "alpha", "one", "1"))).toBe(false);
    expect(existsSync(join(files, "alpha", "one", "2"))).toBe(false);
    expect(readdirSync(join(files, "alpha", "one", "2002")).sort()).toEqual(["1.png", "2.png"]);
    expect(existsSync(join(files, "beta", "two", "5"))).toBe(false);
    expect(readdirSync(join(files, "beta", "two", "2004"))).toEqual(["3.gif"]);
  });

  it("answers an old name for reads and writes, with parents, slices, blockers, labels and files intact", async () => {
    const base = running(booted).base;
    const first = await apiJson<{
      card: {
        number: number;
        priority: string;
        labels: string[];
        subIssues: { repo: string; number: number; status: string }[];
      };
    }>(base, "/v1/cards/alpha/one/1");
    expect(first.card.number).toBe(2001);
    expect(first.card.labels).toEqual(["ui-day", "waiting-check"]);
    expect(first.card.subIssues.map((sub) => [sub.repo, sub.number, sub.status])).toEqual([
      ["alpha/one", 2002, "needs-triage"],
    ]);

    const second = await apiJson<{
      card: {
        number: number;
        parent: { repo: string; number: number };
        attachments: { id: number; name: string }[];
      };
    }>(base, "/v1/cards/alpha/one/2");
    expect(second.card.number).toBe(2002);
    expect(second.card.parent).toMatchObject({ repo: "alpha/one", number: 2001 });
    expect(second.card.attachments.map((file) => file.name)).toEqual(["board.png"]);
    const descFile = await api(base, `/v1/cards/alpha/one/2/attachments/${second.card.attachments[0].id}`);
    expect(descFile.status).toBe(200);
    expect(Buffer.from(await descFile.arrayBuffer()).toString("base64")).toBe(PNG);

    const comments = await apiJson<{
      comments: { body: string; attachments: { id: number; name: string }[] }[];
    }>(base, "/v1/cards/alpha/one/2/comments");
    expect(comments.comments.map((comment) => comment.body)).toEqual(["a comment with a file"]);
    expect(comments.comments[0].attachments.map((file) => file.name)).toEqual(["flat.png"]);
    const commentFile = await api(base, `/v1/cards/alpha/one/2/attachments/${comments.comments[0].attachments[0].id}`);
    expect(commentFile.status).toBe(200);
    expect(Buffer.from(await commentFile.arrayBuffer()).toString("base64")).toBe(PNG);

    const blocker = await apiJson<{
      card: { number: number; blockedBy: { repo: string; number: number; status: string }[] };
    }>(base, "/v1/cards/beta/two/3");
    expect(blocker.card.number).toBe(2003);
    expect(blocker.card.blockedBy).toMatchObject([{ repo: "alpha/one", number: 2001, status: "ready-for-agent" }]);

    const otherFile = await apiJson<{
      card: { number: number; attachments: { id: number; name: string }[] };
    }>(base, "/v1/cards/beta/two/5");
    expect(otherFile.card.number).toBe(2004);
    const gif = await api(base, `/v1/cards/beta/two/5/attachments/${otherFile.card.attachments[0].id}`);
    expect(gif.status).toBe(200);
    expect(Buffer.from(await gif.arrayBuffer()).toString("base64")).toBe(GIF);

    const closed = await apiJson<{ card: { number: number; status: string } }>(base, "/v1/cards/alpha/one/4");
    expect(closed.card).toMatchObject({ number: 4, status: "closed" });

    const eventList = await apiJson<{ events: { field: string; oldValue: string | null; newValue: string | null }[] }>(
      base,
      "/v1/cards/alpha/one/1/events",
    );
    const numberEvent = eventList.events.find((event) => event.field === "number");
    expect(numberEvent).toMatchObject({ oldValue: "1", newValue: "2001" });

    const patched = await api(base, "/v1/cards/alpha/one/1", {
      method: "PATCH",
      body: JSON.stringify({ who: "owner", priority: "P0" }),
    });
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as { card: { number: number; priority: string } };
    expect(patchedBody.card).toMatchObject({ number: 2001, priority: "P0" });

    const comment = await api(base, "/v1/cards/alpha/one/2/comments", {
      method: "POST",
      body: JSON.stringify({ who: "owner", body: "written through the old name" }),
    });
    expect(comment.status).toBe(200);
    const onNew = await apiJson<{ comments: { body: string }[] }>(base, "/v1/cards/alpha/one/2002/comments");
    expect(onNew.comments.map((one) => one.body)).toContain("written through the old name");
  });

  it("numbers the next card in any repo after the whole store, and finds a card by number alone", async () => {
    const base = running(booted).base;
    expect(await madeNumbers(base, ["alpha/one", "beta/two"])).toEqual([2005, 2006]);
    const byPath = await apiJson<{ cards: { repo: string; number: number }[] }>(base, "/v1/cards/by-number/2001");
    expect(byPath.cards.map((card) => [card.repo, card.number])).toEqual([["alpha/one", 2001]]);
    const byQuery = await apiJson<{ cards: { repo: string; number: number }[] }>(base, "/v1/cards?number=2001");
    expect(byQuery.cards.map((card) => [card.repo, card.number])).toEqual([["alpha/one", 2001]]);
  });

  it("refuses to run again on a store that was already moved", () => {
    const before = cardRows(db);
    const run = renumber(db, files, ["--start", "3001"]);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("already been moved");
    expect(cardRows(db)).toEqual(before);
  });
});

const stop = (server: ChildProcess) =>
  new Promise<void>((resolve) => {
    if (server.exitCode !== null || server.signalCode !== null) return resolve();
    server.once("exit", () => resolve());
    server.kill();
  });

const running = (booted: Booted | undefined): Booted => {
  if (!booted) throw new Error("the store is not running");
  return booted;
};

describe("the renumber script's refusals and its way back (collector#73)", () => {
  it("refuses a start that is not above every number, and a card with a live claim", async () => {
    const dir = mkdtempSync(join(tmpdir(), "collector-numbers-refuse-"));
    const db = join(dir, "cards.db");
    const files = join(dir, "files");
    const booted = await boot(db, files);
    try {
      setPerRepo(db);
      await imported(booted.base, { repo: "scratch/claim", number: 100, title: "Held card" });
      const low = renumber(db, files, ["--start", "100"]);
      expect(low.status).not.toBe(0);
      expect(low.stderr).toContain("must be above every number");
      expect(cardRows(db).map((card) => card.number)).toEqual([100]);

      const claimed = await api(booted.base, "/v1/cards/scratch/claim/100/claim", {
        method: "POST",
        body: JSON.stringify({ from: "ready-for-agent", to: "agent-in-progress", who: "owner" }),
      });
      expect(claimed.status).toBe(200);
      const held = renumber(db, files, ["--start", "2001"]);
      expect(held.status).not.toBe(0);
      expect(held.stderr).toContain("live claim");
      expect(cardRows(db).map((card) => card.number)).toEqual([100]);
      expect(settingsOf(db).numbering).toBe("per-repo");
      expect(oldNames(db)).toEqual([]);
    } finally {
      booted.server.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 40_000);

  it("leaves out every card being worked on with --skip-busy, and their old numbers keep working", async () => {
    const dir = mkdtempSync(join(tmpdir(), "collector-numbers-busy-"));
    const db = join(dir, "cards.db");
    const files = join(dir, "files");
    const booted = await boot(db, files);
    try {
      const base = booted.base;
      setPerRepo(db);
      const statuses = ["ready-for-agent", "ready-for-agent", "agent-in-progress", "verify-in-progress", "merging"];
      statuses.push("code-review", "needs-triage", "needs-triage", "closed");
      for (const [index, status] of statuses.entries()) {
        const at = `2026-11-0${index + 1}T10:00:00Z`;
        const attachments = index === 3 ? [{ name: "busy.png", type: "image/png", data: PNG }] : [];
        await imported(base, { number: index + 1, status, createdAt: at, updatedAt: at, attachments });
      }
      const claim = await api(base, "/v1/cards/alpha/one/2/claim", {
        method: "POST",
        body: JSON.stringify({ from: "ready-for-agent", to: "ready-for-agent", who: "owner" }),
      });
      expect(claim.status).toBe(200);
      for (const [number, label] of [
        [6, "agent-reviewing"],
        [7, "waiting-check"],
      ]) {
        const labelled = await api(base, `/v1/cards/alpha/one/${number}`, {
          method: "PATCH",
          body: JSON.stringify({ who: "owner", labels: [label] }),
        });
        expect(labelled.status).toBe(200);
      }

      const moves = ["alpha/one#1 -> alpha/one#2001", "alpha/one#8 -> alpha/one#2002"];
      const dry = renumber(db, files, ["--start", "2001", "--skip-busy", "--dry-run"]);
      expect(dry.status, dry.stderr).toBe(0);
      expect(dry.stdout.trim().split("\n")).toEqual(moves);
      const run = renumber(db, files, ["--start", "2001", "--skip-busy"]);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout.trim().split("\n")).toEqual(moves);
      expect(cardRows(db).map((card) => card.number)).toEqual([2001, 2, 3, 4, 5, 6, 7, 2002, 9]);
      expect(settingsOf(db)).toEqual({ numbering: "one-sequence", nextNumber: 2003 });
      expect(readdirSync(join(files, "alpha", "one", "4"))).toEqual(["1.png"]);

      const kept = await apiJson<{ card: { number: number } }>(base, "/v1/cards/alpha/one/3");
      expect(kept.card.number).toBe(3);
      const finished = await api(base, "/v1/cards/alpha/one/3", {
        method: "PATCH",
        body: JSON.stringify({ who: "owner", status: "closed" }),
      });
      expect(finished.status).toBe(200);
      expect(await madeNumbers(base, ["alpha/one", "beta/two"])).toEqual([2003, 2004]);
    } finally {
      booted.server.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 40_000);

  it("leaves the files and the database as they were when a folder move fails part way", async () => {
    const dir = mkdtempSync(join(tmpdir(), "collector-numbers-rollback-"));
    const db = join(dir, "cards.db");
    const files = join(dir, "files");
    const booted = await boot(db, files);
    try {
      setPerRepo(db);
      await imported(booted.base, {
        repo: "alpha/one",
        number: 1,
        title: "First file",
        createdAt: "2026-11-01T10:00:00Z",
        updatedAt: "2026-11-01T10:00:00Z",
        attachments: [{ name: "one.png", type: "image/png", data: PNG }],
      });
      await imported(booted.base, {
        repo: "alpha/one",
        number: 2,
        title: "Second file",
        createdAt: "2026-11-02T10:00:00Z",
        updatedAt: "2026-11-02T10:00:00Z",
        attachments: [{ name: "two.png", type: "image/png", data: PNG }],
      });
    } finally {
      await stop(booted.server);
    }
    try {
      mkdirSync(join(files, "alpha", "one", "2002"), { recursive: true });
      const sentinel = join(files, "alpha", "one", "2002", "keep.txt");
      writeFileSync(sentinel, "was here first");
      const before = cardRows(db);
      const beforeSettings = settingsOf(db);
      const beforeEvents = eventCount(db);
      const run = renumber(db, files, ["--start", "2001"]);
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("already exists");
      expect(cardRows(db)).toEqual(before);
      expect(settingsOf(db)).toEqual(beforeSettings);
      expect(eventCount(db)).toBe(beforeEvents);
      expect(oldNames(db)).toEqual([]);
      expect(existsSync(join(files, "alpha", "one", "1", "1.png"))).toBe(true);
      expect(existsSync(join(files, "alpha", "one", "2", "2.png"))).toBe(true);
      expect(existsSync(join(files, "alpha", "one", "2001"))).toBe(false);
      expect(readFileSync(sentinel, "utf8")).toBe("was here first");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
