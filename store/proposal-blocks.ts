import { and, eq, or } from "drizzle-orm";
import type { Store } from "./db";
import { cards, proposalBlocks, proposals } from "./schema";

const cardIdOf = (db: Store, repo: string, number: number): number | null =>
  db
    .select({ id: cards.id })
    .from(cards)
    .where(and(eq(cards.repo, repo), eq(cards.number, number)))
    .get()?.id ?? null;

const findProposal = (db: Store, ref: string) =>
  db
    .select({ id: proposals.id })
    .from(proposals)
    .where(or(eq(proposals.id, ref), eq(proposals.client, ref)))
    .get() ?? null;

export type ProposalBlocker = { id: string; client: string; title: string; status: string };

export const listProposalBlockers = (db: Store, repo: string, number: number): ProposalBlocker[] | null => {
  const cardId = cardIdOf(db, repo, number);
  if (cardId === null) return null;
  return db
    .select({ id: proposals.id, client: proposals.client, title: proposals.title, status: proposals.status })
    .from(proposalBlocks)
    .innerJoin(proposals, eq(proposals.id, proposalBlocks.proposalId))
    .where(eq(proposalBlocks.cardId, cardId))
    .all();
};

export const addProposalBlocker = (
  db: Store,
  repo: string,
  number: number,
  ref: string,
  who: string,
): ProposalBlocker | string => {
  const cardId = cardIdOf(db, repo, number);
  if (cardId === null) return `no card ${repo}#${number}`;
  const found = findProposal(db, ref);
  if (!found) return `no proposal ${ref}`;
  db.insert(proposalBlocks).values({ cardId, proposalId: found.id, who, at: Date.now() }).onConflictDoNothing().run();
  const row = db
    .select({ id: proposals.id, client: proposals.client, title: proposals.title, status: proposals.status })
    .from(proposals)
    .where(eq(proposals.id, found.id))
    .get();
  return row as ProposalBlocker;
};

export const removeProposalBlocker = (db: Store, repo: string, number: number, ref: string): boolean => {
  const cardId = cardIdOf(db, repo, number);
  if (cardId === null) return false;
  const found = findProposal(db, ref);
  if (!found) return false;
  const before = listProposalBlockers(db, repo, number) ?? [];
  db.delete(proposalBlocks)
    .where(and(eq(proposalBlocks.cardId, cardId), eq(proposalBlocks.proposalId, found.id)))
    .run();
  return before.some((b) => b.id === found.id);
};
