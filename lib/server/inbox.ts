import fs from "node:fs";
import path from "node:path";
import { activeLease, CARD_ROW, HANDLED_BY_PAGE, type InboxMessage, inboxRows, keyOf, toOf, unhandled } from "../inbox";
import { cardMessages, literalStart, OWNER } from "../messages";
import { isRead } from "../snapshot";
import { cardStore, cardUrl, readStoreComments } from "./card-store";
import { messagePatterns } from "./comment-kinds";
import { snapshot } from "./machines";
import { INBOX_PATH } from "./paths";
import { writeJson } from "./write-json";

interface Handled {
  by: string;
  note: string;
  at: number | null;
}

interface Lease {
  agent: string;
  until: number;
}

interface State {
  handled: Record<string, Handled>;
  leases: Record<string, Lease>;
}

export class InboxFileError extends Error {}
export class InboxConflict extends Error {}

const EMPTY: State = { handled: {}, leases: {} };

const asHandled = (v: unknown): Handled | null => {
  if (typeof v === "string") return { by: HANDLED_BY_PAGE, note: "", at: null };
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    by: typeof o.by === "string" && o.by ? o.by : HANDLED_BY_PAGE,
    note: typeof o.note === "string" ? o.note : "",
    at: typeof o.at === "number" ? o.at : null,
  };
};

const asLease = (v: unknown): Lease | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return typeof o.agent === "string" && o.agent && typeof o.until === "number"
    ? { agent: o.agent, until: o.until }
    : null;
};

