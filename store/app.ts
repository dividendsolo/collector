import { readFileSync } from "node:fs";
import { z } from "zod";
import { addProposalSchema, editProposalSchema, proposalId } from "../lib/proposal-schema";
import { briefsSnapshot, importBriefMarks, setBriefItem, setBriefMark } from "./briefs";
import {
  claimCard,
  createCard,
  getCard,
  isRefused,
  listCards,
  releaseClaim,
  renewClaim,
  setParent,
  updateCard,
} from "./cards";
import { attachmentOf, attachToComment, commentsFeed, commentsOf, insertComment } from "./comments";
import type { Store } from "./db";
import { eventsOf } from "./events";
import {
  attachmentsSchema,
  claimBody,
  commentSchema,
  createSchema,
  floorBody,
  importSchema,
  issuesOf,
  parentBody,
  prioritySchema,
  releaseBody,
  renewBody,
  repoSchema,
  statusSchema,
  updateSchema,
} from "./fields";
import { raiseFloor, readFloor } from "./floors";
import { importCard } from "./import";
import { authenticate, bearer, type Keys } from "./keys";
import { resolveOldName } from "./names";
import { addProposalBlocker, listProposalBlockers, removeProposalBlocker } from "./proposal-blocks";
import { addProposal, editProposal, hasProposal, listProposals, removeProposal } from "./proposals";
import { SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX, searchCards } from "./search";

export const LIMIT_MAX = 1000;
export const LIMIT_DEFAULT = 200;

const listSchema = z.strictObject({
  repo: repoSchema.optional(),
  number: z.coerce.number().int().positive().optional(),
  status: statusSchema.optional(),
  priority: prioritySchema.optional(),
  limit: z.coerce.number().int().min(1).max(LIMIT_MAX).default(LIMIT_DEFAULT),
  offset: z.coerce.number().int().min(0).default(0),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const notThisMethod = (method: string) => json({ error: `${method} is not a call the store answers` }, 405);

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

const list = (db: Store, params: URLSearchParams): Response => {
  const parsed = listSchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json({ cards: listCards(db, parsed.data) });
};

const view = (db: Store, repo: string, number: number): Response => {
  const card = getCard(db, repo, number);
  return card ? json({ card }) : json({ error: `no card ${repo}#${number}` }, 404);
};

const history = (db: Store, repo: string, number: number): Response => {
  if (!getCard(db, repo, number)) return json({ error: `no card ${repo}#${number}` }, 404);
  return json({ events: eventsOf(db, repo, number) });
};

const readParent = (db: Store, repo: string, number: number): Response => {
  const card = getCard(db, repo, number);
  return card ? json({ parent: card.parent }) : json({ error: `no card ${repo}#${number}` }, 404);
};

const readSubIssues = (db: Store, repo: string, number: number): Response => {
  const card = getCard(db, repo, number);
  return card
    ? json({ subIssuesSummary: card.subIssuesSummary, subIssues: card.subIssues })
    : json({ error: `no card ${repo}#${number}` }, 404);
};

const readComments = (db: Store, repo: string, number: number): Response => {
  const comments = commentsOf(db, repo, number);
  return comments ? json({ comments }) : json({ error: `no card ${repo}#${number}` }, 404);
};

const bodyOf = async (request: Request): Promise<Record<string, unknown> | null> => {
  const given = await request.json().catch(() => null);
  return given && typeof given === "object" && !Array.isArray(given) ? (given as Record<string, unknown>) : null;
};

const write = async (
  db: Store,
  action: string,
  machine: string,
  repo: string,
  number: number,
  request: Request,
): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);

  if (action === "claim") {
    const parsed = claimBody.safeParse(given);
    if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
    const result = claimCard(db, repo, number, {
      from: parsed.data.from,
      to: parsed.data.to,
      who: parsed.data.who,
      holder: machine,
    });
    return isRefused(result) ? json({ error: result.error }, result.code) : json({ card: result });
  }

  const parsed = (action === "renew" ? renewBody : releaseBody).safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);

  const result =
    action === "renew"
      ? renewClaim(db, repo, number, machine)
      : releaseClaim(db, repo, number, { who: parsed.data.who, holder: machine });
  return isRefused(result) ? json({ error: result.error }, result.code) : json({ card: result });
};

const patch = async (db: Store, repo: string, number: number, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = updateSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const { who, ...changes } = parsed.data;
  const card = updateCard(db, repo, number, changes, who);
  if (!card) return json({ error: `no card ${repo}#${number}` }, 404);
  if (isRefused(card)) return json({ error: card.error }, card.code);
  return json({ card, events: eventsOf(db, card.repo, card.number) });
};

