import { randomUUID } from "node:crypto";
import { type ProposalEdit, type ProposalFields, proposalRecord } from "../proposal-schema";
import { named, newestFirst, type Proposal } from "../proposals";
import { PROPOSALS_PATH } from "./paths";
import { readStateFile, refuseStateFile, StateFileError, saveStateFile } from "./state-file";

function load(): { list: Proposal[]; refused: number } {
  const read = readStateFile(PROPOSALS_PATH);
  if (!read.found) return { list: [], refused: 0 };
  if (!Array.isArray(read.value)) refuseStateFile(PROPOSALS_PATH, "is not a list; fix it by hand");
  const list = read.value.flatMap((row) => {
    const known = proposalRecord.safeParse(row);
    return known.success ? [known.data as Proposal] : [];
  });
  return { list: newestFirst(list), refused: read.value.length - list.length };
}

const refusedWhy = (n: number) =>
  `${PROPOSALS_PATH} holds ${n} row(s) this page does not accept; fix them by hand, nothing is written until then`;

export const listProposals = (): Proposal[] => load().list;

export const readProposals = (): { list: Proposal[]; why?: string } => {
  const { list, refused } = load();
  return refused ? { list, why: refusedWhy(refused) } : { list };
};

function current(): Proposal[] {
  const { list, refused } = load();
  if (refused) throw new StateFileError(refusedWhy(refused));
  return list;
}

function save(list: Proposal[]): Proposal[] {
  const next = newestFirst(list);
  saveStateFile(PROPOSALS_PATH, next);
  return next;
}

export function addProposal(input: ProposalFields): Proposal[] {
  const at = Date.now();
  const p: Proposal = {
    ...input,
    source: input.source ?? null,
    currency: input.currency.toUpperCase(),
    id: randomUUID(),
    created_at: at,
    updated_at: at,
  };
  return save([...current(), p]);
}

export function editProposal(id: string, input: ProposalEdit): Proposal[] | null {
  const list = current();
  const at = list.findIndex((p) => p.id === id);
  if (at < 0) return null;
  const next = [...list];
  next[at] = {
    ...list[at],
    ...named(input),
    currency: input.currency.toUpperCase(),
    updated_at: Date.now(),
  };
  return save(next);
}

export function deleteProposal(id: string): Proposal[] | null {
  const list = current();
  const next = list.filter((p) => p.id !== id);
  return next.length === list.length ? null : save(next);
}