function mapOf<T>(v: unknown, as: (entry: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  const entries: [string, unknown][] = Array.isArray(v)
    ? v.filter((k) => typeof k === "string").map((k) => [k as string, k])
    : v && typeof v === "object"
      ? Object.entries(v)
      : [];
  for (const [key, entry] of entries) {
    const value = as(entry);
    if (value) out[key] = value;
  }
  return out;
}

const clean = (v: unknown): State => {
  const o = (v ?? {}) as Record<string, unknown>;
  return { handled: mapOf(o.handled, asHandled), leases: mapOf(o.leases, asLease) };
};

function load(): State {
  let text: string;
  try {
    text = fs.readFileSync(INBOX_PATH, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return EMPTY;
    throw new InboxFileError(`${INBOX_PATH} could not be read (${(e as Error).message}); nothing was written`);
  }
  try {
    return clean(JSON.parse(text));
  } catch (e) {
    throw new InboxFileError(
      `${INBOX_PATH} is not JSON (${(e as Error).message}); fix it by hand, nothing was written`,
    );
  }
}

function save(state: State): State {
  fs.mkdirSync(path.dirname(INBOX_PATH), { recursive: true });
  writeJson(INBOX_PATH, state);
  return state;
}

type Snapshot = Awaited<ReturnType<typeof snapshot.get>>;

function stillHeld(snap: Snapshot) {
  const read = (snap.machines || []).filter(isRead).filter((m) => !m.error && Array.isArray(m.inbox));
  const held = new Set(
    read.flatMap((m) =>
      (m.inbox || []).map((line: { id?: unknown }) => keyOf({ machine: m.name, id: String(line.id ?? "") })),
    ),
  );
  return (key: string) => held.has(key) || !read.some((m) => key.startsWith(`${m.name}/`));
}

function tidied(state: State, snap: Snapshot, now: number): State {
  const held = stillHeld(snap);
  const handled: Record<string, Handled> = {};
  for (const [key, entry] of Object.entries(state.handled)) if (held(key)) handled[key] = entry;
  const leases: Record<string, Lease> = {};
  for (const [key, lease] of Object.entries(state.leases)) {
    if (held(key) && !handled[key] && lease.until > now) leases[key] = lease;
  }
  return { handled, leases };
}

async function write(change: (state: State, now: number) => void): Promise<State> {
  const snap = await snapshot.get();
  const now = Math.floor(Date.now() / 1000);
  const state = tidied(load(), snap, now);
  change(state, now);
  return save(state);
}

export async function claimInboxRow(key: string, agent: string, minutes: number): Promise<State> {
  return write((state, now) => {
    const handled = state.handled[key];
    if (handled) throw new InboxConflict(`${key} was already handled by ${handled.by}`);
    const lease = activeLease(state.leases[key] ?? null, now);
    if (lease && lease.agent !== agent) throw new InboxConflict(`${key} is being handled by ${lease.agent}`);
    state.leases[key] = { agent, until: now + minutes * 60 };
  });
}

export async function setInboxHandled(
  key: string,
  change: { handled: boolean; by: string; note: string },
): Promise<State> {
  return write((state, now) => {
    if (!change.handled) {
      delete state.handled[key];
      return;
    }
    const lease = activeLease(state.leases[key] ?? null, now);
    if (lease && lease.agent !== change.by) throw new InboxConflict(`${key} is being handled by ${lease.agent}`);
    state.handled[key] = { by: change.by, note: change.note, at: now };
    delete state.leases[key];
  });
}

function stateForPage(): { state: State; why?: string } {
  try {
    return { state: load() };
  } catch (e) {
    return { state: EMPTY, why: (e as Error).message };
  }
}

export interface InboxView {
  at: number;
  owner: string;
  rows: InboxMessage[];
  messages: InboxMessage[];
  unhandled: number;
  why?: string;
}

async function cardMessageRows(): Promise<{ rows: InboxMessage[]; why: string | null }> {
  if (!cardStore()) return { rows: [], why: null };
  let patterns: ReturnType<typeof messagePatterns>;
  try {
    patterns = messagePatterns();
  } catch (e) {
    return { rows: [], why: `the messages on cards could not be read: ${(e as Error).message}` };
  }
  if (!patterns) return { rows: [], why: null };
  try {
    const [said, read] = await Promise.all([
      readStoreComments(literalStart(patterns.message.marker.source)),
      readStoreComments(literalStart(patterns.read.marker.source)),
    ]);
    return {
      rows: cardMessages(said, read, patterns).map((m) => ({
        machine: CARD_ROW,
        id: m.ref,
        source: m.from,
        to: m.to,
        text: m.text,
        href: cardUrl(m.repo, m.number),
        at: m.at,
        handled: m.readBy !== null,
        by: m.readBy,
        note: m.note,
        handledAt: null,
        lease: null,
        replyTo: m.replyTo,
      })),
      why: null,
    };
  } catch (e) {
    return { rows: [], why: `the messages on cards could not be read: ${(e as Error).message}` };
  }
}

export async function inboxView(): Promise<InboxView> {
  const snap = await snapshot.get();
  const now = Math.floor(Date.now() / 1000);
  const { state, why } = stateForPage();
  const rows: InboxMessage[] = [];
  const problems: string[] = why ? [why] : [];
  for (const machine of snap.machines || []) {
    if (machine.error) problems.push(`${machine.name} could not be read: ${machine.error}`);
    for (const line of isRead(machine) ? machine.inbox : []) {
      const id = String(line.id ?? "");
      if (!id) continue;
      const key = keyOf({ machine: machine.name, id });
      const handled: Handled | undefined = state.handled[key];
      const lease = handled ? null : activeLease(state.leases[key] ?? null, now);
      rows.push({
        machine: machine.name,
        id,
        source: String(line.source ?? ""),
        to: toOf(line.to),
        text: String(line.text ?? ""),
        href: line.href ?? null,
        at: line.at ?? null,
        handled: Boolean(handled),
        by: handled?.by ?? null,
        note: handled?.note ? handled.note : null,
        handledAt: handled?.at ?? null,
        lease: lease ? { agent: lease.agent, until: lease.until } : null,
      });
    }
  }
  const cards = await cardMessageRows();
  if (cards.why) problems.push(cards.why);
  return {
    at: snap.at,
    owner: OWNER,
    rows: inboxRows(rows),
    messages: inboxRows(cards.rows),
    unhandled: unhandled([...rows, ...cards.rows]).length,
    ...(problems.length ? { why: problems.join("; ") } : {}),
  };
}
