import type {
  CardEvent,
  CardHistory,
  CardLink,
  CardNew,
  CardWrite,
  NotBefore,
  ProposalBlocker,
  StoreAttachment,
  StoreCard,
  StoreComment,
} from "../card-store";
import type { StoreComment as FeedComment } from "../messages";
import { ownerKey, ownerSetting } from "../owner";
import { PROPOSALS_URL } from "../priority";
import type { Blocker, Hold, Row } from "./board";
import type { CardSource, StoreHealth } from "./card-source";
import type { Board, StoreSource } from "./config";
import { config, repoNames } from "./config";
import { secret } from "./env";
import { bearer, fetchWithTimeout, getJson, HttpError, why } from "./http";
import { cardText, pickReason, type Reason } from "./text";

export const COLLECTOR_WHO = ownerKey(ownerSetting());

export const STORE_LIMIT = 1000;
export const STORE_MAX_PAGES = 10;
export const STORE_TIMEOUT_MS = 10_000;

const TIMEOUT_S = STORE_TIMEOUT_MS / 1000;

export type { StoreHealth } from "./card-source";
export { STORE_OK } from "./card-source";

export const cardUrl = (repo: string, number: number) => `#/card/${repo}/${number}`;

export function storeHost(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":")) return null;
    return host;
  } catch {
    return null;
  }
}

export function storeReading(prev: StoreHealth, store: StoreSource, why: string | null, now = Date.now()): StoreHealth {
  const host = storeHost(store.url);
  if (!why) return { host, ok: true, since: null, error: null };
  return { host, ok: false, since: prev.ok ? now : prev.since, error: why };
}

export interface StoreRead {
  cards: StoreCard[] | null;
  repos: Set<string> | null;
  store: StoreHealth;
}

export async function readStore(store: StoreSource, prev: StoreHealth): Promise<StoreRead> {
  try {
    const cards = await readStoreCards(store);
    return { cards, repos: new Set(cards.map((card) => card.repo)), store: storeReading(prev, store, null) };
  } catch (error) {
    const failure = String((error as Error).message).slice(0, 300);
    console.log(`[board] card store read failed: ${failure}`);
    return { cards: null, repos: null, store: storeReading(prev, store, failure) };
  }
}

export const COMMENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

export const COMMENT_MAX_BYTES = 8 * 1024 * 1024;

export class CardStoreError extends Error {
  constructor(
    message: string,
    public code: number | null = null,
  ) {
    super(message);
    this.name = "CardStoreError";
  }
}

export const NO_CARD_STORE = "no card store is configured: add store to config.json";

const REPO = /^[\w.-]+\/[\w.-]+$/;

const text = (value: unknown) => (typeof value === "string" ? value : "");

export function cardStore(store = config().store): StoreSource | null {
  if (!store || typeof store.url !== "string" || !store.url || typeof store.key !== "string" || !store.key) return null;
  return { url: store.url.replace(/\/+$/, ""), key: store.key };
}

export const storeKey = (store: StoreSource) => {
  const key = secret(store.key);
  if (!key) throw new CardStoreError(`the card store's key is not set: ${store.key} in .env`, 503);
  return key;
};

const cardOf = (value: unknown): StoreCard | null => {
  if (!value || typeof value !== "object") return null;
  const card = value as Record<string, unknown>;
  if (!REPO.test(text(card.repo)) || !Number.isSafeInteger(card.number)) return null;
  if (!text(card.title) || !text(card.status) || !text(card.priority)) return null;
  return {
    repo: text(card.repo),
    number: card.number as number,
    title: text(card.title),
    body: text(card.body),
    status: text(card.status),
    priority: text(card.priority),
    type: text(card.type),
    area: text(card.area),
    labels: labelsOf(card.labels),
    attachments: filesOf(card.attachments),
    blockedBy: linksOf(card.blockedBy),
    proposalBlockers: proposalsOf(card.proposalBlockers),
    notBefore: scheduleOf(card.notBefore),
    createdAt: text(card.createdAt),
    updatedAt: text(card.updatedAt),
  };
};

export function storedCards(answer: unknown): StoreCard[] {
  const cards = (answer as { cards?: unknown } | null)?.cards;
  if (!Array.isArray(cards)) return [];
  return cards.map(cardOf).filter((card): card is StoreCard => card !== null);
}

