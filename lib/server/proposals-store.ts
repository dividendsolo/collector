import { type ProposalEdit, type ProposalFields, proposalRecord } from "../proposal-schema";
import { newestFirst, type Proposal } from "../proposals";
import { cardStore, NO_CARD_STORE, storeKey } from "./card-store";
import { bearer, fetchWithTimeout, getJson, HttpError, why } from "./http";

export const PROPOSALS_TIMEOUT_S = 10;

export class ProposalsStoreError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "ProposalsStoreError";
  }
}

interface StoreAccess {
  url: string;
  key: string;
}

const access = (): StoreAccess => {
  const store = cardStore();
  if (!store) throw new ProposalsStoreError(NO_CARD_STORE, 501);
  try {
    return { url: `${store.url}/v1/proposals`, key: storeKey(store) };
  } catch (e) {
    throw new ProposalsStoreError((e as Error).message, 503);
  }
};

const oneUrl = (at: StoreAccess, id: string) => `${at.url}/${encodeURIComponent(id)}`;

const rowsOf = (answer: unknown): Proposal[] => {
  const rows = (answer as { proposals?: unknown } | null)?.proposals;
  if (!Array.isArray(rows)) throw new ProposalsStoreError("the card store answered no proposals", 502);
  const known = rows.flatMap((row) => {
    const one = proposalRecord.safeParse(row);
    return one.success ? [one.data as Proposal] : [];
  });
  return newestFirst(known);
};

const refused = (e: unknown): ProposalsStoreError => {
  if (e instanceof HttpError)
    return new ProposalsStoreError(
      e.code === 401 ? "the card store refused the key (401)" : `the card store answered ${e.code}`,
      e.code,
    );
  return new ProposalsStoreError(`the card store did not answer: ${why(e)}`, 502);
};

export async function listProposals(): Promise<Proposal[]> {
  const at = access();
  try {
    return rowsOf(await getJson<unknown>(at.url, bearer(at.key), PROPOSALS_TIMEOUT_S));
  } catch (e) {
    throw refused(e);
  }
}

async function write(at: StoreAccess, url: string, method: string, body?: unknown): Promise<Proposal[]> {
  let answer: Response;
  try {
    answer = await fetchWithTimeout(
      url,
      {
        method,
        headers: { ...bearer(at.key), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      PROPOSALS_TIMEOUT_S,
    );
  } catch (e) {
    throw new ProposalsStoreError(`the card store did not answer: ${why(e)}`, 502);
  }
  const given = (await answer.json().catch(() => null)) as { error?: string } | null;
  if (answer.status === 404) throw new ProposalsStoreError(given?.error ?? "the card store has no such proposal", 404);
  if (!answer.ok)
    throw new ProposalsStoreError(
      given?.error || `the card store refused the change (HTTP ${answer.status})`,
      answer.status,
    );
  return rowsOf(given);
}

export function addProposal(input: ProposalFields): Promise<Proposal[]> {
  const at = access();
  return write(at, at.url, "POST", input);
}

export function editProposal(id: string, input: ProposalEdit): Promise<Proposal[]> {
  const at = access();
  return write(at, oneUrl(at, id), "PUT", input);
}

export function deleteProposal(id: string): Promise<Proposal[]> {
  const at = access();
  return write(at, oneUrl(at, id), "DELETE");
}
