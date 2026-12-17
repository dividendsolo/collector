import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const APPLIED = "__migrations";

const appliedNames = (sqlite: Database): Set<string> => {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS ${APPLIED} (name text PRIMARY KEY NOT NULL, at integer NOT NULL)`);
  const rows = sqlite.query(`SELECT name FROM ${APPLIED}`).all() as { name: string }[];
  return new Set(rows.map((row) => row.name));
};

const orphaned = (sqlite: Database): string[] => {
  const rows = sqlite.query("PRAGMA foreign_key_check").all() as { table: string; rowid: number }[];
  return rows.map((row) => `${row.table}#${row.rowid}`);
};

export const applyMigrations = (sqlite: Database, folder: string): string[] => {
  const applied = appliedNames(sqlite);
  const files = readdirSync(folder)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const done: string[] = [];
  sqlite.exec("PRAGMA foreign_keys = OFF");
  try {
    for (const file of files) {
      if (applied.has(file)) continue;
      sqlite.exec("BEGIN");
      try {
        sqlite.exec(readFileSync(join(folder, file), "utf8"));
        sqlite.query(`INSERT INTO ${APPLIED} (name, at) VALUES (?, ?)`).run(file, Date.now());
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
      done.push(file);
    }
    const broken = orphaned(sqlite);
    if (broken.length) throw new Error(`a migration left rows with no card: ${broken.join(", ")}`);
  } finally {
    sqlite.exec("PRAGMA foreign_keys = ON");
  }
  return done;
};
