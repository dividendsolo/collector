import { moveTime } from "./journey";
import { OWNER } from "./messages";
import { ownerName, ownerSetting } from "./owner";

export interface InboxLease {
  agent: string;
  until: number;
}

export interface InboxMessage {
  machine: string;
  id: string;
  source: string;
  to: string;
  text: string;
  href: string | null;
  at: number | null;
  handled: boolean;
  by: string | null;
  note: string | null;
  handledAt: number | null;
  lease: InboxLease | null;
  replyTo?: string | null;
}

export const HANDLED_BY_PAGE = ownerName(ownerSetting());
export const CARD_ROW = "card";
export const AGENT_MAX = 64;
export const NOTE_MAX = 500;
export const LEASE_MINUTES = 30;
export const LEASE_MAX_MINUTES = 120;

export const isCardRow = (m: Pick<InboxMessage, "machine">) => m.machine === CARD_ROW;

export const keyOf = (m: Pick<InboxMessage, "machine" | "id">) => `${m.machine}/${m.id}`;

const CONTROL = /[\p{Cc}]/u;
const ID_MAX = 200;

export const isInboxId = (id: unknown): id is string =>
  typeof id === "string" && id.length > 0 && id.length <= ID_MAX && !CONTROL.test(id);

export const isAgent = (agent: unknown): agent is string =>
  typeof agent === "string" && agent.trim().length > 0 && agent.length <= AGENT_MAX && !CONTROL.test(agent);

export const isNote = (note: unknown): note is string =>
  typeof note === "string" && note.length <= NOTE_MAX && !CONTROL.test(note);

export const leaseMinutes = (v: unknown): number | null => {
  if (v === undefined) return LEASE_MINUTES;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 1) return null;
  return Math.min(Math.floor(v), LEASE_MAX_MINUTES);
};

export const activeLease = (lease: InboxLease | null, now: number): InboxLease | null =>
  lease && lease.until > now ? lease : null;

export const toOf = (to: unknown): string => (typeof to === "string" && to.trim() ? to.trim() : OWNER);

export const forOwner = (m: Pick<InboxMessage, "to">, owner = OWNER) => m.to === owner;

export const unhandled = (rows: InboxMessage[]) => rows.filter((r) => !r.handled && forOwner(r));

export const agentRows = (rows: InboxMessage[]) =>
  rows.filter((r) => !forOwner(r)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

export const inboxRows = (rows: InboxMessage[]) =>
  [...rows].sort((a, b) => Number(a.handled) - Number(b.handled) || (b.at ?? 0) - (a.at ?? 0));

export const inboxTime = (at: number | null) => (at === null ? "—" : moveTime(new Date(at * 1000).toISOString()));