function proposalsOf(value: unknown): ProposalBlocker[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (one): one is ProposalBlocker =>
      !!one &&
      typeof one === "object" &&
      typeof (one as ProposalBlocker).id === "string" &&
      typeof (one as ProposalBlocker).client === "string" &&
      typeof (one as ProposalBlocker).title === "string" &&
      typeof (one as ProposalBlocker).status === "string",
  );
}

function linksOf(value: unknown): StoreCard["blockedBy"] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (one): one is CardLink =>
      !!one &&
      typeof one === "object" &&
      typeof (one as CardLink).repo === "string" &&
      Number.isSafeInteger((one as CardLink).number),
  );
}

function scheduleOf(value: unknown): NotBefore | null {
  if (!value || typeof value !== "object") return null;
  const when = value as Partial<NotBefore>;
  if (typeof when.at !== "string" || typeof when.status !== "string" || typeof when.reason !== "string") return null;
  return { at: when.at, status: when.status, reason: when.reason };
}

function labelsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
}

function filesOf(value: unknown): StoreAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (one): one is StoreAttachment =>
      !!one &&
      typeof one === "object" &&
      Number.isSafeInteger((one as StoreAttachment).id) &&
      typeof (one as StoreAttachment).name === "string" &&
      typeof (one as StoreAttachment).type === "string",
  );
}

const urlOf = (store: StoreSource, repo: string, number: number) =>
  `${store.url}/v1/cards/${encodeURIComponent(repo)}/${number}`;

const listUrl = (store: StoreSource, offset: number, repo?: string) => {
  const url = new URL("/v1/cards", store.url);
  url.searchParams.set("limit", String(STORE_LIMIT));
  url.searchParams.set("offset", String(offset));
  if (repo) url.searchParams.set("repo", repo);
  return url.href;
};

const read = async <T>(url: string, key: string, attempts?: number): Promise<T> => {
  try {
    return await getJson<T>(url, bearer(key), TIMEOUT_S, { attempts });
  } catch (error) {
    if (error instanceof HttpError)
      throw new CardStoreError(
        error.code === 401 ? "the card store refused the key (401)" : `the card store answered ${error.code}`,
        error.code,
      );
    throw new CardStoreError(`the card store did not answer: ${why(error)}`, 502);
  }
};

const maybe = async <T>(url: string, key: string): Promise<T | null> => {
  try {
    return await read<T>(url, key);
  } catch (error) {
    if (error instanceof CardStoreError && error.code === 404) return null;
    throw error;
  }
};

async function listPage(store: StoreSource, offset: number): Promise<StoreCard[]> {
  return storedCards(await read<unknown>(listUrl(store, offset), storeKey(store), 1));
}

async function withProposalBlockers(store: StoreSource, cards: StoreCard[]): Promise<StoreCard[]> {
  const key = storeKey(store);
  await Promise.all(
    cards
      .filter((card) => card.status === "blocked")
      .map(async (card) => {
        const url = `${store.url}/v1/cards/${encodeURIComponent(card.repo)}/${card.number}/proposal-blockers`;
        try {
          const got = await read<{ blockers?: unknown }>(url, key, 1);
          card.proposalBlockers = proposalsOf(got.blockers);
        } catch {
          card.proposalBlockers = [];
        }
      }),
  );
  return cards;
}

export async function readStoreCards(store: StoreSource): Promise<StoreCard[]> {
  const cards: StoreCard[] = [];
  for (let pageNo = 0; pageNo < STORE_MAX_PAGES; pageNo++) {
    const got = await listPage(store, pageNo * STORE_LIMIT);
    cards.push(...got);
    if (got.length < STORE_LIMIT) return withProposalBlockers(store, cards);
  }
  throw new CardStoreError(
    `the card store at ${store.url} kept answering full pages after ${STORE_MAX_PAGES} of them, so the board stops reading it`,
    502,
  );
}

