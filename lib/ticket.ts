import { AREA, PRIORITY, TYPE } from "./card-store";
import { AGENT_STACK_ALL, TRIAGE_FIRST } from "./statuses";

export type TicketTarget = "github" | "store";

export const TICKET_PRIORITIES = ["none", "P0", "P1", "P2"];
export const TITLE_MAX = 256;
export const BODY_MAX = 20_000;

export interface TicketLists {
  types: string[];
  priorities: string[];
  areas: string[];
}

export const TICKET_LISTS: Record<TicketTarget, TicketLists> = {
  github: { types: TYPE, priorities: TICKET_PRIORITIES, areas: [] },
  store: { types: TYPE, priorities: PRIORITY, areas: AREA },
};

export const START_PRIORITY: Record<TicketTarget, string> = { github: "none", store: "P2" };

export interface TicketDraft {
  repo: string;
  title: string;
  body: string;
  type: string;
  priority: string;
  status: string;
  area: string;
}

export const newTicket = (target: TicketTarget = "github", repo = ""): TicketDraft => ({
  repo,
  title: "",
  body: "",
  type: "",
  priority: START_PRIORITY[target],
  status: TRIAGE_FIRST,
  area: "",
});

export const PRIORITY_GATE =
  "A card leaves needs-triage only with a priority: choose P0, P1 or P2, or keep needs-triage.";

const str = (v: unknown) => (typeof v === "string" ? v : "");

export type TicketCheck = { ok: true; ticket: TicketDraft } | { ok: false; why: string };

export function checkTicket(input: unknown, roster: string[], target: TicketTarget): TicketCheck {
  const lists = TICKET_LISTS[target];
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const t: TicketDraft = {
    repo: str(i.repo),
    title: str(i.title).trim(),
    body: str(i.body).trim(),
    type: str(i.type),
    priority: str(i.priority) || START_PRIORITY[target],
    status: str(i.status) || TRIAGE_FIRST,
    area: lists.areas.length ? str(i.area) : "",
  };
  if (!roster.includes(t.repo)) return { ok: false, why: "Choose a repo from the roster." };
  if (!t.title) return { ok: false, why: "A card needs a title." };
  if (t.title.length > TITLE_MAX || /[\r\n]/.test(t.title))
    return { ok: false, why: `The title is one line of ${TITLE_MAX} characters at most.` };
  if (t.body.length > BODY_MAX) return { ok: false, why: `The body is ${BODY_MAX} characters at most.` };
  if (!lists.types.includes(t.type)) return { ok: false, why: `The type is one of ${lists.types.join(", ")}.` };
  if (!lists.priorities.includes(t.priority))
    return { ok: false, why: `The priority is one of ${lists.priorities.join(", ")}.` };
  if (t.area && !lists.areas.includes(t.area))
    return { ok: false, why: `The area is one of ${lists.areas.join(", ")}.` };
  if (!AGENT_STACK_ALL.includes(t.status)) return { ok: false, why: "Choose a status from the list." };
  if (t.status !== TRIAGE_FIRST && t.priority === "none") return { ok: false, why: PRIORITY_GATE };
  return { ok: true, ticket: t };
}

export const ticketRequest = (d: TicketDraft) =>
  JSON.stringify({
    repo: d.repo,
    title: d.title.trim(),
    body: d.body.trim(),
    type: d.type,
    priority: d.priority,
    status: d.status,
    area: d.area,
  });

export const issueNumber = (url: string) => {
  const m = url.match(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/(\d+)$/);
  return m ? Number(m[1]) : null;
};

export const cardFailed = (target: TicketTarget, why: string) =>
  target === "store" ? `The card store did not make the card: ${why}.` : `GitHub did not make the issue: ${why}.`;

export const notMoved = (card: string, why: string) => `GitHub made ${card} but did not move it: ${why}.`;

export const notRanked = (card: string, why: string) => `GitHub made ${card} but gave it no priority: ${why}.`;
