import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { WORKING_STATUS } from "../lib/card-store";
import { attachmentsForCards } from "./attachments";
import {
  blockedRows,
  blockingQuery,
  type CardFilter,
  cardQuery,
  claimQuery,
  dueQuery,
  insertCard,
  labelsQuery,
  listQuery,
  parentQuery,
  renewQuery,
  subIssuesQuery,
} from "./cards";
import { commentsQuery, feedQuery } from "./comments";
import { openSqlite } from "./db";
import { eventsQuery } from "./events";
import { oldNameQuery } from "./names";
import * as schema from "./schema";
import { searchSql } from "./search";

export const fullScan = (detail: string) =>
  /\bSCAN\b/.test(detail) && !/USING/.test(detail) && !/VIRTUAL TABLE/.test(detail);

const QUERIES: { name: string; filter: CardFilter }[] = [
  { name: "list every card", filter: { limit: 200, offset: 0 } },
  { name: "list one repo", filter: { repo: "scratch/one", limit: 200, offset: 0 } },
  { name: "find one number", filter: { number: 3, limit: 200, offset: 0 } },
  { name: "list one status", filter: { status: "ready-for-agent", limit: 200, offset: 0 } },
  {
    name: "list one status and priority",
    filter: { status: "ready-for-agent", priority: "P1", limit: 200, offset: 0 },
  },
  {
    name: "list one repo and status",
    filter: { repo: "scratch/one", status: "ready-for-agent", limit: 200, offset: 0 },
  },
];

interface CheckedQuery {
  name: string;
  sql: string;
  params: unknown[];
}

const buildQueries = (sqlite: Database): CheckedQuery[] => {
  const db = drizzle(sqlite, { schema });
  const checked = QUERIES.map((query) => {
    const built = listQuery(db, query.filter).toSQL();
    return { name: query.name, sql: built.sql, params: built.params as unknown[] };
  });
  const one = cardQuery(db, "scratch/one", 3).toSQL();
  const oldName = oldNameQuery(db, "scratch/one", 3).toSQL();
  const history = eventsQuery(db, "scratch/one", 3).toSQL();
  const comments = commentsQuery(db, 3).toSQL();
  const feed = feedQuery(db, "**Message from", 50).toSQL();
  const files = attachmentsForCards(db, [3]).toSQL();
  const now = Date.now();
  const claim = claimQuery(
    db,
    "scratch/one",
    3,
    { from: "ready-for-agent", to: WORKING_STATUS, who: "check", holder: "check" },
    now,
  ).toSQL();
  const renew = renewQuery(db, "scratch/one", 3, "check", now).toSQL();
  const blockers = blockedRows(db, [3]).toSQL();
  const blocking = blockingQuery(db, 3).toSQL();
  const parent = parentQuery(db, [3]).toSQL();
  const subs = subIssuesQuery(db, [3]).toSQL();
  const carriedLabels = labelsQuery(db, [3]).toSQL();
  const due = dueQuery(db, "2026-12-05").toSQL();
  return [
    ...checked,
    { name: "view one card", sql: one.sql, params: one.params as unknown[] },
    { name: "read one card by its old name", sql: oldName.sql, params: oldName.params as unknown[] },
    { name: "claim one card", sql: claim.sql, params: claim.params as unknown[] },
    { name: "renew one card", sql: renew.sql, params: renew.params as unknown[] },
    { name: "read one card's history", sql: history.sql, params: history.params as unknown[] },
    { name: "read one card's blockers", sql: blockers.sql, params: blockers.params as unknown[] },
    { name: "read the cards one card blocks", sql: blocking.sql, params: blocking.params as unknown[] },
    { name: "read one card's parent", sql: parent.sql, params: parent.params as unknown[] },
    { name: "read the cards one card is a parent of", sql: subs.sql, params: subs.params as unknown[] },
    { name: "read one card's labels", sql: carriedLabels.sql, params: carriedLabels.params as unknown[] },
    { name: "read the cards due by a date", sql: due.sql, params: due.params as unknown[] },
    { name: "search cards", sql: searchSql(false), params: ['"seeded"*', 50] },
    { name: "search one repo", sql: searchSql(true), params: ['"seeded"*', "scratch/one", 50] },
    { name: "read one card's comments", sql: comments.sql, params: comments.params as unknown[] },
    { name: "read the comment feed", sql: feed.sql, params: feed.params as unknown[] },
    { name: "read one card's attachments", sql: files.sql, params: files.params as unknown[] },
  ];
};

export const planOf = (sqlite: Database, query: CheckedQuery): string[] =>
  (sqlite.query(`EXPLAIN QUERY PLAN ${query.sql}`).all(...(query.params as never[])) as { detail: string }[]).map(
    (row) => row.detail,
  );

const fill = (sqlite: Database) => {
  const db = drizzle(sqlite, { schema });
  const statuses = ["ready-for-agent", "needs-triage", "closed"];
  for (let index = 0; index < 240; index++) {
    insertCard(db, {
      repo: index % 3 === 0 ? "scratch/two" : "scratch/one",
      number: index + 1,
      title: `seeded card ${index + 1}`,
      body: "",
      status: statuses[index % statuses.length],
      priority: ["P0", "P1", "P2", "P3"][index % 4],
      type: "feature",
      area: ["agents", "ui"][index % 2],
      who: "check",
    });
  }
  const ids = db.select({ id: schema.cards.id }).from(schema.cards).limit(2).all();
  if (ids.length === 2)
    db.insert(schema.links).values({ cardId: ids[0].id, blockedById: ids[1].id, who: "check", at: Date.now() }).run();
  if (ids.length === 2) db.insert(schema.labels).values({ cardId: ids[0].id, label: "ui-day" }).run();
  if (ids.length === 2)
    db.update(schema.cards).set({ parentId: ids[1].id }).where(eq(schema.cards.id, ids[0].id)).run();
};

const dropIndexes = (sqlite: Database): number => {
  const indexes = sqlite
    .query(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('cards', 'events', 'links', 'attachments', 'labels', 'card_old_names') AND name NOT LIKE 'sqlite_autoindex%'",
    )
    .all() as { name: string }[];
  for (const index of indexes) sqlite.exec(`DROP INDEX "${index.name}"`);
  return indexes.length;
};

const main = () => {
  const file = join(tmpdir(), `collector-cards-index-check-${process.pid}.db`);
  const remove = () => {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
  };
  remove();
  try {
    const first = openSqlite(file);
    fill(first);
    const queries = buildQueries(first);
    const plans = queries.map((query) => ({ query, details: planOf(first, query) }));
    first.close();
    for (const { query, details } of plans) console.log(`query ${query.name}: ${details.join(" | ")}`);

    const scanned = plans.filter(({ details }) => details.some(fullScan));
    if (scanned.length) {
      for (const { query, details } of scanned) {
        console.error(`[store] ${query.name} reads the whole table: ${details.join(" | ")}`);
      }
      console.error(`[store] index check failed: ${scanned.length} of ${queries.length} queries have no index`);
      return 1;
    }

    const second = openSqlite(file);
    const dropped = dropIndexes(second);
    const blind = queries.filter((query) => planOf(second, query).some(fullScan)).length;
    second.close();
    if (!blind) {
      console.error(
        `[store] index check is blind: every query still reads the whole table with ${dropped} indexes gone`,
      );
      return 1;
    }
    console.log(
      `[store] index check: ${queries.length} queries, no full scan; with the ${dropped} indexes dropped, ${blind} of them read the whole table`,
    );
    return 0;
  } finally {
    remove();
  }
};

try {
  process.exitCode = main();
} catch (error) {
  console.error(`[store] index check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