export async function repoCardStatuses(
  store: StoreSource,
  repo: string,
): Promise<{ number: number; status: string }[]> {
  const cards: { number: number; status: string }[] = [];
  for (let pageNo = 0; pageNo < STORE_MAX_PAGES; pageNo++) {
    const url = listUrl(store, pageNo * STORE_LIMIT, repo);
    const got = (await read<{ cards?: unknown } | null>(url, storeKey(store), 1))?.cards;
    if (!Array.isArray(got)) throw new CardStoreError("the card store answered no cards", 502);
    for (const card of got) {
      if (!Number.isSafeInteger(card?.number) || !text(card?.status))
        throw new CardStoreError(`the card store answered a card of ${repo} with no number or status`, 502);
      cards.push({ number: card.number, status: card.status });
    }
    if (got.length < STORE_LIMIT) return cards;
  }
  throw new CardStoreError(`the card store holds too many cards of ${repo} to count`, 502);
}

export function githubRepos(roster: string[], inStore: Set<string> | null): string[] {
  return inStore ? roster.filter((repo) => !inStore.has(repo)) : roster;
}

export function storeBlockers(card: StoreCard): Blocker[] {
  const all: Blocker[] = [
    ...card.blockedBy.map((b) => ({
      ref: `${b.repo.split("/").pop()}#${b.number}`,
      url: cardUrl(b.repo, b.number),
      open: b.status !== "closed",
    })),
    ...(card.proposalBlockers ?? []).map((p) => ({
      ref: `${p.client}'s proposal (${p.status})`,
      url: PROPOSALS_URL,
      open: p.status === "waiting",
    })),
  ];
  const open = all.filter((b) => b.open);
  return open.length ? open : all;
}

export function storeTip(card: StoreCard): {
  title: string;
  text: string;
  url: string;
  status?: string;
  facts?: [string, string][];
} {
  const blockers = card.status === "blocked" ? storeBlockers(card).filter((b) => b.open) : [];
  return {
    title: card.title,
    text: cardText(card.body || ""),
    url: cardUrl(card.repo, card.number),
    ...(card.status ? { status: card.status } : {}),
    ...(blockers.length ? { facts: [["Blocked by", blockers.map((b) => b.ref).join(", ")]] } : {}),
  };
}

export function storeReason(history: CardHistory, lane: string): Reason | null {
  const url = cardUrl(history.card.repo, history.card.number);
  const comments = [...history.comments]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((c) => ({ createdAt: c.at, url, body: c.body }));
  const moved = history.events
    .filter((e) => e.field === "status" && e.newValue === lane)
    .map((e) => e.at)
    .sort();
  return pickReason(comments, moved);
}

export function storeHold(when: NotBefore | null | undefined): Hold | null {
  if (!when) return null;
  const [from, time] = when.at.split("T");
  return { after: [], from, why: when.reason || null, to: when.status || null, time: time || null };
}

export function storeRows(cards: StoreCard[], board: Board | undefined, lanes: Set<string>, onGithub: string[]): Row[] {
  const skip = new Set(onGithub);
  const priorities = board?.priorities || {};
  return cards
    .filter((card) => !skip.has(card.repo) && lanes.has(card.status))
    .map((card) => ({
      repo: card.repo.split("/")[1],
      number: card.number,
      title: card.title,
      url: cardUrl(card.repo, card.number),
      lane: card.status,
      priority: Object.hasOwn(priorities, card.priority) ? card.priority : null,
      created: card.createdAt,
      since: card.updatedAt || card.createdAt,
      waitingSince: card.createdAt,
      labels: card.labels ?? [],
      area: card.area,
      type: card.type || null,
      hold: storeHold(card.notBefore),
      ...(card.status === "blocked" ? { blockers: storeBlockers(card) } : {}),
    }));
}

const CARD_PAGE = /^#\/card\/([^/]+\/[^/]+)\//;

export function storeSource(
  lanes: Set<string>,
  board: Board | undefined,
  cards: StoreCard[] | null,
  last: Row[],
): { source: CardSource; rows: Row[] } {
  const rows = cards ? storeRows(cards, board, lanes, board?.label_repos || []) : last;
  const mine = new Set(rows.map((r) => r.url));
  return {
    rows,
    source: {
      rows: async () => rows,
      holds: (all) => new Map(all.filter((r) => mine.has(r.url)).map((r) => [r.url, r.hold ?? null])),
      reasons: async (all) => {
        const answer = new Map<string, Reason | null>();
        for (const row of all.filter((r) => mine.has(r.url))) {
          const repo = row.url.match(CARD_PAGE)?.[1];
          const history = repo ? await readStoreCard(repo, row.number).catch(() => null) : null;
          answer.set(row.url, history ? storeReason(history, row.lane) : null);
        }
        return answer;
      },
      blockers: async (all) => new Map(all.filter((r) => mine.has(r.url)).map((r) => [r.url, r.blockers ?? []])),
    },
  };
}

