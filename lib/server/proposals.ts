import { type Check, checkRules, checksOf, localDay } from "../proposal-checks";
import type { ProposalEdit, ProposalFields } from "../proposal-schema";
import { countCards, type ProposalWork, type WorkByProposal } from "../proposal-work";
import { type Proposal, pipelineValue } from "../proposals";
import { cardStore, NO_CARD_STORE, repoCardStatuses } from "./card-store";
import { config } from "./config";
import { removeSource } from "./proposal-source";
import {
  addProposal as addInFile,
  deleteProposal as deleteInFile,
  editProposal as editInFile,
  listProposals as listInFile,
  readProposals as readInFile,
} from "./proposals-file";
import {
  addProposal as addInStore,
  deleteProposal as deleteInStore,
  editProposal as editInStore,
  listProposals as listInStore,
  ProposalsStoreError,
} from "./proposals-store";
import { StateFileError } from "./state-file";

export { ProposalsStoreError };

export const proposalsInStore = (): boolean => cardStore() !== null;

export const KEPT_IN_STORE = "the card store";
export const KEPT_IN_FILE = "proposals.json beside config.json";

export const keptIn = (): string => (proposalsInStore() ? KEPT_IN_STORE : KEPT_IN_FILE);

const workOf = async (repo: string): Promise<ProposalWork> => {
  try {
    const store = cardStore();
    return store ? countCards(await repoCardStatuses(store, repo)) : { why: NO_CARD_STORE };
  } catch (e) {
    return { why: (e as Error).message };
  }
};

async function workByProposal(list: Proposal[]): Promise<WorkByProposal> {
  const repos = [...new Set(list.flatMap((p) => p.repo ?? []))];
  const counted = new Map(await Promise.all(repos.map(async (repo) => [repo, await workOf(repo)] as const)));
  return Object.fromEntries(
    list.flatMap((p) => {
      const work = p.repo ? counted.get(p.repo) : undefined;
      return work ? [[p.id, work]] : [];
    }),
  );
}

export const proposalsView = async (list: Proposal[]) => {
  const rules = checkRules(config().proposal_checks);
  const today = localDay(new Date());
  const checks: Record<string, Check[]> = {};
  for (const proposal of list) checks[proposal.id] = checksOf(proposal, rules, today);
  return {
    proposals: list,
    pipeline: pipelineValue(list),
    kept: keptIn(),
    checks,
    work: await workByProposal(list),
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

export async function proposalsRead(): Promise<Awaited<ReturnType<typeof proposalsView>> & { why?: string }> {
  if (!proposalsInStore()) {
    try {
      const read = readInFile();
      return read.why ? { ...(await proposalsView(read.list)), why: read.why } : await proposalsView(read.list);
    } catch (e) {
      if (e instanceof StateFileError) return { ...(await proposalsView([])), why: e.message };
      throw e;
    }
  }
  try {
    return await proposalsView(await listInStore());
  } catch (e) {
    if (e instanceof ProposalsStoreError) return { ...(await proposalsView([])), why: e.message };
    throw e;
  }
}
