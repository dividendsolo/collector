import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { attachmentPath } from "./attachments";
import { DATA, openStore, type Store } from "./db";
import { MODE_ONE_SEQUENCE, readNumberMode, writeNumberMode } from "./mode";
import { attachments, cardOldNames, cards, events, labels, links, repoFloors } from "./schema";

type Reader = Pick<Store, "select">;

const BUSY_STATUSES = ["agent-in-progress", "verify-in-progress", "merging"];
const BUSY_LABELS = ["agent-reviewing", "waiting-check"];

interface Change {
  id: number;
  repo: string;
  number: number;
  status: string;
  createdAt: number;
  newNumber: number;
}

interface EventRow {
  id: number;
  cardId: number;
  at: number;
  who: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

interface LinkRow {
  id: number;
  cardId: number;
  blockedById: number;
  who: string;
  at: number;
}

interface LabelRow {
  id: number;
  cardId: number;
  label: string;
}

interface AttachmentSnapshot {
  id: number;
  cardId: number;
  commentId: number | null;
  name: string;
  type: string;
  size: number;
  readable: boolean;
  hash: string | null;
  bytes: number | null;
}

interface Snapshot {
  totalCards: number;
  cardsPerRepo: Record<string, number>;
  cardsPerStatus: Record<string, number>;
  cardsPerType: Record<string, number>;
  createdDates: [number, number][];
  parents: [number, number | null][];
  events: EventRow[];
  comments: EventRow[];
  links: LinkRow[];
  labels: LabelRow[];
  attachments: AttachmentSnapshot[];
}

const countOf = (values: string[]): Record<string, number> => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()].sort(([left], [right]) => left.localeCompare(right)));
};

const highestNumber = (db: Reader): number => {
  const cardRow = db
    .select({ max: sql<number>`COALESCE(MAX(${cards.number}), 0)` })
    .from(cards)
    .get();
  const floorRow = db
    .select({ max: sql<number>`COALESCE(MAX(${repoFloors.floor}), 0)` })
    .from(repoFloors)
    .get();
  return Math.max(Number(cardRow?.max ?? 0), Number(floorRow?.max ?? 0));
};

const oldNameCount = (db: Reader): number => {
  const row = db.select({ count: sql<number>`count(*)` }).from(cardOldNames).get();
  return Number(row?.count ?? 0);
};

const claimed = (now: number) =>
  and(isNotNull(cards.claimHolder), or(isNull(cards.claimExpires), gt(cards.claimExpires, now)));

const liveClaim = (db: Reader, now: number) =>
  db
    .select({ repo: cards.repo, number: cards.number, holder: cards.claimHolder })
    .from(cards)
    .where(claimed(now))
    .limit(1)
    .get();

const busyIds = (db: Reader, now: number): Set<number> => {
  const labelled = db.select({ id: labels.cardId }).from(labels).where(inArray(labels.label, BUSY_LABELS));
  const rows = db
    .select({ id: cards.id })
    .from(cards)
    .where(
      and(
        ne(cards.status, "closed"),
        or(claimed(now), inArray(cards.status, BUSY_STATUSES), inArray(cards.id, labelled)),
      ),
    )
    .all();
  return new Set(rows.map((row) => row.id));
};

const validate = (db: Reader, start: number, now: number, skipBusy: boolean): void => {
  if (readNumberMode(db) === MODE_ONE_SEQUENCE || oldNameCount(db) > 0)
    throw new Error("this store has already been moved to one sequence");
  const claim = skipBusy ? undefined : liveClaim(db, now);
  if (claim) throw new Error(`${claim.repo}#${claim.number} has a live claim held by ${claim.holder ?? "someone"}`);
  const highest = highestNumber(db);
  if (start <= highest)
    throw new Error(`--start ${start} must be above every number in the store; the highest is ${highest}`);
};

const changesOf = (db: Reader, start: number, now: number, skipBusy: boolean): Change[] => {
  const busy = skipBusy ? busyIds(db, now) : new Set<number>();
  const open = db
    .select({
      id: cards.id,
      repo: cards.repo,
      number: cards.number,
      status: cards.status,
      createdAt: cards.createdAt,
    })
    .from(cards)
    .where(ne(cards.status, "closed"))
    .orderBy(asc(cards.createdAt), asc(cards.id))
    .all();
  return open.filter((card) => !busy.has(card.id)).map((card, index) => ({ ...card, newNumber: start + index }));
};

