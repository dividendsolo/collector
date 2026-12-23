import { localDay } from "./proposal-checks";
import type { ProposalEdit } from "./proposal-schema";
import type { Proposal } from "./proposals";

export const DECISIONS = ["approved", "rejected"] as const;
export type Decision = (typeof DECISIONS)[number];

export const rejectedNotes = (notes: string, reason: string): string => {
  const said = reason.trim();
  if (!said) return notes;
  const line = `Rejected: ${said}`;
  return notes.trim() ? `${notes.trimEnd()}\n\n${line}` : line;
};

export const decisionEdit = (p: Proposal, decision: Decision, reason: string, at: Date = new Date()): ProposalEdit => ({
  client: p.client,
  title: p.title,
  amount: p.amount,
  currency: p.currency,
  email: p.email,
  sent_at: p.sent_at,
  inquiry_at: p.inquiry_at,
  what: p.what,
  budget: p.budget,
  decides: p.decides,
  live_by: p.live_by,
  lead_id: p.lead_id,
  status: decision,
  decided_at: localDay(at),
  notes: rejectedNotes(p.notes, decision === "rejected" ? reason : ""),
});