const cardIn = (value: unknown): StoreCard => {
  const card = cardOf(value);
  if (!card) throw new CardStoreError("the card store answered without the card", 502);
  return card;
};

export async function readStoreCard(repo: string, number: number): Promise<CardHistory | null> {
  const store = cardStore();
  if (!store) return null;
  const key = storeKey(store);
  const at = urlOf(store, repo, number);
  const one = await maybe<{ card: unknown }>(at, key);
  if (!one) return null;
  const history = await maybe<{ events: CardEvent[] }>(`${at}/events`, key);
  const comments = await maybe<{ comments: StoreComment[] }>(`${at}/comments`, key);
  const card = cardIn(one.card);
  if (card.status === "blocked") {
    try {
      const gave = await read<{ blockers?: unknown }>(`${at}/proposal-blockers`, key, 1);
      card.proposalBlockers = proposalsOf(gave.blockers);
    } catch {
      card.proposalBlockers = [];
    }
  }
  return { card, events: history?.events ?? [], comments: comments?.comments ?? [] };
}

export async function readStoreEvents(repo: string, number: number): Promise<CardEvent[]> {
  const store = cardStore();
  if (!store) return [];
  const answer = await maybe<{ events: CardEvent[] }>(`${urlOf(store, repo, number)}/events`, storeKey(store));
  return Array.isArray(answer?.events) ? answer.events : [];
}

export async function searchStoreCards(q: string, limit = 50): Promise<StoreCard[]> {
  const store = cardStore();
  if (!store) throw new CardStoreError(NO_CARD_STORE, 501);
  const url = new URL("/v1/search", store.url);
  url.searchParams.set("q", q);
  url.searchParams.set("limit", String(limit));
  return storedCards(await read<unknown>(url.href, storeKey(store)));
}

export const FEED_LIMIT = 500;

const feedUrl = (store: StoreSource, first: string, limit: number) => {
  const url = new URL("/v1/comments", store.url);
  url.searchParams.set("first", first);
  url.searchParams.set("limit", String(limit));
  return url.href;
};

export function feedComments(answer: unknown): FeedComment[] {
  const comments = (answer as { comments?: unknown } | null)?.comments;
  if (!Array.isArray(comments)) return [];
  return comments.filter((one): one is FeedComment => {
    const comment = one as FeedComment;
    return (
      !!comment &&
      typeof comment === "object" &&
      Number.isSafeInteger(comment.id) &&
      REPO.test(text(comment.repo)) &&
      Number.isSafeInteger(comment.number) &&
      typeof comment.at === "string" &&
      typeof comment.body === "string"
    );
  });
}

export async function readStoreComments(first: string, limit = FEED_LIMIT): Promise<FeedComment[]> {
  const store = cardStore();
  if (!store) return [];
  return feedComments(await read<unknown>(feedUrl(store, first, limit), storeKey(store)));
}

export const cardStoreFailure = (error: unknown): { why: string; code: number } => {
  if (error instanceof CardStoreError)
    return { why: error.message, code: error.code && error.code >= 400 && error.code < 600 ? error.code : 502 };
  return { why: String(error), code: 500 };
};

export async function readStoreCardFor(shortRepo: string, number: number): Promise<CardHistory | null> {
  if (!cardStore()) return null;
  for (const name of repoNames(config(), shortRepo)) {
    const found = await readStoreCard(name, number);
    if (found) return found;
  }
  return null;
}

const send = async <T>(url: string, key: string, method: string, body: unknown): Promise<T> => {
  let answer: Response;
  try {
    answer = await fetchWithTimeout(
      url,
      { method, headers: { ...bearer(key), "content-type": "application/json" }, body: JSON.stringify(body) },
      TIMEOUT_S,
    );
  } catch (error) {
    throw new CardStoreError(`the card store did not answer: ${why(error)}`, 502);
  }
  const given = (await answer.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!answer.ok)
    throw new CardStoreError(
      given?.error || `the card store refused the change (HTTP ${answer.status})`,
      answer.status,
    );
  if (!given) throw new CardStoreError("the card store answered nothing", 502);
  return given;
};

