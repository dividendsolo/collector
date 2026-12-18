import { type Check, checkRules, checksOf, localDay } from "../proposal-checks";
import type { ProposalEdit, ProposalFields } from "../proposal-schema";
import { type Proposal, pipelineValue } from "../proposals";
import { cardStore } from "./card-store";
import { config } from "./config";
import { ProposalSourceError, removeSource } from "./proposal-source";
import {
  addProposal as addInFile,
  deleteProposal as deleteInFile,
  editProposal as editInFile,
  listProposals as listInFile,
  ProposalsFileError,
  readProposals as readInFile,
} from "./proposals-file";
import {
  addProposal as addInStore,
  deleteProposal as deleteInStore,
  editProposal as editInStore,
  listProposals as listInStore,
  ProposalsStoreError,
} from "./proposals-store";
import { json } from "./respond";

export { ProposalsFileError, ProposalsStoreError };

export const proposalsInStore = (): boolean => cardStore() !== null;

export const KEPT_IN_STORE = "the card store";
export const KEPT_IN_FILE = "proposals.json beside config.json";

export const keptIn = (): string => (proposalsInStore() ? KEPT_IN_STORE : KEPT_IN_FILE);

export const proposalsView = (list: Proposal[]) => {
  const rules = checkRules(config().proposal_checks);
  const today = localDay(new Date());
  const checks: Record<string, Check[]> = {};
  for (const proposal of list) checks[proposal.id] = checksOf(proposal, rules, today);
  return {
    proposals: list,
    pipeline: pipelineValue(list),
    kept: keptIn(),
    checks,
  };
};

export async function listProposals(): Promise<Proposal[]> {
  return proposalsInStore() ? listInStore() : listInFile();
}

export async function addProposal(input: ProposalFields): Promise<Proposal[]> {
  return proposalsInStore() ? addInStore(input) : addInFile(input);
}

export async function editProposal(id: string, input: ProposalEdit): Promise<Proposal[] | null> {
  return proposalsInStore() ? editInStore(id, input) : editInFile(id, input);
}

export async function deleteProposal(id: string): Promise<Proposal[] | null> {
  const source = (await listProposals()).find((proposal) => proposal.id === id)?.source ?? null;
  const next = proposalsInStore() ? await deleteInStore(id) : deleteInFile(id);
  if (next && source) removeSource(source);
  return next;
}

export type ProposalsRead = Awaited<ReturnType<typeof proposalsRead>>;

export function proposalRefusal(e: unknown): Response {
  if (e instanceof ProposalSourceError) return json({ why: e.message }, e.code);
  if (e instanceof ProposalsFileError) return json({ why: e.message }, e.code);
  if (e instanceof ProposalsStoreError) return json({ why: e.message }, e.status === 404 ? 404 : 503);
  throw e;
}

export async function proposalsRead(): Promise<ReturnType<typeof proposalsView> & { why?: string }> {
  if (!proposalsInStore()) {
    try {
      const read = readInFile();
      return read.why ? { ...proposalsView(read.list), why: read.why } : proposalsView(read.list);
    } catch (e) {
      if (e instanceof ProposalsFileError) return { ...proposalsView([]), why: e.message };
      throw e;
    }
  }
  try {
    return proposalsView(await listInStore());
  } catch (e) {
    if (e instanceof ProposalsStoreError) return { ...proposalsView([]), why: e.message };
    throw e;
  }
}
