import type { BudgetRange, Decider, WorkKind } from "./proposal-checks";

export const PROPOSAL_STATUSES = ["draft", "waiting", "pending", "approved", "rejected", "signed"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const OPEN_STATUSES: readonly ProposalStatus[] = ["draft", "waiting", "pending", "approved"];

export interface Proposal {
  id: string;
  client: string;
  title: string;
  amount: number;
  currency: string;
  email: string | null;
  status: ProposalStatus;
  sent_at: string | null;
  decided_at: string | null;
  inquiry_at: string | null;
  notes: string;
  what: WorkKind | null;
  budget: BudgetRange | null;
  decides: Decider | null;
  live_by: string | null;
  letter: string | null;
  source: string | null;
  lead_id: string | null;
  repo?: string | null;
  live_url?: string | null;
  stage_url?: string | null;
  created_at: number;
  updated_at: number;
}

export function pipelineValue(list: Proposal[]): { currency: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const p of list) {
    if (!OPEN_STATUSES.includes(p.status)) continue;
    totals.set(p.currency, (totals.get(p.currency) || 0) + p.amount);
  }
  return [...totals]
    .map(([currency, total]) => ({ currency, total }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function newestFirst(list: Proposal[]): Proposal[] {
  return [...list].sort(
    (a, b) =>
      Number(!a.sent_at) - Number(!b.sent_at) ||
      (b.sent_at || "").localeCompare(a.sent_at || "") ||
      b.created_at - a.created_at,
  );
}

export const named = <T extends object>(input: T): Partial<T> =>
  Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Partial<T>;

export const proposalRowId = (id: string) => `proposal-${id}`;
