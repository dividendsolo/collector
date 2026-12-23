import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { CARD_FIELDS, type CardLink, type CardValues, type NotBefore, type SubIssuesSummary } from "../lib/card-store";
import { type Attachment, descriptionAttachmentsOf } from "./attachments";
import type { Store } from "./db";
import type { CardFields } from "./fields";
import { MODE_ONE_SEQUENCE, readNumberMode } from "./mode";
import { cards, events, labels, links, repoFloors, storeSettings } from "./schema";

export const LEASE_MS = 15 * 60 * 1000;

export interface CardFilter {
  repo?: string;
  number?: number;
  status?: string;
  priority?: string;
  limit: number;
  offset: number;
}

export interface Claim {
  holder: string;
  from: string | null;
  to: string | null;
  expiresAt: string;
  expired: boolean;
}

export interface Card {
  repo: string;
  number: number;
  title: string;
  body: string;
  status: string;
  priority: string;
  type: string;
  area: string;
  labels: string[];
  attachments: Attachment[];
  parent: CardLink | null;
  subIssuesSummary: SubIssuesSummary;
  subIssues: CardLink[];
  blockedBy: CardLink[];
  notBefore: NotBefore | null;
  claim: Claim | null;
  createdAt: string;
  updatedAt: string;
}

export type CardChanges = CardValues & {
  blockedBy?: string[];
  notBefore?: NotBefore | null;
  labels?: string[];
};

export interface Refusal {
  error: string;
  code: 400 | 404 | 409;
}

export const isRefused = (value: unknown): value is Refusal =>
  typeof value === "object" && value !== null && "error" in value;

const iso = (at: number) => new Date(at).toISOString();

const claimOf = (row: typeof cards.$inferSelect, now: number): Claim | null =>
  row.claimHolder && row.claimExpires !== null
    ? {
        holder: row.claimHolder,
        from: row.claimFrom,
        to: row.claimTo,
        expiresAt: iso(row.claimExpires),
        expired: row.claimExpires <= now,
      }
    : null;

const notBeforeOf = (row: typeof cards.$inferSelect): NotBefore | null =>
  row.notBefore === null
    ? null
    : { at: row.notBefore, status: row.notBeforeStatus ?? "", reason: row.notBeforeReason ?? "" };

export interface Blocker extends CardLink {
  id: number;
}

export const blockedRows = (db: Pick<Store, "select">, ids: number[]) =>
  db
    .select({
      cardId: links.cardId,
      id: links.blockedById,
      repo: cards.repo,
      number: cards.number,
      title: cards.title,
      status: cards.status,
    })
    .from(links)
    .innerJoin(cards, eq(links.blockedById, cards.id))
    .where(inArray(links.cardId, ids))
    .orderBy(asc(cards.repo), asc(cards.number));

export const blockersOf = (db: Pick<Store, "select">, ids: number[]): Map<number, Blocker[]> => {
  const grouped = new Map<number, Blocker[]>();
  if (!ids.length) return grouped;
  for (const row of blockedRows(db, ids).all()) {
    const held = grouped.get(row.cardId) ?? [];
    held.push({ id: row.id, repo: row.repo, number: row.number, title: row.title, status: row.status });
    grouped.set(row.cardId, held);
  }
  return grouped;
};

const cardLinkOf = (link: Blocker): CardLink => ({
  repo: link.repo,
  number: link.number,
  title: link.title,
  status: link.status,
});

export const blockedByOf = (db: Pick<Store, "select">, ids: number[]): Map<number, CardLink[]> => {
  const grouped = new Map<number, CardLink[]>();
  for (const [cardId, blockers] of blockersOf(db, ids)) grouped.set(cardId, blockers.map(cardLinkOf));
  return grouped;
};

const parentsTable = alias(cards, "parent_cards");

export const parentQuery = (db: Pick<Store, "select">, ids: number[]) =>
  db
    .select({
      cardId: cards.id,
      repo: parentsTable.repo,
      number: parentsTable.number,
      title: parentsTable.title,
      status: parentsTable.status,
    })
    .from(cards)
    .innerJoin(parentsTable, eq(cards.parentId, parentsTable.id))
    .where(inArray(cards.id, ids));

