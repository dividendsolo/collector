import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { ProposalEdit, ProposalFields } from "../lib/proposal-schema";
import { named, newestFirst, type Proposal } from "../lib/proposals";
import type { Store } from "./db";
import { proposals } from "./schema";

type Row = typeof proposals.$inferSelect;

const rowOf = (row: Row): Proposal => ({
  id: row.id,
  client: row.client,
  title: row.title,
  amount: row.amount,
  currency: row.currency,
  email: row.email,
  status: row.status as Proposal["status"],
  sent_at: row.sentAt,
  decided_at: row.decidedAt,
  inquiry_at: row.inquiryAt,
  notes: row.notes,
  source: row.source,
  what: row.what as Proposal["what"],
  budget: row.budget as Proposal["budget"],
  decides: row.decides as Proposal["decides"],
  live_by: row.liveBy,
  letter: row.letter,
  lead_id: row.leadId,
  repo: row.repo,
  live_url: row.liveUrl,
  stage_url: row.stageUrl,
  created_at: row.createdAt,
  updated_at: row.updatedAt,
});

const valuesOf = (input: Proposal | ProposalFields) => ({
  client: input.client,
  title: input.title,
  amount: input.amount,
  currency: input.currency.toUpperCase(),
  email: input.email ?? null,
  status: input.status,
  sentAt: input.sent_at,
  decidedAt: input.decided_at,
  inquiryAt: input.inquiry_at,
  notes: input.notes,
  what: input.what,
  budget: input.budget,
  decides: input.decides,
  liveBy: input.live_by,
  letter: input.letter,
  source: input.source,
  leadId: input.lead_id,
  repo: input.repo,
  liveUrl: input.live_url,
  stageUrl: input.stage_url,
});

export const listProposals = (db: Store): Proposal[] => newestFirst(db.select().from(proposals).all().map(rowOf));

const find = (db: Store, id: string): Row | undefined => db.select().from(proposals).where(eq(proposals.id, id)).get();

export const hasProposal = (db: Store, id: string): boolean => find(db, id) !== undefined;

export const addProposal = (
  db: Store,
  input: ProposalFields,
  id: string = randomUUID(),
  at = Date.now(),
): Proposal[] => {
  db.insert(proposals)
    .values({ id, ...valuesOf(input), createdAt: at, updatedAt: at })
    .onConflictDoNothing()
    .run();
  return listProposals(db);
};

export const editProposal = (db: Store, id: string, input: ProposalEdit): Proposal[] | null => {
  const held = find(db, id);
  if (!held) return null;
  db.update(proposals)
    .set({ ...valuesOf({ ...rowOf(held), ...named(input) }), updatedAt: Date.now() })
    .where(eq(proposals.id, id))
    .run();
  return listProposals(db);
};

export const removeProposal = (db: Store, id: string): Proposal[] | null => {
  if (!find(db, id)) return null;
  db.delete(proposals).where(eq(proposals.id, id)).run();
  return listProposals(db);
};
