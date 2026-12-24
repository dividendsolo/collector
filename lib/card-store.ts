import { KINDS } from "./kinds";
import { AGENT_STACK_ALL } from "./statuses";

export const STATUS = AGENT_STACK_ALL;

export const WORKING_STATUS = "agent-in-progress";

export const PRIORITY = ["P0", "P1", "P2", "P3"];

export const TYPE = ["bug", "feature", "enhancement", "tech-debt", "chore"];

export const AREA = KINDS.map((kind) => kind.key);

const TYPE_PREFIX = "type:";

export const typeLabel = (type: string) => `${TYPE_PREFIX}${type}`;

export const typeOf = (labels: string[]): string | null => {
  const label = labels.find((l) => l.startsWith(TYPE_PREFIX) && TYPE.includes(l.slice(TYPE_PREFIX.length)));
  return label ? label.slice(TYPE_PREFIX.length) : null;
};

export const CARD_FIELDS = ["status", "priority", "type", "area"] as const;

export type CardField = (typeof CARD_FIELDS)[number];

export interface CardValues {
  status?: string;
  priority?: string;
  type?: string;
  area?: string;
}

export interface StoreCard {
  repo: string;
  number: number;
  title: string;
  body: string;
  status: string;
  priority: string;
  type: string;
  area: string;
  labels: string[];
  attachments: StoreAttachment[];
  parent?: CardLink | null;
  subIssuesSummary?: SubIssuesSummary;
  subIssues?: CardLink[];
  blockedBy: CardLink[];
  proposalBlockers?: ProposalBlocker[];
  notBefore: NotBefore | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProposalBlocker {
  id: string;
  client: string;
  title: string;
  status: string;
}

export interface CardLink {
  repo: string;
  number: number;
  title: string;
  status: string;
}

export interface SubIssuesSummary {
  total: number;
  completed: number;
}

export interface NotBefore {
  at: string;
  status: string;
  reason: string;
}

export interface CardEvent {
  at: string;
  who: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface StoreAttachment {
  id: number;
  name: string;
  type: string;
  size: number;
}

export interface StoreComment {
  id: number;
  at: string;
  who: string;
  body: string;
  attachments: StoreAttachment[];
}

export interface CardHistory {
  card: StoreCard;
  events: CardEvent[];
  comments: StoreComment[];
}

export const SHORT_REPO = /^[a-z0-9][a-z0-9._-]*$/i;

export const attachmentUrl = (repo: string, number: number, id: number) =>
  `/api/card-store/attachment?repo=${encodeURIComponent(repo)}&n=${number}&id=${id}`;

export interface CardWrite extends CardValues {
  repo: string;
  number: number;
}

export interface CardNew {
  repo: string;
  title: string;
  body: string;
  status: string;
  priority: string;
  type: string;
  area: string;
}

export type WriteCheck = { ok: true; write: CardWrite } | { ok: false; why: string };

const FULL_REPO = /^[\w.-]+\/[\w.-]+$/;

const NO_CARD = "Name the card as owner/repo and its number.";

const NO_FIELD = "A change sets a status, a priority, a type or an area.";

const THE_AREA_IS_A_NAME = "The area is a name.";

export function checkCardWrite(input: unknown): WriteCheck {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const repo = typeof i.repo === "string" ? i.repo : "";
  const number = typeof i.number === "number" ? i.number : Number.NaN;
  if (!FULL_REPO.test(repo) || repo.includes("..") || !Number.isInteger(number) || number < 1)
    return { ok: false, why: NO_CARD };
  const write: CardWrite = { repo, number };
  let named = false;
  if (i.status !== undefined) {
    if (typeof i.status !== "string") return { ok: false, why: "The status is a name." };
    write.status = i.status;
    named = true;
  }
  if (i.priority !== undefined) {
    if (typeof i.priority !== "string") return { ok: false, why: "The priority is a name." };
    write.priority = i.priority;
    named = true;
  }
  if (i.type !== undefined) {
    if (typeof i.type !== "string") return { ok: false, why: "The type is a name." };
    write.type = i.type;
    named = true;
  }
  if (i.area !== undefined) {
    if (typeof i.area !== "string") return { ok: false, why: THE_AREA_IS_A_NAME };
    write.area = i.area;
    named = true;
  }
  return named ? { ok: true, write } : { ok: false, why: NO_FIELD };
}

export function notBeforeOfValue(value: string): NotBefore | null {
  try {
    const when = JSON.parse(value) as Partial<NotBefore>;
    if (typeof when.at !== "string" || typeof when.status !== "string" || typeof when.reason !== "string") return null;
    return { at: when.at, status: when.status, reason: when.reason };
  } catch {
    return null;
  }
}

export function eventText(event: CardEvent): string {
  if (event.field === "card") return `${event.who} created this card`;
  if (event.field === "import") return `${event.who} imported this card`;
  if (event.field === "comment") return `${event.who} commented`;
  if (event.field === "title") return `${event.who} changed the title to ${event.newValue ?? "nothing"}`;
  if (event.field === "body") return `${event.who} changed the description`;
  if (event.field === "updated-at") return `${event.who} refreshed this card from GitHub`;
  if (event.field === "status") return `${event.who} moved this to ${event.newValue ?? "no status"}`;
  if (event.field === "claim") return `${event.who} claimed this card, held in ${event.newValue ?? "no status"}`;
  if (event.field === "priority") return `${event.who} set the priority to ${event.newValue ?? "none"}`;
  if (event.field === "type") return `${event.who} set the type to ${event.newValue ?? "none"}`;
  if (event.field === "area")
    return event.newValue ? `${event.who} set the area to ${event.newValue}` : `${event.who} cleared the area`;
  if (event.field === "label")
    return event.newValue
      ? `${event.who} added the label ${event.newValue}`
      : `${event.who} removed the label ${event.oldValue ?? "nothing"}`;
  if (event.field === "blocked-by")
    return event.newValue
      ? `${event.who} blocked this by ${event.newValue}`
      : `${event.who} removed the blocker ${event.oldValue ?? "nothing"}`;
  if (event.field === "parent")
    return event.newValue
      ? `${event.who} made ${event.newValue} its parent`
      : `${event.who} removed the parent ${event.oldValue ?? "nothing"}`;
  if (event.field === "not-before") {
    if (!event.newValue) return `${event.who} cleared the schedule`;
    const when = notBeforeOfValue(event.newValue);
    if (!when) return `${event.who} set the schedule`;
    return `${event.who} set this to not start before ${when.at}, to move to ${when.status}: ${when.reason}`;
  }
  return `${event.who} set ${event.field} to ${event.newValue ?? "nothing"}`;
}

export const cardValues = (card: StoreCard): Required<CardValues> => ({
  status: card.status,
  priority: card.priority,
  type: card.type,
  area: card.area,
});

export interface SearchRow {
  repo: string;
  full: string;
  number: number;
  title: string;
  status: string;
  priority: string;
  area: string;
}

export const searchRows = (cards: StoreCard[]): SearchRow[] =>
  cards.map((card) => ({
    repo: card.repo.split("/")[1] || card.repo,
    full: card.repo,
    number: card.number,
    title: card.title,
    status: card.status,
    priority: card.priority,
    area: card.area,
  }));
