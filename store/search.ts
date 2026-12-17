import { inArray } from "drizzle-orm";
import { descriptionAttachmentsOf } from "./attachments";
import { blockedByOf, type Card, cardJson, labelsOf, parentOf, subIssuesOf } from "./cards";
import type { Store } from "./db";
import { cards } from "./schema";

const WORDS = /[\p{L}\p{N}]+/gu;

export const SEARCH_LIMIT_DEFAULT = 50;
export const SEARCH_LIMIT_MAX = 200;

export const matchOf = (q: string): string => (q.match(WORDS) ?? []).map((word) => `"${word}"*`).join(" ");

export interface SearchFilter {
  q: string;
  repo?: string;
  limit: number;
}

export const searchSql = (repo: boolean): string =>
  `SELECT rowid FROM cards_fts WHERE cards_fts MATCH ?${repo ? " AND repo = ?" : ""} ORDER BY rank LIMIT ?`;

const idsOf = (db: Store, match: string, repo: string | undefined, limit: number): number[] => {
  const params: (string | number)[] = repo ? [match, repo, limit] : [match, limit];
  const rows = db.$client.query(searchSql(Boolean(repo))).all(...(params as never[])) as { rowid: number }[];
  return rows.map((row) => row.rowid);
};

export const searchCards = (db: Store, filter: SearchFilter, now = Date.now()): Card[] => {
  const match = matchOf(filter.q);
  if (!match) return [];
  const ids = idsOf(db, match, filter.repo, filter.limit);
  if (!ids.length) return [];
  const rows = db.select().from(cards).where(inArray(cards.id, ids)).all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parents = parentOf(db, ids);
  const subs = subIssuesOf(db, ids);
  const blocked = blockedByOf(db, ids);
  const labelled = labelsOf(db, ids);
  const files = descriptionAttachmentsOf(db, ids);
  return ids
    .map((id) => byId.get(id))
    .filter((row) => row !== undefined)
    .map((row) =>
      cardJson(row, now, {
        parent: parents.get(row.id) ?? null,
        subIssues: subs.get(row.id) ?? [],
        blockedBy: blocked.get(row.id) ?? [],
        labels: labelled.get(row.id) ?? [],
        attachments: files.get(row.id) ?? [],
      }),
    );
};