const writeParent = async (db: Store, repo: string, number: number, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = parentBody.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const card = setParent(db, repo, number, parsed.data);
  if (!card) return json({ error: `no card ${repo}#${number}` }, 404);
  if (isRefused(card)) return json({ error: card.error }, card.code);
  return json({ card, events: eventsOf(db, card.repo, card.number) });
};

const searchSchema = z.strictObject({
  q: z.string().trim().min(1, "q is the word or words to search for"),
  repo: repoSchema.optional(),
  limit: z.coerce.number().int().min(1).max(SEARCH_LIMIT_MAX).default(SEARCH_LIMIT_DEFAULT),
});

const feedSchema = z.strictObject({
  first: z.string().min(1, "first is the words a comment's first line starts with").max(200).optional(),
  limit: z.coerce.number().int().min(1).max(LIMIT_MAX).default(LIMIT_DEFAULT),
});

const feed = (db: Store, params: URLSearchParams): Response => {
  const parsed = feedSchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json({ comments: commentsFeed(db, parsed.data.first ?? null, parsed.data.limit) });
};

const search = (db: Store, params: URLSearchParams): Response => {
  const parsed = searchSchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json({ cards: searchCards(db, parsed.data) });
};

const make = async (db: Store, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = createSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const { who, ...fields } = parsed.data;
  const card = createCard(db, { ...fields, who });
  return json({ card, events: eventsOf(db, card.repo, card.number) }, 201);
};

const imported = async (db: Store, filesRoot: string, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = importSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const { who, ...fields } = parsed.data;
  const result = importCard(db, { ...fields, who }, filesRoot);
  if (isRefused(result)) return json({ error: result.error }, result.code);
  const { card } = result;
  return json({ card, events: eventsOf(db, card.repo, card.number) }, result.changed ? 201 : 200);
};

const floorOf = (db: Store, repo: string): Response => json({ repo, floor: readFloor(db, repo) });

const setFloor = async (db: Store, repo: string, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = floorBody.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const raised = raiseFloor(db, repo, parsed.data.floor);
  return isRefused(raised) ? json({ error: raised.error }, raised.code) : json(raised);
};

const writeComment = async (
  db: Store,
  filesRoot: string,
  repo: string,
  number: number,
  request: Request,
): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = commentSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const written = insertComment(db, repo, number, parsed.data, filesRoot);
  if ("error" in written) return json({ error: written.error }, written.code);
  return json({ comment: written, comments: commentsOf(db, repo, number) ?? [] });
};

const attachFiles = async (
  db: Store,
  filesRoot: string,
  repo: string,
  number: number,
  id: number,
  request: Request,
): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = attachmentsSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const written = attachToComment(db, repo, number, id, parsed.data.attachments, filesRoot);
  return "error" in written ? json({ error: written.error }, written.code) : json({ comment: written });
};

const briefKeySchema = z.string().trim().min(1, "key names the brief").max(500);

