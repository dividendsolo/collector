import { and, asc, eq } from "drizzle-orm";
import type { CardEvent } from "../lib/card-store";
import type { Store } from "./db";
import { cards, events } from "./schema";

const iso = (at: number) => new Date(at).toISOString();

export const eventsQuery = (db: Store, repo: string, number: number) =>
  db
    .select({
      at: events.at,
      who: events.who,
      field: events.field,
      oldValue: events.oldValue,
      newValue: events.newValue,
    })
    .from(events)
    .innerJoin(cards, eq(events.cardId, cards.id))
    .where(and(eq(cards.repo, repo), eq(cards.number, number)))
    .orderBy(asc(events.at), asc(events.id));

export const eventsOf = (db: Store, repo: string, number: number): CardEvent[] =>
  eventsQuery(db, repo, number)
    .all()
    .map((row) => ({ ...row, at: iso(row.at) }));