export const parentOf = (db: Pick<Store, "select">, ids: number[]): Map<number, CardLink> => {
  const held = new Map<number, CardLink>();
  if (!ids.length) return held;
  for (const row of parentQuery(db, ids).all())
    held.set(row.cardId, { repo: row.repo, number: row.number, title: row.title, status: row.status });
  return held;
};

export const subIssuesQuery = (db: Pick<Store, "select">, ids: number[]) =>
  db
    .select({
      parentId: cards.parentId,
      repo: cards.repo,
      number: cards.number,
      title: cards.title,
      status: cards.status,
    })
    .from(cards)
    .where(inArray(cards.parentId, ids))
    .orderBy(asc(cards.repo), asc(cards.number));

export const subIssuesOf = (db: Pick<Store, "select">, ids: number[]): Map<number, CardLink[]> => {
  const grouped = new Map<number, CardLink[]>();
  if (!ids.length) return grouped;
  for (const row of subIssuesQuery(db, ids).all()) {
    if (row.parentId === null) continue;
    const held = grouped.get(row.parentId) ?? [];
    held.push({ repo: row.repo, number: row.number, title: row.title, status: row.status });
    grouped.set(row.parentId, held);
  }
  return grouped;
};

export const subIssuesSummaryOf = (subIssues: CardLink[]): SubIssuesSummary => ({
  total: subIssues.length,
  completed: subIssues.filter((sub) => sub.status === "closed").length,
});

export const labelsQuery = (db: Pick<Store, "select">, ids: number[]) =>
  db
    .select({ cardId: labels.cardId, label: labels.label })
    .from(labels)
    .where(inArray(labels.cardId, ids))
    .orderBy(asc(labels.label), asc(labels.id));

export const labelsOf = (db: Pick<Store, "select">, ids: number[]): Map<number, string[]> => {
  const grouped = new Map<number, string[]>();
  if (!ids.length) return grouped;
  for (const row of labelsQuery(db, ids).all()) {
    const held = grouped.get(row.cardId) ?? [];
    held.push(row.label);
    grouped.set(row.cardId, held);
  }
  return grouped;
};

export const blockingQuery = (db: Store, blockedById: number) =>
  db.select({ cardId: links.cardId }).from(links).where(eq(links.blockedById, blockedById));

export const dueQuery = (db: Store, by: string) =>
  db
    .select({ id: cards.id })
    .from(cards)
    .where(and(isNotNull(cards.notBefore), lte(cards.notBefore, by)));

export interface CardParts {
  parent?: CardLink | null;
  subIssues?: CardLink[];
  blockedBy?: CardLink[];
  labels?: string[];
  attachments?: Attachment[];
}