export async function writeStoreCard(write: CardWrite): Promise<CardHistory> {
  const store = cardStore();
  if (!store) throw new CardStoreError(NO_CARD_STORE, 501);
  const key = storeKey(store);
  const { repo, number, ...values } = write;
  const given = await send<Partial<CardHistory>>(urlOf(store, repo, number), key, "PATCH", {
    who: COLLECTOR_WHO,
    ...values,
  });
  return { card: cardIn(given.card), events: given.events ?? [], comments: given.comments ?? [] };
}

export async function createStoreCard(card: CardNew): Promise<StoreCard> {
  const store = cardStore();
  if (!store) throw new CardStoreError(NO_CARD_STORE, 501);
  const made = await send<{ card?: unknown }>(`${store.url}/v1/cards`, storeKey(store), "POST", {
    who: COLLECTOR_WHO,
    ...card,
  });
  return cardIn(made.card);
}

export async function storeRepoSet(): Promise<Set<string> | null> {
  const store = cardStore();
  if (!store) return null;
  return new Set((await readStoreCards(store)).map((card) => card.repo));
}

export interface CommentFile {
  name: string;
  type: string;
  bytes: Buffer;
}

export interface CommentWrite {
  repo: string;
  number: number;
  body: string;
  file?: CommentFile;
}

export const commentTypeOf = (name: string, given: string): string | null => {
  if (Object.values(COMMENT_TYPES).includes(given)) return given;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return COMMENT_TYPES[extension] ?? null;
};

export async function writeStoreComment(write: CommentWrite): Promise<{ comments: StoreComment[] }> {
  const store = cardStore();
  if (!store) throw new CardStoreError(NO_CARD_STORE, 501);
  const key = storeKey(store);
  const type = write.file ? commentTypeOf(write.file.name, write.file.type) : null;
  if (write.file && !type) throw new CardStoreError("an attachment is a png, jpg, gif or webp", 400);
  if (write.file && write.file.bytes.length > COMMENT_MAX_BYTES)
    throw new CardStoreError(`an attachment is at most ${COMMENT_MAX_BYTES / (1024 * 1024)} MB`, 400);
  const attachments = write.file ? [{ name: write.file.name, type, data: write.file.bytes.toString("base64") }] : [];
  return send<{ comments: StoreComment[] }>(`${urlOf(store, write.repo, write.number)}/comments`, key, "POST", {
    who: COLLECTOR_WHO,
    body: write.body,
    attachments,
  });
}

export async function writeStoreCommentFor(
  shortRepo: string,
  number: number,
  body: string,
  file?: CommentFile,
): Promise<{ comments: StoreComment[] }> {
  let found = false;
  for (const name of repoNames(config(), shortRepo)) {
    found = true;
    try {
      return await writeStoreComment({ repo: name, number, body, file });
    } catch (error) {
      if (error instanceof CardStoreError && error.code === 404) continue;
      throw error;
    }
  }
  throw new CardStoreError(`no card ${shortRepo}#${number}${found ? "" : ": name the card by its repo"}`, 404);
}

const attachmentBytes = async (repo: string, number: number, id: number) => {
  const store = cardStore();
  if (!store) return null;
  const key = storeKey(store);
  let answer: Response;
  try {
    answer = await fetchWithTimeout(
      `${urlOf(store, repo, number)}/attachments/${id}`,
      { headers: bearer(key) },
      TIMEOUT_S,
    );
  } catch (error) {
    throw new CardStoreError(`the card store did not answer: ${why(error)}`, 502);
  }
  if (answer.status === 404) return null;
  if (!answer.ok) throw new CardStoreError(`the card store refused the file (HTTP ${answer.status})`, answer.status);
  return {
    bytes: Buffer.from(await answer.arrayBuffer()),
    type: answer.headers.get("content-type") ?? "application/octet-stream",
  };
};

export interface AttachmentBytes {
  bytes: Buffer;
  type: string;
}

export async function readStoreAttachment(
  shortRepo: string,
  number: number,
  id: number,
): Promise<AttachmentBytes | null> {
  if (!cardStore()) return null;
  for (const name of repoNames(config(), shortRepo)) {
    const found = await attachmentBytes(name, number, id);
    if (found) return found;
  }
  return null;
}
