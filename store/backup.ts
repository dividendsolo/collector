import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Counts } from "./backup/docker";
import * as docker from "./backup/docker";
import * as plan from "./backup/plan";
import * as r2 from "./backup/r2";

const args = Bun.argv.slice(2);
const command = args[0];

const flag = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};

const stack = (): docker.Stack => ({
  image: Bun.env.CARDS_BACKUP_IMAGE ?? "oven/bun:1.4.1-alpine",
  volume: Bun.env.CARDS_BACKUP_VOLUME ?? "collector_cards",
  checkout: Bun.env.CARDS_BACKUP_CHECKOUT ?? join(import.meta.dir, ".."),
});

const database = (): string => Bun.env.CARDS_BACKUP_DB ?? "/data/cards.db";

const home = (): string => Bun.env.CARDS_BACKUP_DIR ?? join(homedir(), "backups", "card-store");

const nearest = (dbPath: string): string => {
  if (!existsSync(dbPath)) throw new Error(`no database at ${dbPath}`);
  return dbPath;
};

const count = (dbPath: string): Counts => {
  const db = new Database(nearest(dbPath), { readonly: true });
  try {
    const tables = new Set(
      db
        .query("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => (row as { name: string }).name),
    );
    const of = (table: string): number => {
      if (!tables.has(table)) return 0;
      const row = db.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number };
      return Number(row.n);
    };
    return { cards: of("cards"), events: of("events"), attachments: of("attachments") };
  } finally {
    db.close();
  }
};

const listFiles = (root: string): string[] => {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((entry) => statSync(join(root, entry)).isFile())
    .sort();
};

const line = (name: string, counts: Counts): string =>
  `${name}: cards ${counts.cards}, events ${counts.events}, attachments ${counts.attachments}`;

const same = (left: Counts, right: Counts): boolean =>
  left.cards === right.cards && left.events === right.events && left.attachments === right.attachments;

const snapshot = async (dbPath: string, out: string | undefined, toStdout: boolean): Promise<void> => {
  const target = out ?? join(tmpdir(), `cards-snapshot-${process.pid}.db`);
  rmSync(target, { force: true });
  const db = new Database(nearest(dbPath), { readwrite: true });
  try {
    db.run("PRAGMA busy_timeout = 30000");
    db.run("VACUUM INTO ?", [target]);
  } finally {
    db.close();
  }
  if (toStdout) {
    await Bun.write(Bun.stdout, Bun.file(target));
    rmSync(target, { force: true });
    return;
  }
  console.log(JSON.stringify(count(target)));
};

const requireKeys = (): void => {
  const missing = r2.missingKeys();
  if (missing.length)
    throw new Error(`${missing.join(", ")} not set; put them in ${Bun.env.R2_ENV_FILE ?? "~/.config/r2-backup.env"}`);
};

const sendFiles = async (work: string): Promise<number> => {
  const into = join(work, "files");
  if (!docker.copyFiles(stack(), into)) return 0;
  const known = new Set(await r2.keys(plan.ATTACHMENT_PREFIX));
  let sent = 0;
  for (const relative of listFiles(into)) {
    const key = plan.attachmentKey(relative);
    if (known.has(key)) continue;
    await r2.put(key, join(into, relative));
    sent += 1;
  }
  return sent;
};

const pruneDaily = async (): Promise<number> => {
  const stale = plan.staleDaily(await r2.keys("cards/"));
  for (const key of stale) await r2.remove(key);
  return stale.length;
};