const briefMarkSchema = z
  .strictObject({
    key: briefKeySchema,
    read: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine((given) => given.read !== undefined || given.archived !== undefined, "a write sets read or archived");

const briefItemSchema = z.strictObject({
  key: briefKeySchema,
  item: z.number().int().min(0, "item is a whole number from 0"),
  done: z.boolean(),
});

const briefImportSchema = z.strictObject({ marks: z.unknown() });

const sendBriefs = (db: Store): Response => json(briefsSnapshot(db));

const setOneBriefMark = async (db: Store, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = briefMarkSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json({ marks: setBriefMark(db, parsed.data.key, parsed.data) });
};

const setOneBriefItem = async (db: Store, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = briefItemSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json({ marks: setBriefItem(db, parsed.data.key, parsed.data.item, parsed.data.done) });
};

const importBriefs = async (db: Store, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = briefImportSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  return json(importBriefMarks(db, parsed.data.marks));
};

const sendProposalList = (db: Store): Response => json({ proposals: listProposals(db) });

const addOneProposal = async (db: Store, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = addProposalSchema.safeParse(given);
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const { id, created_at, ...fields } = parsed.data;
  if (id && hasProposal(db, id)) return json({ error: `a proposal with the id ${id} already exists` }, 409);
  return json({ proposals: addProposal(db, fields, id, created_at) }, 201);
};

const editOneProposal = async (db: Store, id: string, request: Request): Promise<Response> => {
  const given = await bodyOf(request);
  if (!given) return json({ error: "the body must be a JSON object" }, 400);
  const parsed = editProposalSchema.safeParse({ ...given, id });
  if (!parsed.success) return json({ error: issuesOf(parsed.error) }, 400);
  const next = editProposal(db, id, parsed.data);
  return next ? json({ proposals: next }) : json({ error: `no proposal with the id ${id}` }, 404);
};

const removeOneProposal = (db: Store, id: string): Response => {
  const next = removeProposal(db, id);
  return next ? json({ proposals: next }) : json({ error: `no proposal with the id ${id}` }, 404);
};

const sendFile = (db: Store, filesRoot: string, repo: string, number: number, id: number): Response => {
  const found = attachmentOf(db, repo, number, id, filesRoot);
  if (!found) return json({ error: `no attachment ${id} on ${repo}#${number}` }, 404);
  let bytes: Buffer;
  try {
    bytes = readFileSync(found.path);
  } catch {
    return json({ error: `attachment ${id}'s file is missing` }, 404);
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": found.type,
      "content-length": String(bytes.length),
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const createHandler =
  (db: Store, keys: Keys, filesRoot: string) =>
  async (request: Request): Promise<Response> => {
    const machine = authenticate(keys, bearer(request.headers.get("authorization")));
    if (!machine) return json({ error: "unauthorized" }, 401);

    const url = new URL(request.url);
    if (url.pathname === "/v1/cards") {
      if (request.method === "GET") return list(db, url.searchParams);
      if (request.method === "POST") return make(db, request);
      return notThisMethod(request.method);
    }
    if (url.pathname === "/v1/search") {
      return request.method === "GET" ? search(db, url.searchParams) : notThisMethod(request.method);
    }
    if (url.pathname === "/v1/comments") {
      return request.method === "GET" ? feed(db, url.searchParams) : notThisMethod(request.method);
    }
    if (url.pathname === "/v1/import") {
      return request.method === "POST" ? imported(db, filesRoot, request) : notThisMethod(request.method);
    }
    if (url.pathname === "/v1/briefs") {
      if (request.method === "GET") return sendBriefs(db);
      if (request.method === "POST") return setOneBriefMark(db, request);
      return notThisMethod(request.method);
    }
    if (url.pathname === "/v1/briefs/done") {
      return request.method === "POST" ? setOneBriefItem(db, request) : notThisMethod(request.method);
    }
    if (url.pathname === "/v1/briefs/import") {
      return request.method === "POST" ? importBriefs(db, request) : notThisMethod(request.method);
    }
    if (url.pathname === "/v1/proposals") {
      if (request.method === "GET") return sendProposalList(db);
      if (request.method === "POST") return addOneProposal(db, request);
      return notThisMethod(request.method);
    }

    const proposal = /^\/v1\/proposals\/(.+)$/.exec(url.pathname);
    if (proposal) {
      const id = safeDecode(proposal[1]);
      if (!id || !proposalId.safeParse(id).success) return json({ error: "id is a proposal's id" }, 400);
      if (request.method === "PUT") return editOneProposal(db, id, request);
      if (request.method === "DELETE") return removeOneProposal(db, id);
      return notThisMethod(request.method);
    }

    const floor = /^\/v1\/repos\/(.+)\/floor$/.exec(url.pathname);
    if (floor) {
      const repo = safeDecode(floor[1]);
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (request.method === "GET") return floorOf(db, repo);
      if (request.method === "PUT") return setFloor(db, repo, request);
      return notThisMethod(request.method);
    }

    const numbers = /^\/v1\/cards\/by-number\/(\d+)$/.exec(url.pathname);
    if (numbers) {
      const number = Number(numbers[1]);
      if (!Number.isSafeInteger(number) || number < 1) return json({ error: "number must be a whole number" }, 400);
      return request.method === "GET"
        ? json({ cards: listCards(db, { number, limit: LIMIT_MAX, offset: 0 }) })
        : notThisMethod(request.method);
    }

    const attachment = /^\/v1\/cards\/(.+)\/(\d+)\/attachments\/(\d+)$/.exec(url.pathname);
    if (attachment) {
      const repo = safeDecode(attachment[1]);
      const number = Number(attachment[2]);
      const id = Number(attachment[3]);
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (!Number.isSafeInteger(number) || !Number.isSafeInteger(id))
        return json({ error: "number must be a whole number" }, 400);
      const at = resolveOldName(db, repo, number);
      return request.method === "GET" ? sendFile(db, filesRoot, at.repo, at.number, id) : notThisMethod(request.method);
    }

    const commentFiles = /^\/v1\/cards\/(.+)\/(\d+)\/comments\/(\d+)\/attachments$/.exec(url.pathname);
    if (commentFiles) {
      const repo = safeDecode(commentFiles[1]);
      const number = Number(commentFiles[2]);
      const commentId = Number(commentFiles[3]);
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (!Number.isSafeInteger(number) || !Number.isSafeInteger(commentId))
        return json({ error: "number must be a whole number" }, 400);
      const at = resolveOldName(db, repo, number);
      return request.method === "POST"
        ? attachFiles(db, filesRoot, at.repo, at.number, commentId, request)
        : notThisMethod(request.method);
    }

    const proposalBlockers = /^\/v1\/cards\/(.+)\/(\d+)\/proposal-blockers(?:\/(.+))?$/.exec(url.pathname);
    if (proposalBlockers) {
      const repo = safeDecode(proposalBlockers[1]);
      const number = Number(proposalBlockers[2]);
      const ref = proposalBlockers[3] ? safeDecode(proposalBlockers[3]) : null;
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (!Number.isSafeInteger(number)) return json({ error: "number must be a whole number" }, 400);
      const at = resolveOldName(db, repo, number);
      if (request.method === "GET") {
        const list = listProposalBlockers(db, at.repo, at.number);
        return list ? json({ blockers: list }) : json({ error: `no card ${at.repo}#${at.number}` }, 404);
      }
      if (request.method === "POST") {
        return (async () => {
          const given = await bodyOf(request);
          if (!given || typeof given.proposal !== "string" || !given.proposal.trim())
            return json({ error: "the body needs the proposal's id or client name" }, 400);
          const who = typeof given.who === "string" ? given.who : "unknown";
          const result = addProposalBlocker(db, at.repo, at.number, given.proposal.trim(), who);
          return typeof result === "string" ? json({ error: result }, 404) : json({ blocker: result });
        })();
      }
      if (request.method === "DELETE") {
        const refToDrop = ref ?? "";
        return removeProposalBlocker(db, at.repo, at.number, refToDrop)
          ? json({ removed: true })
          : json({ error: `no proposal blocker ${refToDrop}` }, 404);
      }
      return notThisMethod(request.method);
    }

    const parent = /^\/v1\/cards\/(.+)\/(\d+)\/parent$/.exec(url.pathname);
    if (parent) {
      const repo = safeDecode(parent[1]);
      const number = Number(parent[2]);
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (!Number.isSafeInteger(number)) return json({ error: "number must be a whole number" }, 400);
      const at = resolveOldName(db, repo, number);
      if (request.method === "GET") return readParent(db, at.repo, at.number);
      if (request.method === "PUT") return writeParent(db, at.repo, at.number, request);
      return notThisMethod(request.method);
    }

    const subIssues = /^\/v1\/cards\/(.+)\/(\d+)\/sub-issues$/.exec(url.pathname);
    if (subIssues) {
      const repo = safeDecode(subIssues[1]);
      const number = Number(subIssues[2]);
      if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
      if (!Number.isSafeInteger(number)) return json({ error: "number must be a whole number" }, 400);
      const at = resolveOldName(db, repo, number);
      return request.method === "GET" ? readSubIssues(db, at.repo, at.number) : notThisMethod(request.method);
    }

    const one = /^\/v1\/cards\/(.+)\/(\d+)(?:\/(events|claim|renew|release|comments))?$/.exec(url.pathname);
    if (!one) return json({ error: "no such call" }, 404);

    const repo = safeDecode(one[1]);
    const number = Number(one[2]);
    if (!repo || !repoSchema.safeParse(repo).success) return json({ error: "repo must be owner/name" }, 400);
    if (!Number.isSafeInteger(number)) return json({ error: "number must be a whole number" }, 400);
    const at = resolveOldName(db, repo, number);
    if (!one[3]) {
      if (request.method === "GET") return view(db, at.repo, at.number);
      if (request.method === "PATCH") return patch(db, at.repo, at.number, request);
      return notThisMethod(request.method);
    }
    if (one[3] === "events") {
      return request.method === "GET" ? history(db, at.repo, at.number) : notThisMethod(request.method);
    }
    if (one[3] === "comments") {
      if (request.method === "GET") return readComments(db, at.repo, at.number);
      if (request.method === "POST") return writeComment(db, filesRoot, at.repo, at.number, request);
      return notThisMethod(request.method);
    }
    if (request.method !== "POST") return notThisMethod(request.method);
    return write(db, one[3], machine, at.repo, at.number, request);
  };
