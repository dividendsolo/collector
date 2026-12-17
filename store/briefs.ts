import { eq } from "drizzle-orm";
import { type BriefMarks, briefItems, cleanBriefMarks, emptyBriefMarks } from "../lib/briefs";
import type { Store } from "./db";
import { briefImports, briefMarks } from "./schema";

const IMPORT_SOURCE = "briefs.json";

type Row = typeof briefMarks.$inferSelect;

const parseDone = (raw: string): number[] => {
  try {
    return briefItems(JSON.parse(raw));
  } catch {
    return [];
  }
};

const find = (db: Store, key: string): Row | undefined =>
  db.select().from(briefMarks).where(eq(briefMarks.key, key)).get();

const marksFrom = (rows: Row[]): BriefMarks => {
  const marks = emptyBriefMarks();
  for (const row of [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    if (row.read) marks.read.push(row.key);
    if (row.archived) marks.archived.push(row.key);
    const done = parseDone(row.done);
    if (done.length) marks.done[row.key] = done;
  }
  return marks;
};

export interface BriefsSnapshot {
  marks: BriefMarks;
  imported: boolean;
}

const hasImport = (db: Store): boolean =>
  db.select().from(briefImports).where(eq(briefImports.source, IMPORT_SOURCE)).get() !== undefined;

export const briefsSnapshot = (db: Store): BriefsSnapshot => {
  const rows = db.select().from(briefMarks).all();
  return { marks: marksFrom(rows), imported: hasImport(db) || rows.length > 0 };
};

export const setBriefMark = (db: Store, key: string, change: { read?: boolean; archived?: boolean }): BriefMarks => {
  const held = find(db, key);
  const read = change.read === undefined ? (held?.read ?? 0) : change.read ? 1 : 0;
  const archived = change.archived === undefined ? (held?.archived ?? 0) : change.archived ? 1 : 0;
  if (held) db.update(briefMarks).set({ read, archived }).where(eq(briefMarks.key, key)).run();
  else db.insert(briefMarks).values({ key, read, archived, done: "[]" }).run();
  return briefsSnapshot(db).marks;
};

export const setBriefItem = (db: Store, key: string, item: number, done: boolean): BriefMarks => {
  db.transaction((tx) => {
    const held = tx.select().from(briefMarks).where(eq(briefMarks.key, key)).get();
    const others = parseDone(held?.done ?? "[]").filter((one) => one !== item);
    const next = JSON.stringify(done ? [...others, item].sort((a, b) => a - b) : others);
    if (held) tx.update(briefMarks).set({ done: next }).where(eq(briefMarks.key, key)).run();
    else tx.insert(briefMarks).values({ key, read: 0, archived: 0, done: next }).run();
  });
  return briefsSnapshot(db).marks;
};

export const importBriefMarks = (db: Store, input: unknown, at = Date.now()): BriefsSnapshot => {
  if (briefsSnapshot(db).imported) return briefsSnapshot(db);
  const marks = cleanBriefMarks(input);
  const keys = new Set([...marks.read, ...marks.archived, ...Object.keys(marks.done)]);
  db.transaction((tx) => {
    for (const key of keys) {
      tx.insert(briefMarks)
        .values({
          key,
          read: marks.read.includes(key) ? 1 : 0,
          archived: marks.archived.includes(key) ? 1 : 0,
          done: JSON.stringify(marks.done[key] ?? []),
        })
        .onConflictDoNothing()
        .run();
    }
    tx.insert(briefImports).values({ source: IMPORT_SOURCE, at }).onConflictDoNothing().run();
  });
  return briefsSnapshot(db);
};