const nightly = async (now: Date): Promise<void> => {
  requireKeys();
  const day = plan.utcDay(now);
  const work = mkdtempSync(join(tmpdir(), "cards-nightly-"));
  try {
    const dbFile = join(work, "cards.db");
    docker.snapshot(stack(), database(), dbFile);
    const bytes = statSync(dbFile).size;
    if (bytes < 1024) throw new Error(`the snapshot of ${database()} is only ${bytes} bytes, which is not a database`);
    const counts = count(dbFile);
    const manifest = join(work, "manifest.json");
    writeFileSync(manifest, `${JSON.stringify({ day, at: now.toISOString(), bytes, ...counts })}\n`);
    await r2.put(plan.databaseKey(day), dbFile);
    await r2.put(plan.manifestKey(day), manifest);
    const sent = await sendFiles(work);
    const pruned = await pruneDaily();
    console.log(
      `nightly: ${plan.databaseKey(day)} (${line("snapshot", counts)}, ${bytes} bytes), ${sent} file(s) sent, ${pruned} old key(s) deleted`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

const hourlyFiles = (dir: string): { name: string; modified: number }[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".db"))
        .map((name) => ({ name, modified: statSync(join(dir, name)).mtimeMs }))
    : [];

const hourly = async (now: Date): Promise<void> => {
  const dir = join(home(), "hourly");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, plan.hourlyName(now));
  docker.snapshot(stack(), database(), file);
  const bytes = statSync(file).size;
  if (bytes < 1024) throw new Error(`the copy at ${file} is only ${bytes} bytes, which is not a database`);
  const dropped = plan.staleHourly(hourlyFiles(dir), now.getTime());
  for (const name of dropped) rmSync(join(dir, name), { force: true });
  console.log(
    `hourly: ${file} (${line("copy", count(file))}, ${bytes} bytes), ${dropped.length} old copy(ies) removed`,
  );
};

const readManifest = async (day: string): Promise<Counts | null> => {
  const work = mkdtempSync(join(tmpdir(), "cards-manifest-"));
  try {
    const file = join(work, "manifest.json");
    await r2.download(plan.manifestKey(day), file);
    const held = JSON.parse(await Bun.file(file).text()) as Counts;
    return { cards: held.cards, events: held.events, attachments: held.attachments };
  } catch {
    return null;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

const restore = async (key: string | undefined): Promise<void> => {
  const days = plan.dailyDays(await r2.keys("cards/"));
  const chosen = key ?? (days[0] ? plan.databaseKey(days[0]) : "");
  const day = chosen ? plan.snapshotDay(chosen) : null;
  if (!day)
    throw new Error(
      key ? `${key} is not a daily snapshot key (cards/<day>/cards.db)` : "no daily snapshot under cards/ in R2 yet",
    );

  const dir = join(home(), "restore", day);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "cards.db");
  rmSync(file, { force: true });
  await r2.download(chosen, file);

  const restored = docker.countInScratch(stack(), dir);
  const manifest = await readManifest(day);
  let live: docker.Counts | null = null;
  let why = "";
  try {
    live = docker.countInVolume(stack(), database());
  } catch (error) {
    live = null;
    why = error instanceof Error ? error.message : String(error);
  }

  console.log(`restore: ${chosen} -> ${file}`);
  console.log(line("restored", restored));
  if (manifest) console.log(line("manifest", manifest));
  console.log(live ? line("live    ", live) : `live: not read (${why})`);
  if (manifest && !same(restored, manifest)) {
    throw new Error(
      `the restored copy does not hold what was backed up: ${line("restored", restored)} against ${line("manifest", manifest)}`,
    );
  }
  if (live && !same(restored, live)) {
    console.log(
      `restore: the live store holds ${live.cards} card(s) and the snapshot ${restored.cards}; the store has moved since that backup`,
    );
  }
  console.log("restore: ok");
};

const main = async (): Promise<void> => {
  process.umask(0o077);
  switch (command) {
    case "snapshot":
      return snapshot(flag("db") ?? "", flag("out"), args.includes("--stdout"));
    case "count":
      return console.log(JSON.stringify(count(flag("db") ?? "")));
    case "files":
      return console.log(JSON.stringify(listFiles(flag("root") ?? "/data/files")));
    case "nightly":
      return nightly(new Date());
    case "hourly":
      return hourly(new Date());
    case "restore":
      return restore(flag("key"));
    default:
      throw new Error(
        "usage: backup.ts snapshot|count|files|nightly|hourly|restore [--db path] [--out path] [--stdout] [--root path] [--key r2key]",
      );
  }
};

main().catch((error: unknown) => {
  console.error(`backup: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
