import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type ProposalEdit, type ProposalFields, proposalRecord } from "../proposal-schema";
import { named, newestFirst, type Proposal } from "../proposals";
import { PROPOSALS_PATH } from "./paths";
import { writeJson } from "./write-json";

export class ProposalsFileError extends Error {
  constructor(
    message: string,
    public code = 409,
  ) {
    super(message);
    this.name = "ProposalsFileError";
  }
}

function load(): { list: Proposal[]; refused: number } {
  let text: string;
  try {
    text = fs.readFileSync(PROPOSALS_PATH, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { list: [], refused: 0 };
    throw new ProposalsFileError(`${PROPOSALS_PATH} could not be read (${(e as Error).message}); nothing was written`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ProposalsFileError(
      `${PROPOSALS_PATH} does not parse as JSON (${(e as Error).message}); fix it by hand, nothing was written`,
    );
  }
  if (!Array.isArray(raw))
    throw new ProposalsFileError(`${PROPOSALS_PATH} is not a list; fix it by hand, nothing was written`);
  const list = raw.flatMap((row) => {
    const known = proposalRecord.safeParse(row);
    return known.success ? [known.data as Proposal] : [];
  });
  return { list: newestFirst(list), refused: raw.length - list.length };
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
  if (refused) throw new ProposalsFileError(refusedWhy(refused));
  return list;
}

function save(list: Proposal[]): Proposal[] {
  const next = newestFirst(list);
  fs.mkdirSync(path.dirname(PROPOSALS_PATH), { recursive: true });
  writeJson(PROPOSALS_PATH, next);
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
