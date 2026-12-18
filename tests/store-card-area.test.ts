import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { areaSchema, createSchema, typeSchema } from "@/store/fields";

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "store", "migrations");
const SEED = join(ROOT, "store", "seed.ts");
const dir = mkdtempSync(join(tmpdir(), "collector-card-area-"));
const db = join(dir, "cards.db");

const BEFORE_AREA = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql") && file < "0015")
  .sort();

const seedWith = (...args: string[]) =>
  spawnSync("bun", [SEED, ...args], { encoding: "utf8", env: { ...process.env, CARD_STORE_DB: db } });

const oldStore = () => {
  const sqlite = new DatabaseSync(db);
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("CREATE TABLE __migrations (name text PRIMARY KEY NOT NULL, at integer NOT NULL)");
  for (const file of BEFORE_AREA) {
    sqlite.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
    sqlite.prepare("INSERT INTO __migrations (name, at) VALUES (?, ?)").run(file, Date.now());
  }
  const at = Date.parse("2026-12-11T20:00:00.000Z");
  const add = sqlite.prepare(
    "INSERT INTO cards (id, repo, number, title, body, status, priority, type, area, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  add.run(1, "scratch/one", 1, "A card with no area", "seeded words", "needs-triage", "P2", "bug", null, at, at);
  add.run(2, "scratch/one", 2, "A card whose area is a type", "", "needs-triage", "P2", "feature", "feature", at, at);
  sqlite.prepare("INSERT INTO labels (card_id, label) VALUES (1, 'waiting-check')").run();
  sqlite
    .prepare(
      "INSERT INTO events (card_id, at, who, field, old_value, new_value) VALUES (1, ?, 'owner', 'card', NULL, NULL)",
    )
    .run(at);
  sqlite.prepare("INSERT INTO links (card_id, blocked_by_id, who, at) VALUES (2, 1, 'owner', ?)").run(at);
  sqlite.close();
};

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("a card's type is one of five, and its area is never a type", () => {
  it("reads type as bug, feature, enhancement, tech-debt or chore, and refuses security", () => {
    for (const type of ["bug", "feature", "enhancement", "tech-debt", "chore"]) {
      expect(typeSchema.safeParse(type).success).toBe(true);
    }
    expect(typeSchema.safeParse("security").success).toBe(false);
  });

  it("reads area as the seven parts of the business, and refuses bug and feature", () => {
    expect(areaSchema.options).toEqual(["seo", "growth", "ui", "security", "infra", "agents", "idea"]);
    expect(areaSchema.safeParse("feature").success).toBe(false);
    expect(areaSchema.safeParse("bug").success).toBe(false);
  });

  it("refuses a new card with no area", () => {
    const card = {
      repo: "example-org/collector",
      title: "A card",
      body: "",
      status: "needs-triage",
      priority: "P2",
      type: "feature",
      who: "owner",
    };
    expect(createSchema.safeParse(card).success).toBe(false);
    expect(createSchema.safeParse({ ...card, area: "ui" }).success).toBe(true);
  });
});

describe("the migration that makes area required", () => {
  it("gives a card with no area one, keeps every row that points at it, and then refuses a new card with none", () => {
    oldStore();
    const seeded = seedWith(
      "--repo",
      "scratch/one",
      "--number",
      "3",
      "--title",
      "A card made after the migration",
      "--status",
      "needs-triage",
      "--priority",
      "P2",
      "--type",
      "bug",
      "--area",
      "ui",
      "--who",
      "owner",
    );
    expect(seeded.status, seeded.stderr).toBe(0);

    const sqlite = new DatabaseSync(db);
    const areas = sqlite.prepare("SELECT id, area FROM cards ORDER BY id").all() as { id: number; area: string }[];
    expect(areas).toEqual([
      { id: 1, area: "infra" },
      { id: 2, area: "feature" },
      { id: 3, area: "ui" },
    ]);
    expect(sqlite.prepare("SELECT count(*) AS n FROM labels").get()).toEqual({ n: 1 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM events").get()).toEqual({ n: 2 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM links").get()).toEqual({ n: 1 });
    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(sqlite.prepare("SELECT rowid FROM cards_fts WHERE cards_fts MATCH 'seeded'").all()).toEqual([{ rowid: 1 }]);
    expect(() =>
      sqlite
        .prepare(
          "INSERT INTO cards (repo, number, title, status, priority, type, area, created_at, updated_at) VALUES ('scratch/one', 4, 'No area', 'needs-triage', 'P2', 'bug', NULL, 1, 1)",
        )
        .run(),
    ).toThrow(/NOT NULL constraint failed/);
    sqlite.close();
  });
});