export const cardJson = (row: typeof cards.$inferSelect, now = Date.now(), parts: CardParts = {}): Card => {
  const subIssues = parts.subIssues ?? [];
  return {
    repo: row.repo,
    number: row.number,
    title: row.title,
    body: row.body,
    status: row.status,
    priority: row.priority,
    type: row.type,
    area: row.area,
    labels: parts.labels ?? [],
    attachments: parts.attachments ?? [],
    parent: parts.parent ?? null,
    subIssuesSummary: subIssuesSummaryOf(subIssues),
    subIssues,
    blockedBy: parts.blockedBy ?? [],
    notBefore: notBeforeOf(row),
    claim: claimOf(row, now),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
};

const whereOf = (filter: CardFilter): SQL | undefined => {
  const clauses = [
    filter.repo ? eq(cards.repo, filter.repo) : undefined,
    filter.number === undefined ? undefined : eq(cards.number, filter.number),
    filter.status ? eq(cards.status, filter.status) : undefined,
    filter.priority ? eq(cards.priority, filter.priority) : undefined,
  ].filter((clause) => clause !== undefined);
  return clauses.length ? and(...clauses) : undefined;
};

export const listQuery = (db: Store, filter: CardFilter) =>
  db
    .select()
    .from(cards)
    .where(whereOf(filter))
    .orderBy(asc(cards.repo), asc(cards.number))
    .limit(filter.limit)
    .offset(filter.offset);

export const cardQuery = (db: Pick<Store, "select">, repo: string, number: number) =>
  db
    .select()
    .from(cards)
    .where(and(eq(cards.repo, repo), eq(cards.number, number)))
    .limit(1);

export const listCards = (db: Store, filter: CardFilter, now = Date.now()): Card[] => {
  const rows = listQuery(db, filter).all();
  const ids = rows.map((row) => row.id);
  const parents = parentOf(db, ids);
  const subs = subIssuesOf(db, ids);
  const blocked = blockedByOf(db, ids);
  const carried = labelsOf(db, ids);
  const files = descriptionAttachmentsOf(db, ids);
  return rows.map((row) =>
    cardJson(row, now, {
      parent: parents.get(row.id) ?? null,
      subIssues: subs.get(row.id) ?? [],
      blockedBy: blocked.get(row.id) ?? [],
      labels: carried.get(row.id) ?? [],
      attachments: files.get(row.id) ?? [],
    }),
  );
};

export const cardWith = (db: Pick<Store, "select">, row: typeof cards.$inferSelect, now = Date.now()): Card =>
  cardJson(row, now, {
    parent: parentOf(db, [row.id]).get(row.id) ?? null,
    subIssues: subIssuesOf(db, [row.id]).get(row.id) ?? [],
    blockedBy: blockedByOf(db, [row.id]).get(row.id) ?? [],
    labels: labelsOf(db, [row.id]).get(row.id) ?? [],
    attachments: descriptionAttachmentsOf(db, [row.id]).get(row.id) ?? [],
  });

export const getCard = (db: Store, repo: string, number: number, now = Date.now()): Card | null => {
  const row = cardQuery(db, repo, number).get();
  return row ? cardWith(db, row, now) : null;
};

const madeCard = (tx: Pick<Store, "insert">, row: typeof cards.$inferSelect, who: string, now: number): Card => {
  tx.insert(events).values({ cardId: row.id, at: now, who, field: "card", oldValue: null, newValue: null }).run();
  return cardJson(row, now);
};

export const insertCard = (db: Store, input: CardFields & { who: string }): Card => {
  const now = Date.now();
  try {
    return db.transaction((tx) => {
      const row = tx
        .insert(cards)
        .values({
          repo: input.repo,
          number: input.number,
          title: input.title,
          body: input.body,
          status: input.status,
          priority: input.priority,
          type: input.type,
          area: input.area,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      return madeCard(tx, row, input.who, now);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("UNIQUE constraint failed")) {
      throw new Error(`${input.repo}#${input.number} is already in the store`);
    }
    throw error;
  }
};

const nextNumber = (repo: string) =>
  sql`(SELECT COALESCE(MAX(n), 0) + 1 FROM (SELECT MAX(${cards.number}) AS n FROM ${cards} WHERE ${cards.repo} = ${repo} UNION ALL SELECT ${repoFloors.floor} AS n FROM ${repoFloors} WHERE ${repoFloors.repo} = ${repo}))`;

const nextSequenceNumber = (tx: Pick<Store, "update">): number => {
  const chosen = tx
    .update(storeSettings)
    .set({
      nextNumber: sql`MAX(${storeSettings.nextNumber}, COALESCE((SELECT MAX(${cards.number}) + 1 FROM ${cards}), 1), COALESCE((SELECT MAX(${repoFloors.floor}) + 1 FROM ${repoFloors}), 1)) + 1`,
    })
    .where(eq(storeSettings.id, 1))
    .returning({ nextNumber: storeSettings.nextNumber })
    .get();
  if (!chosen) throw new Error("the store has no saved number mode");
  return chosen.nextNumber - 1;
};

export const createCard = (db: Store, input: Omit<CardFields, "number"> & { who: string }): Card => {
  const now = Date.now();
  return db.transaction((tx) => {
    const number = readNumberMode(tx) === MODE_ONE_SEQUENCE ? nextSequenceNumber(tx) : nextNumber(input.repo);
    const row = tx
      .insert(cards)
      .values({
        repo: input.repo,
        number,
        title: input.title,
        body: input.body,
        status: input.status,
        priority: input.priority,
        type: input.type,
        area: input.area,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    return madeCard(tx, row, input.who, now);
  });
};

export interface ClaimInput {
  from: string;
  to: string;
  who: string;
  holder: string;
}

const freeToClaim = (input: ClaimInput, now: number): SQL | undefined =>
  or(
    and(isNull(cards.claimExpires), eq(cards.status, input.from)),
    and(lte(cards.claimExpires, now), eq(cards.status, input.to), eq(cards.claimFrom, input.from)),
  );

const where = (repo: string, number: number) => and(eq(cards.repo, repo), eq(cards.number, number));

export const claimQuery = (db: Pick<Store, "update">, repo: string, number: number, input: ClaimInput, now: number) =>
  db
    .update(cards)
    .set({
      status: input.to,
      claimHolder: input.holder,
      claimFrom: input.from,
      claimTo: input.to,
      claimExpires: now + LEASE_MS,
      updatedAt: now,
    })
    .where(and(where(repo, number), freeToClaim(input, now)));

export const renewQuery = (db: Pick<Store, "update">, repo: string, number: number, holder: string, now: number) =>
  db
    .update(cards)
    .set({ claimExpires: now + LEASE_MS })
    .where(and(where(repo, number), eq(cards.claimHolder, holder), gt(cards.claimExpires, now)));

export const claimCard = (
  db: Store,
  repo: string,
  number: number,
  input: ClaimInput,
  now = Date.now(),
): Card | Refusal => {
  const claimed = db.transaction((tx) => {
    const row = claimQuery(tx, repo, number, input, now).returning().get();
    if (!row) return null;
    tx.insert(events)
      .values({
        cardId: row.id,
        at: now,
        who: input.who,
        field: input.from === input.to ? "claim" : "status",
        oldValue: input.from === input.to ? null : input.from,
        newValue: input.to,
      })
      .run();
    return row;
  });
  if (claimed) return cardWith(db, claimed, now);

  const current = cardQuery(db, repo, number).get();
  if (!current) return { error: `no card ${repo}#${number}`, code: 404 };
  const held = claimOf(current, now);
  if (held && !held.expired) return { error: `${repo}#${number} is held by ${held.holder}`, code: 409 };
  return { error: `${repo}#${number} is in ${current.status}, not ${input.from}`, code: 409 };
};

export const renewClaim = (
  db: Store,
  repo: string,
  number: number,
  holder: string,
  now = Date.now(),
): Card | Refusal => {
  const renewed = renewQuery(db, repo, number, holder, now).returning().get();
  if (renewed) return cardWith(db, renewed, now);

  const current = cardQuery(db, repo, number).get();
  if (!current) return { error: `no card ${repo}#${number}`, code: 404 };
  const held = claimOf(current, now);
  if (!held) return { error: `${repo}#${number} is not claimed`, code: 409 };
  if (held.holder !== holder) return { error: `${repo}#${number} is held by ${held.holder}`, code: 409 };
  return { error: `the claim on ${repo}#${number} has expired`, code: 409 };
};

export interface ReleaseInput {
  who: string;
  holder: string;
}

export const releaseClaim = (
  db: Store,
  repo: string,
  number: number,
  input: ReleaseInput,
  now = Date.now(),
): Card | Refusal =>
  db.transaction((tx) => {
    const row = tx.select().from(cards).where(where(repo, number)).limit(1).get();
    if (!row) return { error: `no card ${repo}#${number}`, code: 404 };
    const held = claimOf(row, now);
    if (!held) return { error: `${repo}#${number} is not claimed`, code: 409 };
    if (held.holder !== input.holder && !held.expired) {
      return { error: `${repo}#${number} is held by ${held.holder}`, code: 409 };
    }
    const back = row.status === row.claimTo && row.claimFrom ? row.claimFrom : row.status;
    const released = tx
      .update(cards)
      .set({ status: back, claimHolder: null, claimFrom: null, claimTo: null, claimExpires: null, updatedAt: now })
      .where(where(repo, number))
      .returning()
      .get();
    if (!released) return { error: `no card ${repo}#${number}`, code: 404 };
    if (back !== row.status) {
      tx.insert(events)
        .values({ cardId: row.id, at: now, who: input.who, field: "status", oldValue: row.status, newValue: back })
        .run();
    }
    return cardWith(tx, released, now);
  });

const changedOf = (row: typeof cards.$inferSelect, changes: CardValues) => {
  const changed: { field: string; oldValue: string | null; newValue: string | null }[] = [];
  for (const field of CARD_FIELDS) {
    const value = changes[field];
    if (value === undefined || value === row[field]) continue;
    changed.push({ field, oldValue: row[field], newValue: value });
  }
  return changed;
};

const refOf = (repo: string, number: number) => `${repo}#${number}`;

const wantedLinks = (refs: string[]) => {
  const wanted = new Map<string, { key: string; repo: string; number: number }>();
  for (const ref of refs) {
    const at = ref.lastIndexOf("#");
    const repo = ref.slice(0, at);
    const number = Number(ref.slice(at + 1));
    const key = refOf(repo, number);
    wanted.set(key, { key, repo, number });
  }
  return [...wanted.values()];
};

const referencedCardsOf = (db: Pick<Store, "select">, refs: string[]) => {
  const found = new Map<string, typeof cards.$inferSelect>();
  const wanted = wantedLinks(refs);
  if (!wanted.length) return found;
  const rows = db
    .select()
    .from(cards)
    .where(or(...wanted.map((link) => and(eq(cards.repo, link.repo), eq(cards.number, link.number)))))
    .all();
  for (const row of rows) found.set(refOf(row.repo, row.number), row);
  return found;
};

export const updateCard = (
  db: Store,
  repo: string,
  number: number,
  changes: CardChanges,
  who: string,
): Card | Refusal | null => {
  const mine = where(repo, number);
  const now = Date.now();
  return db.transaction((tx) => {
    const card = tx.select().from(cards).where(mine).limit(1).get();
    if (!card) return null;

    const held = blockersOf(tx, [card.id]).get(card.id) ?? [];
    const heldRefs = new Set(held.map((link) => refOf(link.repo, link.number)));
    const wants = changes.blockedBy === undefined ? null : wantedLinks(changes.blockedBy);
    const wantRefs = new Set((wants ?? []).map((link) => link.key));
    const added = (wants ?? []).filter((link) => !heldRefs.has(link.key));
    const removed = wants === null ? [] : held.filter((link) => !wantRefs.has(refOf(link.repo, link.number)));

    const heldLabels = labelsOf(tx, [card.id]).get(card.id) ?? [];
    const wantsLabels = changes.labels === undefined ? null : [...new Set(changes.labels)].sort();
    const wantLabels = new Set(wantsLabels ?? []);
    const addedLabels = wantsLabels === null ? [] : wantsLabels.filter((label) => !heldLabels.includes(label));
    const removedLabels = wantsLabels === null ? [] : heldLabels.filter((label) => !wantLabels.has(label));

    const before = notBeforeOf(card);
    const after = changes.notBefore === undefined ? before : changes.notBefore;
    const rescheduled = JSON.stringify(before) !== JSON.stringify(after);

    const blockerRows = referencedCardsOf(
      tx,
      added.map((link) => link.key),
    );
    for (const link of added) {
      const blocker = blockerRows.get(link.key);
      if (!blocker) return { error: `no card ${link.key} to block by`, code: 404 };
      if (blocker.id === card.id) return { error: `${repo}#${number} cannot be blocked by itself`, code: 400 };
    }

    const fields = changedOf(card, changes);
    if (
      !fields.length &&
      !rescheduled &&
      !added.length &&
      !removed.length &&
      !addedLabels.length &&
      !removedLabels.length
    )
      return cardWith(tx, card, now);

    const set: Record<string, string | number | null> = { updatedAt: now };
    for (const field of fields) set[field.field] = field.newValue;
    if (fields.some((field) => field.field === "status")) {
      set.claimHolder = null;
      set.claimFrom = null;
      set.claimTo = null;
      set.claimExpires = null;
    }
    if (rescheduled) {
      set.notBefore = after?.at ?? null;
      set.notBeforeStatus = after?.status ?? null;
      set.notBeforeReason = after?.reason ?? null;
    }
    const updated = tx
      .update(cards)
      .set(set as Partial<typeof cards.$inferInsert>)
      .where(mine)
      .returning()
      .get();
    for (const field of fields)
      tx.insert(events)
        .values({
          cardId: card.id,
          at: now,
          who,
          field: field.field,
          oldValue: field.oldValue,
          newValue: field.newValue,
        })
        .run();
    if (rescheduled)
      tx.insert(events)
        .values({
          cardId: card.id,
          at: now,
          who,
          field: "not-before",
          oldValue: before ? JSON.stringify(before) : null,
          newValue: after ? JSON.stringify(after) : null,
        })
        .run();
    for (const link of removed) {
      tx.delete(links)
        .where(and(eq(links.cardId, card.id), eq(links.blockedById, link.id)))
        .run();
      tx.insert(events)
        .values({
          cardId: card.id,
          at: now,
          who,
          field: "blocked-by",
          oldValue: refOf(link.repo, link.number),
          newValue: null,
        })
        .run();
    }
    for (const link of added) {
      const blocker = blockerRows.get(link.key);
      if (!blocker) continue;
      tx.insert(links).values({ cardId: card.id, blockedById: blocker.id, who, at: now }).run();
      tx.insert(events)
        .values({
          cardId: card.id,
          at: now,
          who,
          field: "blocked-by",
          oldValue: null,
          newValue: refOf(blocker.repo, blocker.number),
        })
        .run();
    }
    for (const label of removedLabels) {
      tx.delete(labels)
        .where(and(eq(labels.cardId, card.id), eq(labels.label, label)))
        .run();
      tx.insert(events)
        .values({ cardId: card.id, at: now, who, field: "label", oldValue: label, newValue: null })
        .run();
    }
    for (const label of addedLabels) {
      tx.insert(labels).values({ cardId: card.id, label }).run();
      tx.insert(events)
        .values({ cardId: card.id, at: now, who, field: "label", oldValue: null, newValue: label })
        .run();
    }
    return cardWith(tx, updated, now);
  });
};

export interface ParentInput {
  who: string;
  parent: string | null;
}

export const setParent = (
  db: Store,
  repo: string,
  number: number,
  input: ParentInput,
  now = Date.now(),
): Card | Refusal | null =>
  db.transaction((tx) => {
    const card = tx.select().from(cards).where(where(repo, number)).limit(1).get();
    if (!card) return null;

    const held = parentOf(tx, [card.id]).get(card.id) ?? null;
    const wanted = input.parent === null ? null : wantedLinks([input.parent])[0];
    const named = wanted ? referencedCardsOf(tx, [wanted.key]).get(wanted.key) : undefined;
    if (wanted && !named) return { error: `no card ${wanted.key} to be the parent`, code: 404 };
    if (wanted && named && named.id === card.id) {
      return { error: `${repo}#${number} cannot be its own parent`, code: 400 };
    }
    if (wanted && named) {
      const seen = new Set<number>([named.id]);
      let above: number | null = named.parentId;
      while (above !== null && !seen.has(above)) {
        if (above === card.id) {
          return { error: `${wanted.key} is under ${repo}#${number}, so that parent would make a loop`, code: 400 };
        }
        seen.add(above);
        const row = tx.select({ parentId: cards.parentId }).from(cards).where(eq(cards.id, above)).get();
        above = row?.parentId ?? null;
      }
    }

    const current = held ? refOf(held.repo, held.number) : null;
    if (current === (wanted?.key ?? null)) return cardWith(tx, card, now);

    const updated = tx
      .update(cards)
      .set({ parentId: named ? named.id : null, updatedAt: now })
      .where(where(repo, number))
      .returning()
      .get();
    if (!updated) return null;
    tx.insert(events)
      .values({
        cardId: card.id,
        at: now,
        who: input.who,
        field: "parent",
        oldValue: current,
        newValue: wanted?.key ?? null,
      })
      .run();
    return cardWith(tx, updated, now);
  });