const fileDigest = (path: string): { readable: boolean; hash: string | null; bytes: number | null } => {
  try {
    const bytes = readFileSync(path);
    return { readable: true, hash: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
  } catch {
    return { readable: false, hash: null, bytes: null };
  }
};

const snapshot = (db: Reader, filesRoot: string): Snapshot => {
  const cardRows = db
    .select({
      id: cards.id,
      repo: cards.repo,
      number: cards.number,
      status: cards.status,
      type: cards.type,
      createdAt: cards.createdAt,
      parentId: cards.parentId,
    })
    .from(cards)
    .orderBy(asc(cards.id))
    .all();
  const eventRows = db
    .select({
      id: events.id,
      cardId: events.cardId,
      at: events.at,
      who: events.who,
      field: events.field,
      oldValue: events.oldValue,
      newValue: events.newValue,
    })
    .from(events)
    .orderBy(asc(events.id))
    .all();
  const linkRows = db
    .select({
      id: links.id,
      cardId: links.cardId,
      blockedById: links.blockedById,
      who: links.who,
      at: links.at,
    })
    .from(links)
    .orderBy(asc(links.id))
    .all();
  const labelRows = db
    .select({ id: labels.id, cardId: labels.cardId, label: labels.label })
    .from(labels)
    .orderBy(asc(labels.id))
    .all();
  const attachmentRows = db
    .select({
      id: attachments.id,
      cardId: attachments.cardId,
      commentId: attachments.commentId,
      name: attachments.name,
      type: attachments.type,
      size: attachments.size,
      repo: cards.repo,
      number: cards.number,
    })
    .from(attachments)
    .innerJoin(cards, eq(attachments.cardId, cards.id))
    .orderBy(asc(attachments.id))
    .all();
  return {
    totalCards: cardRows.length,
    cardsPerRepo: countOf(cardRows.map((card) => card.repo)),
    cardsPerStatus: countOf(cardRows.map((card) => card.status)),
    cardsPerType: countOf(cardRows.map((card) => card.type)),
    createdDates: cardRows.map((card) => [card.id, card.createdAt]),
    parents: cardRows.map((card) => [card.id, card.parentId]),
    events: eventRows,
    comments: eventRows.filter((event) => event.field === "comment"),
    links: linkRows,
    labels: labelRows,
    attachments: attachmentRows.map((row) => ({
      id: row.id,
      cardId: row.cardId,
      commentId: row.commentId,
      name: row.name,
      type: row.type,
      size: row.size,
      ...fileDigest(attachmentPath(filesRoot, row.repo, row.number, row.id, row.type)),
    })),
  };
};

const compareField = (name: string, before: unknown, after: unknown, differences: string[]): void => {
  const left = JSON.stringify(before);
  const right = JSON.stringify(after);
  if (left !== right) differences.push(`${name}: before ${left}, after ${right}`);
};

const compare = (before: Snapshot, after: Snapshot, added: number, differences: string[]): void => {
  if (before.totalCards !== after.totalCards)
    differences.push(`total cards: before ${before.totalCards}, after ${after.totalCards}`);
  compareField("cards per repo", before.cardsPerRepo, after.cardsPerRepo, differences);
  compareField("cards per status", before.cardsPerStatus, after.cardsPerStatus, differences);
  compareField("cards per type", before.cardsPerType, after.cardsPerType, differences);
  compareField("created dates", before.createdDates, after.createdDates, differences);
  compareField("parents", before.parents, after.parents, differences);
  compareField("links", before.links, after.links, differences);
  compareField("labels", before.labels, after.labels, differences);

  const afterEvents = new Map(after.events.map((event) => [event.id, event]));
  for (const event of before.events)
    if (JSON.stringify(afterEvents.get(event.id)) !== JSON.stringify(event))
      differences.push(`existing event ${event.id} changed or went missing`);
  if (after.events.length !== before.events.length + added)
    differences.push(`events: before ${before.events.length}, after ${after.events.length}, expected plus ${added}`);

  const afterComments = new Map(after.comments.map((comment) => [comment.id, comment]));
  for (const comment of before.comments)
    if (JSON.stringify(afterComments.get(comment.id)) !== JSON.stringify(comment))
      differences.push(`comment ${comment.id} changed or went missing`);
  if (after.comments.length !== before.comments.length)
    differences.push(`comments: before ${before.comments.length}, after ${after.comments.length}`);

  if (before.attachments.length !== after.attachments.length)
    differences.push(`attachments: before ${before.attachments.length}, after ${after.attachments.length}`);
  const afterAttachments = new Map(after.attachments.map((file) => [file.id, file]));
  const rowOf = (file: AttachmentSnapshot) => ({
    id: file.id,
    cardId: file.cardId,
    commentId: file.commentId,
    name: file.name,
    type: file.type,
    size: file.size,
  });
  for (const file of before.attachments) {
    const now = afterAttachments.get(file.id);
    if (!now) {
      differences.push(`attachment ${file.id} went missing`);
      continue;
    }
    if (JSON.stringify(rowOf(file)) !== JSON.stringify(rowOf(now))) differences.push(`attachment ${file.id} changed`);
    if (!now.readable) differences.push(`attachment ${file.id} file does not open`);
    else if (file.hash !== now.hash || file.bytes !== now.bytes) differences.push(`attachment ${file.id} file changed`);
  }
};

const folderPath = (root: string, repo: string, number: number) => resolve(root, repo, String(number));

const moveFolder = (
  root: string,
  repo: string,
  from: number,
  to: number,
  moved: { from: string; to: string }[],
): void => {
  const source = folderPath(root, repo, from);
  const dest = folderPath(root, repo, to);
  if (!existsSync(source)) return;
  if (existsSync(dest)) throw new Error(`attachment folder ${dest} already exists`);
  mkdirSync(dirname(dest), { recursive: true });
  renameSync(source, dest);
  moved.push({ from: source, to: dest });
};

const reverseMoves = (moved: { from: string; to: string }[]): void => {
  for (const move of [...moved].reverse()) {
    if (existsSync(move.to) && !existsSync(move.from)) {
      mkdirSync(dirname(move.from), { recursive: true });
      renameSync(move.to, move.from);
    }
  }
};

const renumber = (
  db: Store,
  filesRoot: string,
  start: number,
  who: string,
  now: number,
  skipBusy: boolean,
): Change[] => {
  const moved: { from: string; to: string }[] = [];
  let committed = false;
  try {
    const plan = db.transaction((tx) => {
      validate(tx, start, now, skipBusy);
      const changes = changesOf(tx, start, now, skipBusy);
      const before = snapshot(tx, filesRoot);
      for (const change of changes) moveFolder(filesRoot, change.repo, change.number, change.newNumber, moved);
      for (const change of changes) {
        tx.update(cards).set({ number: change.newNumber }).where(eq(cards.id, change.id)).run();
        tx.insert(cardOldNames).values({ repo: change.repo, number: change.number, cardId: change.id }).run();
        tx.insert(events)
          .values({
            cardId: change.id,
            at: now,
            who,
            field: "number",
            oldValue: String(change.number),
            newValue: String(change.newNumber),
          })
          .run();
      }
      writeNumberMode(tx, MODE_ONE_SEQUENCE, start + changes.length);
      const oldRows = tx
        .select({ repo: cardOldNames.repo, number: cardOldNames.number, cardId: cardOldNames.cardId })
        .from(cardOldNames)
        .all();
      const expected = new Map(changes.map((change) => [`${change.repo}#${change.number}`, change.id]));
      if (
        oldRows.length !== changes.length ||
        oldRows.some((row) => expected.get(`${row.repo}#${row.number}`) !== row.cardId)
      )
        throw new Error("the old names written do not match the renumbered cards");
      const after = snapshot(tx, filesRoot);
      const differences: string[] = [];
      compare(before, after, changes.length, differences);
      if (differences.length) throw new Error(`the store changed while renumbering: ${differences.join("; ")}`);
      return changes;
    });
    committed = true;
    return plan;
  } catch (error) {
    if (!committed) reverseMoves(moved);
    throw error;
  }
};

const { values } = parseArgs({
  options: {
    start: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    "skip-busy": { type: "boolean", default: false },
    db: { type: "string" },
    files: { type: "string" },
    who: { type: "string" },
  },
});

const refuse = (why: string): never => {
  console.error(`[store renumber] ${why}`);
  process.exit(2);
};

const rawStart = values.start;
if (rawStart === undefined || !/^\d+$/.test(rawStart)) refuse("--start takes a whole number like 2001");
const start = Number(rawStart);
if (!Number.isSafeInteger(start) || start < 1) refuse("--start takes a whole number of one or more");

const now = Date.now();
const who = values.who ?? "renumber";
const skipBusy = values["skip-busy"] ?? false;
const dbPath = values.db ?? Bun.env.CARD_STORE_DB ?? join(DATA, "cards.db");
const filesRoot = values.files ?? Bun.env.CARD_STORE_FILES ?? join(dirname(dbPath), "files");
const db = openStore(dbPath);

try {
  let changes: Change[];
  if (values["dry-run"]) {
    validate(db, start, now, skipBusy);
    changes = changesOf(db, start, now, skipBusy);
  } else {
    changes = renumber(db, filesRoot, start, who, now, skipBusy);
  }
  for (const change of changes) console.log(`${change.repo}#${change.number} -> ${change.repo}#${change.newNumber}`);
} catch (error) {
  console.error(`[store renumber] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  db.$client.close();
}
