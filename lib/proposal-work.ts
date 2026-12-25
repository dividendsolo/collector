import type { Proposal } from "./proposals";

export interface CardCount {
  total: number;
  open: number;
  last: number;
}

export type ProposalWork = CardCount | { why: string };

export type WorkByProposal = Record<string, ProposalWork>;

const cards = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;

export const countCards = (list: { number: number; status: string }[]): CardCount => ({
  total: list.length,
  open: list.filter((card) => card.status !== "closed").length,
  last: Math.max(0, ...list.map((card) => card.number)),
});

export const finished = (work: ProposalWork | undefined): work is CardCount =>
  !!work && !("why" in work) && work.total > 0 && work.open === 0;

export const workText = (work: ProposalWork): string => {
  if ("why" in work) return "Cards not read";
  if (!work.total) return "No cards yet";
  if (work.open) return `${work.open} of ${cards(work.total)} open`;
  return work.total === 1 ? "The 1 card is done" : `All ${cards(work.total)} done`;
};

export const workDone = <P extends Pick<Proposal, "id" | "status">>(
  proposals: P[],
  work: WorkByProposal,
): { proposal: P; count: CardCount }[] =>
  proposals.flatMap((proposal) => {
    const count = work[proposal.id];
    const won = proposal.status === "approved" || proposal.status === "signed";
    return won && finished(count) ? [{ proposal, count }] : [];
  });
