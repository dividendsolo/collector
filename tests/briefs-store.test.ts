import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer } from "@/lib/server/http";

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "store", "migrations");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const dir = mkdtempSync(join(tmpdir(), "collector-briefs-store-"));

let server: ReturnType<typeof spawn> | undefined;
let port = 0;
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

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const yes = await fetch(`http://127.0.0.1:${port}/v1/briefs`, { headers: bearer(WORKMAC) })
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (yes) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe("briefs marks migration (collector#588)", () => {
  it("runs every migration on a store with existing rows and keeps every row", () => {
    const db = join(dir, "old.db");
    const sqlite = new DatabaseSync(db);
    sqlite.exec("CREATE TABLE __migrations (name text PRIMARY KEY NOT NULL, at integer NOT NULL)");
    for (const file of readdirSync(MIGRATIONS)
      .filter((name) => name.endsWith(".sql") && name < "0015_area_not_null.sql")
      .sort()) {
      sqlite.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
      sqlite.prepare("INSERT INTO __migrations (name, at) VALUES (?, ?)").run(file, Date.now());
    }
    const at = Date.parse("2026-12-01T00:00:00.000Z");
    sqlite
      .prepare(
        "INSERT INTO cards (repo, number, title, body, status, priority, type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("example-org/collector", 1, "A card", "the notes", "needs-triage", "P2", "feature", at, at);
    sqlite
      .prepare(
        "INSERT INTO cards (repo, number, title, body, status, priority, type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("example-org/collector", 2, "Another card", "", "blocked", "P1", "bug", at, at);
    sqlite
      .prepare(
        "INSERT INTO events (card_id, at, who, field, old_value, new_value) VALUES (1, ?, 'owner', 'comment', NULL, ?)",
      )
      .run(at, "a comment");
    sqlite.prepare("INSERT INTO labels (card_id, label) VALUES (1, 'kind:agents')").run();
    sqlite.prepare("INSERT INTO repo_floors (repo, floor) VALUES (?, 3)").run("example-org/collector");
    sqlite
      .prepare(
        "INSERT INTO attachments (card_id, comment_id, name, type, size, who, at) VALUES (1, NULL, 'shot.png', 'image/png', 4, 'owner', ?)",
      )
      .run(at);
    sqlite
      .prepare(
        "INSERT INTO proposals (id, client, title, amount, currency, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("8f2c1c4e-0000-4000-8000-000000000001", "Acme", "A proposal", 5000, "USD", "pending", at, at);
    sqlite.close();

    const ran = spawnSync(
      "bun",
      [
        "-e",
        `import { openSqlite } from ${JSON.stringify(join(ROOT, "store", "db.ts"))}; openSqlite(${JSON.stringify(db)}).close();`,
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(ran.status, ran.stderr).toBe(0);

    const after = new DatabaseSync(db);
    const count = (table: string) => (after.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(count("cards")).toBe(2);
    expect(count("events")).toBe(1);
    expect(count("labels")).toBe(1);
    expect(count("repo_floors")).toBe(1);
    expect(count("attachments")).toBe(1);
    expect(count("proposals")).toBe(1);
    expect(after.prepare("SELECT name FROM __migrations WHERE name = ?").get("0015_briefs_marks.sql")).toBeDefined();
    expect(count("brief_marks")).toBe(0);
    after.close();
  });
});

describe("briefs marks in the card store (collector#588)", () => {
  let config = "";

  beforeAll(async () => {
    port = await freePort();
    config = join(dir, "config.json");
    writeFileSync(config, JSON.stringify({ store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" } }));
    server = spawn("bun", [join(ROOT, "store", "server.ts")], {
      env: {
        ...process.env,
        CARD_STORE_KEYS: KEYS,
        CARD_STORE_DB: join(dir, "cards.db"),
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
  });

  it("archives through one store client and a second client reads it archived with no restart", async () => {
    const env = { ...process.env, COLLECTOR_CONFIG: config, CARD_STORE_KEY: WORKMAC };
    const client = (script: string) => spawnSync("bun", ["-e", script], { cwd: ROOT, encoding: "utf8", env });
    const module = JSON.stringify(join(ROOT, "lib", "server", "briefs-store.ts"));

    const before = client(
      `import { briefsSnapshot } from ${module}; (async () => { console.log(JSON.stringify(await briefsSnapshot())); })();`,
    );
    expect(before.status, before.stderr).toBe(0);
    expect(JSON.parse(before.stdout).marks.archived).toEqual([]);

    const archive = client(
      `import { setBriefMark } from ${module}; (async () => { const marks = await setBriefMark("buildbox/2026-12-01T000000Z-lead-watch-aaaaaa.md", { archived: true }); console.log(JSON.stringify(marks)); })();`,
    );
    expect(archive.status, archive.stderr).toBe(0);
    expect(JSON.parse(archive.stdout).archived).toEqual(["buildbox/2026-12-01T000000Z-lead-watch-aaaaaa.md"]);

    const after = client(
      `import { briefsSnapshot } from ${module}; (async () => { console.log(JSON.stringify(await briefsSnapshot())); })();`,
    );
    expect(after.status, after.stderr).toBe(0);
    expect(JSON.parse(after.stdout).marks.archived).toEqual(["buildbox/2026-12-01T000000Z-lead-watch-aaaaaa.md"]);

    const answer = await fetch(`http://127.0.0.1:${port}/v1/briefs`, { headers: bearer(WORKMAC) });
    expect(answer.status).toBe(200);
  });

  it("keeps one set of marks when imported twice and does not re-apply the file", async () => {
    const second = join(dir, "second.db");
    const secondDir = mkdtempSync(join(tmpdir(), "collector-briefs-second-"));
    const secondConfig = join(secondDir, "config.json");
    const secondPort = await freePort();
    writeFileSync(
      secondConfig,
      JSON.stringify({ store: { url: `http://127.0.0.1:${secondPort}`, key: "CARD_STORE_KEY" } }),
    );
    const store = spawn("bun", [join(ROOT, "store", "server.ts")], {
      env: {
        ...process.env,
        CARD_STORE_KEYS: KEYS,
        CARD_STORE_DB: second,
        CARD_STORE_PORT: String(secondPort),
        CARD_STORE_HOST: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      for (let attempt = 0; attempt < 60; attempt++) {
        const yes = await fetch(`http://127.0.0.1:${secondPort}/v1/briefs`, { headers: bearer(WORKMAC) })
          .then((r) => r.status === 200)
          .catch(() => false);
        if (yes) break;
        await new Promise((done) => setTimeout(done, 200));
      }
      const env = { ...process.env, COLLECTOR_CONFIG: secondConfig, CARD_STORE_KEY: WORKMAC };
      const module = JSON.stringify(join(ROOT, "lib", "server", "briefs-store.ts"));
      const fixture = JSON.stringify({
        read: ["m/a.md"],
        archived: ["m/b.md"],
        done: { "m/a.md": [2, 0, 2] },
      });
      const first = spawnSync(
        "bun",
        [
          "-e",
          `import { importBriefMarks, briefsSnapshot } from ${module}; (async () => { console.log(JSON.stringify(await importBriefMarks(${fixture}))); console.log(JSON.stringify(await briefsSnapshot())); })();`,
        ],
        { cwd: ROOT, encoding: "utf8", env },
      );
      expect(first.status, first.stderr).toBe(0);
      const lines = first.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(lines[0].marks).toEqual({ read: ["m/a.md"], archived: ["m/b.md"], done: { "m/a.md": [0, 2] } });
      expect(lines[1].marks).toEqual(lines[0].marks);
      expect(lines[1].imported).toBe(true);

      const unarchive = spawnSync(
        "bun",
        [
          "-e",
          `import { setBriefMark } from ${module}; (async () => { console.log(JSON.stringify(await setBriefMark("m/b.md", { archived: false }))); })();`,
        ],
        { cwd: ROOT, encoding: "utf8", env },
      );
      expect(unarchive.status, unarchive.stderr).toBe(0);

      const again = spawnSync(
        "bun",
        [
          "-e",
          `import { importBriefMarks } from ${module}; (async () => { console.log(JSON.stringify(await importBriefMarks(${fixture}))); })();`,
        ],
        { cwd: ROOT, encoding: "utf8", env },
      );
      expect(again.status, again.stderr).toBe(0);
      expect(JSON.parse(again.stdout).marks).toEqual({
        read: ["m/a.md"],
        archived: [],
        done: { "m/a.md": [0, 2] },
      });
    } finally {
      store.kill();
      rmSync(secondDir, { recursive: true, force: true });
    }
  });
});
