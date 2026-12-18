import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as plan from "../store/backup/plan";

const ROOT = process.cwd();
const BACKUP = join(ROOT, "store", "backup.ts");
const SEED = join(ROOT, "store", "seed.ts");
const SERVER = join(ROOT, "store", "server.ts");
const KEYS = JSON.stringify({ workmac: "0123456789abcdef0123456789abcdef" });

let dir = "";
let db = "";

const bun = (args: string[], env: Record<string, string> = {}) =>
  spawnSync("bun", args, { encoding: "utf8", env: { ...process.env, ...env } });

const seed = (number: number, title: string) =>
  bun(
    [
      SEED,
      "--repo",
      "scratch/one",
      "--number",
      String(number),
      "--title",
      title,
      "--status",
      "ready-for-agent",
      "--priority",
      "P1",
      "--type",
      "feature",
      "--area",
      "agents",
      "--who",
      "tester",
    ],
    { CARD_STORE_DB: db, CARD_STORE_KEYS: KEYS },
  );

const countOf = (path: string) => {
  const ran = bun([BACKUP, "count", "--db", path]);
  expect(ran.stderr).toBe("");
  expect(ran.status).toBe(0);
  return JSON.parse(ran.stdout);
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "collector-backup-"));
  db = join(dir, "cards.db");
  expect(seed(1, "One card").status).toBe(0);
  expect(seed(2, "Two card").status).toBe(0);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the backup's key names and windows", () => {
  it("names a day's snapshot and its manifest, and an attachment by its own path", () => {
    expect(plan.utcDay(new Date("2026-12-03T21:29:00Z"))).toBe("2026-12-03");
    expect(plan.utcHour(new Date("2026-12-03T05:07:00Z"))).toBe("2026-12-03T05");
    expect(plan.databaseKey("2026-12-03")).toBe("cards/2026-12-03/cards.db");
    expect(plan.manifestKey("2026-12-03")).toBe("cards/2026-12-03/manifest.json");
    expect(plan.attachmentKey("collector/428/7.png")).toBe("cards/files/collector/428/7.png");
    expect(plan.hourlyName(new Date("2026-12-03T05:07:00Z"))).toBe("cards-2026-12-03T05.db");
  });

  it("keeps the newest 30 days of snapshots and never touches an attachment", () => {
    const days = Array.from({ length: 32 }, (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`);
    const keys = [
      ...days.flatMap((day) => [plan.databaseKey(day), plan.manifestKey(day)]),
      "cards/files/collector/428/7.png",
    ];
    const stale = plan.staleDaily(keys);
    expect(stale).toHaveLength(4);
    expect(stale).toEqual(
      expect.arrayContaining([
        plan.databaseKey("2026-11-01"),
        plan.databaseKey("2026-11-02"),
        plan.manifestKey("2026-11-01"),
        plan.manifestKey("2026-11-02"),
      ]),
    );
    expect(stale).not.toContain("cards/files/collector/428/7.png");
    expect(plan.staleDaily(keys)).not.toContain(plan.databaseKey("2026-11-03"));
  });

  it("drops an hourly copy once it is a day old", () => {
    const now = Date.parse("2026-12-03T09:00:00Z");
    const files = [
      { name: "cards-2026-12-02T09.db", modified: now - 24 * 60 * 60 * 1000 - 1 },
      { name: "cards-2026-12-03T08.db", modified: now - 60 * 60 * 1000 },
    ];
    expect(plan.staleHourly(files, now)).toEqual(["cards-2026-12-02T09.db"]);
  });
});

describe("a snapshot of a database the store is still writing", () => {
  let port = 0;
  let server: ReturnType<typeof spawn> | undefined;

  beforeAll(async () => {
    port = await new Promise<number>((resolve, reject) => {
      const probe = createServer();
      probe.on("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address();
        resolve(typeof address === "object" && address ? address.port : 0);
        probe.close();
      });
    });
    server = spawn("bun", [SERVER], {
      env: {
        ...process.env,
        CARD_STORE_KEYS: KEYS,
        CARD_STORE_DB: db,
        CARD_STORE_PORT: String(port),
        CARD_STORE_HOST: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (let attempt = 0; attempt < 60; attempt++) {
      const answered = await fetch(`http://127.0.0.1:${port}/v1/cards`, {
        headers: { authorization: `Bearer ${JSON.parse(KEYS).workmac}` },
      })
        .then((answer) => answer.status === 200)
        .catch(() => false);
      if (answered) return;
      await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error("the store did not answer");
  }, 30_000);

  afterAll(() => {
    server?.kill();
  });

  it("copies it to one file that holds every row and needs no journal", () => {
    const copy = join(dir, "snapshot.db");
    const ran = bun([BACKUP, "snapshot", "--db", db, "--out", copy]);
    expect(ran.stderr).toBe("");
    expect(ran.status).toBe(0);
    expect(existsSync(`${copy}-wal`)).toBe(false);
    expect(existsSync(`${copy}-shm`)).toBe(false);
    expect(JSON.parse(ran.stdout)).toEqual(countOf(db));
    expect(countOf(copy)).toEqual({ cards: 2, events: 2, attachments: 0 });
  });

  it("streams the same copy to stdout, which is how the container hands it over", () => {
    const ran = spawnSync("bun", [BACKUP, "snapshot", "--db", db, "--stdout"]);
    expect(ran.status).toBe(0);
    const streamed = join(dir, "streamed.db");
    writeFileSync(streamed, ran.stdout);
    expect(countOf(streamed)).toEqual({ cards: 2, events: 2, attachments: 0 });
  });
});

describe("the files an attachment folder holds", () => {
  it("lists each file by its path under the folder, and nothing for a folder that is not there", () => {
    const root = join(dir, "files");
    mkdirSync(join(root, "collector", "428"), { recursive: true });
    writeFileSync(join(root, "collector", "428", "7.png"), "png");
    const ran = bun([BACKUP, "files", "--root", root]);
    expect(ran.status).toBe(0);
    expect(JSON.parse(ran.stdout)).toEqual(["collector/428/7.png"]);
    expect(JSON.parse(bun([BACKUP, "files", "--root", join(dir, "absent")]).stdout)).toEqual([]);
  });
});

describe("the backup without its R2 keys", () => {
  const bare = {
    R2_ENV_FILE: join(tmpdir(), "no-such-r2.env"),
    R2_ACCESS_KEY_ID: "",
    R2_SECRET_ACCESS_KEY: "",
    R2_ENDPOINT: "",
    R2_BUCKET: "",
  };

  it("refuses to start the nightly and names the file the keys belong in", () => {
    const ran = bun([BACKUP, "nightly"], bare);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain("R2_ACCESS_KEY_ID");
    expect(ran.stderr).toContain("no-such-r2.env");
  });

  it("refuses to run the restore with no bucket to read from", () => {
    const ran = bun([BACKUP, "restore"], bare);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain("R2_BUCKET");
  });
});
