import { and, eq } from "drizzle-orm";
import type { Store } from "./db";
import { cardOldNames, cards } from "./schema";

export interface CardRef {
  repo: string;
  number: number;
}

export const oldNameQuery = (db: Pick<Store, "select">, repo: string, number: number) =>
  db
    .select({ repo: cards.repo, number: cards.number })
    .from(cardOldNames)
    .innerJoin(cards, eq(cardOldNames.cardId, cards.id))
    .where(and(eq(cardOldNames.repo, repo), eq(cardOldNames.number, number)))
    .limit(1);

export const resolveOldName = (db: Pick<Store, "select">, repo: string, number: number): CardRef =>
  oldNameQuery(db, repo, number).get() ?? { repo, number };
