import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { applyMigrations } from "./migrate";
import * as schema from "./schema";

export const MIGRATIONS = join(import.meta.dir, "migrations");

export const DATA = join(import.meta.dir, "data");

export const openSqlite = (path: string): Database => {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path, { create: true });
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA foreign_keys = ON");
  applyMigrations(sqlite, MIGRATIONS);
  return sqlite;
};

export const openStore = (path: string) => drizzle(openSqlite(path), { schema });

export type Store = ReturnType<typeof openStore>;
