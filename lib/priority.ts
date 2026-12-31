import { dayText } from "./format";
import { jumpHref } from "./jump";
import { localDay } from "./proposal-checks";
import { type WorkByProposal, workDone } from "./proposal-work";
import { type Proposal, proposalRowId } from "./proposals";
import { queueKey, queuePositions } from "./queue";
import { plainTitle } from "./reasons";
import type { CardRun } from "./runs";
import { CREW_CHECKED_LABEL } from "./statuses";

export const PRIORITY_GROUPS = [
  "limits",
  "cant-work",
  "security",
  "p0",
  "triage",
  "jobs",
  "money",
  "stale",
  "briefs",
  "good-news",
] as const;
export type PriorityGroup = (typeof PRIORITY_GROUPS)[number];

export const TRIAGE_LANE = "needs-triage";

export const HELD_LANES = new Set([
  "agent-in-progress",
  "verify-in-progress",
  "code-review",
  "changes-requested",
  "ready-to-merge",
  "merging",
]);

const held = (t: { lane?: string | null }) => HELD_LANES.has(t.lane ?? "");

export type Ref = { repo: string; number: number; pr?: boolean; url?: string };

export type DebugTarget =
  | { machine: string; id: string }
  | { triage: Ref }
  | { unblock: Ref }
  | { fixMain: { machine: string; repo: string } }
  | { leftover: { machine: string; repo: string; card: number } }
  | { labels: { machine: string } };

export type PriorityAction =
  | { kind: "login"; login: { machine: string; provider: string; label: string } }
  | { kind: "post"; label: string; post: string; busy?: string; icon?: "retry"; tip?: string }
  | { kind: "debug"; debug: DebugTarget; label?: string }
  | { kind: "ack"; key: string }
  | { kind: "go"; href: string; label?: string };

export interface RowTip {
  title: string;
  text: string;
  facts: [string, string][];
}

export type Link = Ref & { lane: string };

export interface BlockersView {
  grouped: boolean;
  shown: Link[];
  earlier: Link | null;
  more: number;
  singleChain: boolean;
}

export interface RowParts {
  subject?: Ref;
  fact: string;
  factAfter?: boolean;
  cardRef?: { repo: string; number: number; lane?: string | null };
  blockers?: Link[];
  blockersView?: BlockersView;
  kind?: string;
  machine?: string;
}

export function composeRowText(parts: RowParts): string {
  const ref = parts.subject ?? parts.cardRef;
  if (parts.factAfter && ref) return `${ref.repo}#${ref.number} ${parts.fact}`;
  return parts.fact;
}

export function seenKeyOf(row: { parts?: RowParts; text?: string }): string {
  const p = row.parts;
  const ref = p?.subject ?? p?.cardRef;
  if (p?.kind && p.machine && ref) return `${p.kind}|${p.machine}|${ref.repo}#${ref.number}`;
  return row.text ?? "";
}

export function blockerView(blockers: Link[], chained?: boolean): BlockersView {
  const grouped = blockers.length > 1 && !chained;
  const shown = grouped
    ? blockers.slice(0, BLOCKERS_SHOWN)
    : blockers.length > BLOCKERS_SHOWN
      ? blockers.slice(-BLOCKERS_SHOWN)
      : blockers;
  const earlier = !grouped && blockers.length > BLOCKERS_SHOWN ? blockers[blockers.length - BLOCKERS_SHOWN - 1] : null;
  const more = grouped && blockers.length > BLOCKERS_SHOWN ? blockers.length - BLOCKERS_SHOWN : 0;
  const singleChain = blockers.length > 0 && !grouped;
  return { grouped, shown, earlier, more, singleChain };
}

export interface PriorityRowBase {
  level: "error" | "warn";
  text: string;
  parts?: RowParts;
  tip?: RowTip;
  group?: PriorityGroup;
  url?: string;
  aside?: string;
  href?: string;
  jump?: string;
  filter?: string;
  since?: number;
  tone?: "" | "long" | "stuck";
  ack?: { key: string; next: string | null; again?: number };
  act?: PriorityAction;
}

export const BLOCKERS_SHOWN = 2;

export interface CardFields {
  card?: Ref;
  blockers?: (Ref & { lane: string })[];
  chained?: boolean;
  lane?: string;
  queue?: number;
  days?: number;
  title?: string;
  kind?: string;
  cardRef?: { repo: string; number: number; lane?: string | null };
}

export type PrioritySourceRow = PriorityRowBase & CardFields;

export type PriorityRow = Omit<PrioritySourceRow, "act"> & {
  action?: PriorityAction;
  view: string;
};

export interface RowIdentity {
  key: string;
  view: string;
}

const rowView = (identity: string) => `alert-${identity.replace(/[^A-Za-z0-9_-]/g, "_")}`;

export function rowIdentity(source: string, ...parts: (string | number)[]): RowIdentity {
  const key = [source, ...parts].join("|");
  return { key, view: rowView(key) };
}

export function priorityRow<T extends PrioritySourceRow>(fields: T): T;
export function priorityRow(
  fields: PrioritySourceRow,
  identity?: RowIdentity & { next?: string | null; again?: number },
): PrioritySourceRow;
export function priorityRow(
  fields: PrioritySourceRow,
  identity?: RowIdentity & { next?: string | null; again?: number },
): PrioritySourceRow {
  if (!identity) return fields;
  const { key, again } = identity;
  return { ...fields, ack: { key, next: identity.next ?? null, ...(again === undefined ? {} : { again }) } };
}

export function priorityOrder<T extends { group?: PriorityGroup; level?: "error" | "warn" }>(rows: T[]): T[] {
  const rank = (r: T) => {
    const i = r.group ? PRIORITY_GROUPS.indexOf(r.group) : -1;
    return (i < 0 ? PRIORITY_GROUPS.length : i) * 2 + (r.level === "error" ? 0 : 1);
  };
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r);
}

export function transitionNames(rows: { ack?: { key: string }; text?: string }[]): string[] {
  const used = new Set<string>();
  return rows.map((r) => {
    const base = rowView(String(r.ack?.key ?? r.text ?? ""));
    let name = base;
    for (let n = 1; used.has(name); n++) name = `${base}-${n}`;
    used.add(name);
    return name;
  });
}

export function fullRepo(t: { repo?: string | null; url?: string | null }): string {
  const m = String(t.url ?? "").match(/(?:github\.com\/([^/]+\/[^/]+)\/issues|^#\/card\/([^/]+\/[^/]+))\//);
  return m ? (m[1] ?? m[2]) : String(t.repo ?? "");
}

const refOf = (ref: string): Ref | null => {
  const m = ref.match(/^([\w.-]+)#(\d+)$/);
  return m ? { repo: m[1], number: Number(m[2]) } : null;
};

export function triageRow(
  tickets: {
    lane?: string | null;
    priority?: string | null;
    checking?: boolean;
    repo?: string | null;
    number?: number | null;
    created?: string | null;
    labels?: string[] | null;
    url?: string | null;
  }[],
): PrioritySourceRow | null {
  const cards = tickets.filter(
    (t) =>
      t.lane === TRIAGE_LANE && !t.checking && t.priority !== "P0" && (t.labels ?? []).includes(CREW_CHECKED_LABEL),
  );
  const n = cards.length;
  if (!n) return null;
  const only = n === 1 && cards[0].repo && cards[0].number ? cards[0] : null;
  const text = `${n} ${n === 1 ? "card needs" : "cards need"} triage`;
  const cardRef = only ? { repo: String(only.repo).split("/").pop() ?? "", number: Number(only.number) } : null;
  const parts: RowParts | undefined = cardRef ? { subject: cardRef, fact: text, factAfter: false, cardRef } : undefined;
  return priorityRow({
    level: "warn" as const,
    group: "triage" as const,
    text,
    ...(cardRef && parts ? { cardRef, parts } : {}),
    jump: "waiting-panel",
    filter: TRIAGE_LANE,
    since: openedAt(cards),
    ...(n === 1 && cards[0].repo && cards[0].number
      ? {
          act: {
            kind: "debug" as const,
            debug: { triage: { repo: fullRepo(cards[0]), number: Number(cards[0].number) } },
            label: "Triage",
          },
        }
      : {}),
  });
}

export function briefsRow(inbox: { read?: boolean }[]): PrioritySourceRow | null {
  const n = inbox.filter((b) => !b.read).length;
  if (!n) return null;
  return priorityRow({
    level: "warn" as const,
    group: "briefs" as const,
    text: `${n} unread ${n === 1 ? "brief" : "briefs"}`,
    href: "#/briefs",
  });
}

export function p0Rows(
  tickets: {
    lane?: string | null;
    priority?: string | null;
    repo?: string;
    number?: number;
    title?: string;
    url?: string;
    created?: string | null;
    kind?: string | null;
  }[],
): PrioritySourceRow[] {
  return tickets
    .filter((t) => t.priority === "P0" && !held(t))
    .map((t) => {
      const text = `P0: ${plainTitle(t.title)}`;
      const cardRef =
        t.repo && t.number
          ? { repo: String(t.repo).split("/").pop() ?? "", number: Number(t.number), lane: t.lane }
          : null;
      const subject = cardRef ? { repo: cardRef.repo, number: cardRef.number } : null;
      const parts: RowParts | undefined =
        cardRef && subject ? { subject, fact: text, factAfter: false, cardRef } : undefined;
      return priorityRow({
        level: "error" as const,
        group: "p0" as const,
        text,
        url: t.url,
        ...(cardRef && parts ? { cardRef, parts } : {}),
        ...(t.kind ? { kind: t.kind } : {}),
        since: openedAt([t]),
        ...(t.repo && t.number
          ? {
              act: {
                kind: "debug" as const,
                debug: { unblock: { repo: fullRepo(t), number: Number(t.number) } },
                label: "Unblock",
              },
            }
          : {}),
      });
    });
}

export const FOLLOW_UP_DAYS = 4;

export type FollowUpProposal = Pick<Proposal, "id" | "client" | "status" | "sent_at">;

const dayGap = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function followUpRows(proposals: FollowUpProposal[], today: string): PrioritySourceRow[] {
  return proposals
    .filter((p) => p.status === "pending" && !!p.sent_at && dayGap(String(p.sent_at), today) >= FOLLOW_UP_DAYS)
    .sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at)) || a.client.localeCompare(b.client))
    .map((p) =>
      priorityRow(
        {
          level: "warn" as const,
          group: "money" as const,
          text: `Follow up with ${p.client}: sent ${dayText(String(p.sent_at))}`,
          href: jumpHref("proposals", proposalRowId(p.id)),
        },
        { ...rowIdentity("proposal", p.id, "follow-up"), again: FOLLOW_UP_DAYS * 86_400 },
      ),
    );
}

export const workDoneRows = (proposals: FollowUpProposal[], work: WorkByProposal): PrioritySourceRow[] =>
  workDone(proposals, work).map(({ proposal: p, count }) =>
    priorityRow(
      {
        level: "warn" as const,
        group: "money" as const,
        text: `Tell ${p.client} the work is done`,
        href: jumpHref("proposals", proposalRowId(p.id)),
      },
      rowIdentity("proposal", p.id, "work-done", count.last),
    ),
  );

export const proposalsForYou = (
  proposals: FollowUpProposal[],
  acks: string[],
  today: string,
  work: WorkByProposal = {},
): number =>
  proposals.filter((p) => p.status === "draft").length +
  [...followUpRows(proposals, today), ...workDoneRows(proposals, work)].filter((row) => !acked(row, acks)).length;

export const WEEK_WAIT_S = 3 * 86_400;
export const RUN_FRESH_S = 86_400;
export const AGE_LONG_S = 2 * 86_400;
export const AGE_STUCK_S = 7 * 86_400;

export const AGENT_LANES = new Set(["ready-for-agent", "agent-in-progress", "code-review", "changes-requested"]);

export function ageTone(at: string | number | null | undefined, now = Date.now() / 1000): "" | "long" | "stuck" {
  const t = typeof at === "number" ? at : at ? Date.parse(at) / 1000 : Number.NaN;
  if (Number.isNaN(t)) return "";
  const s = now - t;
  return s > AGE_STUCK_S ? "stuck" : s > AGE_LONG_S ? "long" : "";
}

const dayCount = (s: number) => {
  const n = Math.floor(s / 86_400);
  return `${n} ${n === 1 ? "day" : "days"}`;
};

export function stuckBecause(
  card: { lane: string; run?: CardRun | null },
  now = Date.now() / 1000,
): string | null | undefined {
  if (!AGENT_LANES.has(card.lane)) return undefined;
  if (card.run === undefined) return undefined;
  if (card.run === null) return "no run on record";
  if (card.run.failed) return card.run.role ? `last ${card.run.role} failed` : "last run failed";
  const s = now - card.run.at;
  return s > RUN_FRESH_S ? `no run in ${dayCount(s)}` : null;
}

export const PROPOSALS_URL = "#/proposals";

const waitsOnClient = (card: { lane: string; blockers?: { url: string; open: boolean }[] }) =>
  card.lane === "blocked" && (card.blockers ?? []).some((b) => b.open && b.url === PROPOSALS_URL);

export function weekWaitRows(
  cards: {
    lane: string;
    created?: string;
    since?: string;
    waitingSince?: string;
    repo: string;
    number: number;
    title: string;
    url: string;
    kind?: string | null;
    run?: CardRun | null;
    reason?: { text?: string } | null;
    blockers?: { ref: string; url: string; open: boolean }[];
  }[],
  now = Date.now() / 1000,
  products: string[] = [],
): WeekWaitRow[] {
  const queueOf = queuePositions(cards, products);
  const ageOf = (iso?: string) => now - (iso ? Date.parse(iso) / 1000 : Number.NaN);
  const days = (s: number) => Math.floor(s / 86_400);
  const keyOf = (r: Ref) => `${r.pr ? "PR " : ""}${r.repo}#${r.number}`;
  const byRef = new Map(cards.map((c) => [keyOf(c), c]));
  const blocks = (c: (typeof cards)[number]): Ref[] =>
    c.lane === "blocked"
      ? [
          ...new Map(
            (c.blockers ?? [])
              .filter((b) => b.open)
              .map((b) => {
                const ref = refOf(b.ref);
                return ref && /\/pull\/\d+/.test(b.url) ? { ...ref, pr: true, url: b.url } : ref;
              })
              .filter((r): r is Ref => !!r)
              .map((r) => [keyOf(r), r]),
          ).values(),
        ]
      : [];
  const laneOf = (r: Ref) => byRef.get(keyOf(r))?.lane ?? "";
  const chainOf = (c: (typeof cards)[number]): (Ref & { lane: string })[] => {
    const direct = blocks(c);
    if (direct.length !== 1) return direct.map((r) => ({ ...r, lane: laneOf(r) }));
    const seen = new Set([keyOf(c)]);
    const chain: (Ref & { lane: string })[] = [];
    let next: Ref | undefined = direct[0];
    while (next && !seen.has(keyOf(next))) {
      seen.add(keyOf(next));
      chain.push({ ...next, lane: laneOf(next) });
      const found = byRef.get(keyOf(next));
      const on: Ref[] = found ? blocks(found) : [];
      next = on.length === 1 && !seen.has(keyOf(on[0])) ? on[0] : undefined;
    }
    return chain;
  };
  const movedByAnAgent = (lane: string) => lane === "scheduled" || AGENT_LANES.has(lane) || held({ lane });
  return cards
    .filter(
      (c) =>
        c.lane !== "scheduled" &&
        c.lane !== "ready-for-agent" &&
        c.lane !== "agent-in-progress" &&
        c.lane !== "verify-in-progress" &&
        !waitsOnClient(c) &&
        (!held(c) || AGENT_LANES.has(c.lane)),
    )
    .map((c) => ({ c, open: ageOf(c.created), why: stuckBecause(c, now) }))
    .filter(({ c, open, why }) => open > WEEK_WAIT_S && (held(c) ? typeof why === "string" : why !== null))
    .sort((a, b) => b.open - a.open)
    .map(({ c, open, why }) => ({
      c,
      open,
      why,
      blockers: chainOf(c),
    }))
    .filter(({ blockers }) => !blockers.length || !movedByAnAgent(blockers[blockers.length - 1].lane))
    .map(({ c, open, why, blockers }) => {
      const end = blockers[blockers.length - 1];
      const chained = blockers.length > 1 && blocks(c).length === 1;
      const named = blockers.length === 1 || chained;
      const tail = !named || !end.lane || end.lane === "blocked" ? "" : ` (${end.lane})`;
      const listed = chained
        ? blockers.map(keyOf).join(" → ")
        : blockers.length > 1
          ? `(${[
              ...blockers.slice(0, BLOCKERS_SHOWN).map(keyOf),
              ...(blockers.length > BLOCKERS_SHOWN ? [`+${blockers.length - BLOCKERS_SHOWN}`] : []),
            ].join(", ")})`
          : blockers.length
            ? keyOf(blockers[0])
            : "";
      const fact = why
        ? `${c.lane}, ${why}`
        : blockers.length
          ? `blocked by ${listed}${tail}, ${days(open)} days on the board`
          : `${c.lane}, ${days(open)} days on the board`;
      const subject = { repo: c.repo, number: c.number };
      const parts: RowParts = {
        subject,
        fact,
        factAfter: true,
        blockers,
        blockersView: blockerView(blockers, chained),
      };
      const tone = ageTone(now - open, now);
      const queue = queueOf.get(queueKey(c.repo, c.number));
      return priorityRow({
        level: tone === "stuck" ? ("error" as const) : ("warn" as const),
        group: "stale" as const,
        text: composeRowText(parts),
        parts,
        card: subject,
        ...(c.reason ? { reason: c.reason } : {}),
        lane: c.lane,
        blockers,
        chained,
        ...(queue ? { queue } : {}),
        days: days(open),
        title: c.title,
        ...(c.kind ? { kind: c.kind } : {}),
        since: now - open,
        tone,
      });
    });
}

export const ACKED_SHOWN_MS = 24 * 3600_000;

export function acked(row: { ack?: { key: string } }, acks: string[]): boolean {
  return Boolean(row.ack && acks.includes(row.ack.key));
}

export function stillAcknowledged(
  row: { ack?: { key: string; again?: number } },
  acks: string[],
  ackTimes: Record<string, number> = {},
  nowMs = Date.now(),
): boolean {
  if (!acked(row, acks)) return false;
  const again = row.ack?.again;
  if (!again) return true;
  const at = ackTimes[row.ack?.key ?? ""];
  return typeof at !== "number" || nowMs - at < again * 1000;
}

export function recentlyAcked<T extends { ack?: { key: string } }>(
  rows: T[],
  at: Record<string, number>,
  now = Date.now(),
): T[] {
  return rows.filter((r) => {
    const when = r.ack ? at[r.ack.key] : undefined;
    return typeof when === "number" && now - when < ACKED_SHOWN_MS;
  });
}

export type WaitingCard = Parameters<typeof triageRow>[0][number] & Parameters<typeof p0Rows>[0][number];
export const INTERACTIVE_SESSION_LABEL = "interactive-session";

export function sessionCardRows(
  cards: { lane: string; repo: string; number: number; title: string; labels?: string[]; kind?: string | null }[],
): PrioritySourceRow[] {
  return cards
    .filter((c) => c.lane === "ready-for-agent" && c.labels?.includes(INTERACTIVE_SESSION_LABEL))
    .map((c) => {
      const subject = { repo: c.repo, number: c.number };
      const parts: RowParts = { subject, fact: `waits for you in a session: ${c.title}`, factAfter: true };
      return priorityRow({
        level: "warn" as const,
        group: "stale" as const,
        text: composeRowText(parts),
        parts,
        card: subject,
        lane: c.lane,
        ...(c.kind ? { kind: c.kind } : {}),
        tip: {
          title: "Interactive session",
          text: "An interactive session: no builder or reviewer takes this card. Work it with an agent in a session.",
          facts: [["Label", INTERACTIVE_SESSION_LABEL]],
        },
      });
    });
}

export type WeekCard = Parameters<typeof weekWaitRows>[0][number] & { labels?: string[] };
export type WeekWaitRow = PrioritySourceRow & {
  card: Ref;
  lane: string;
  blockers: Link[];
  days: number;
  title: string;
  tone: "" | "long" | "stuck";
};

export interface PriorityInputs {
  warnings?: PrioritySourceRow[];
  waiting?: WaitingCard[] | null;
  proposals?: FollowUpProposal[] | null;
  proposalWork?: WorkByProposal;
  weekCards?: WeekCard[] | null;
  products?: string[];
  inbox?: { read?: boolean }[];
  acks?: string[];
  ackTimes?: Record<string, number>;
  dismissed?: { post: string } | null;
  mac?: boolean;
  now?: number;
}

export interface Priorities {
  live: PriorityRow[];
  acknowledged: AcknowledgedRow[];
}

export type AcknowledgedRow = PriorityRow & { ack: { key: string; next: string | null; again?: number } };

export function priorityRows(input: PriorityInputs = {}): Priorities {
  const {
    warnings = [],
    waiting = null,
    proposals = null,
    proposalWork = {},
    weekCards = null,
    products = [],
    inbox = [],
    acks = [],
    ackTimes = {},
    dismissed = null,
    mac = false,
    now,
  } = input;
  const nowMs = now === undefined ? Date.now() : now * 1000;
  const triage = waiting ? triageRow(waiting) : null;
  const briefs = briefsRow(inbox);
  const sources: PrioritySourceRow[] = [
    ...(proposals ? followUpRows(proposals, localDay(new Date(nowMs))) : []),
    ...(proposals ? workDoneRows(proposals, proposalWork) : []),
    ...warnings.filter((x) => !(dismissed && x.act?.kind === "post" && x.act.post === dismissed.post)),
    ...(triage ? [triage] : []),
    ...(waiting ? p0Rows(waiting) : []),
    ...(weekCards ? sessionCardRows(weekCards) : []),
    ...(weekCards ? weekWaitRows(weekCards, now, products) : []),
    ...(briefs ? [briefs] : []),
  ];
  const ordered = priorityOrder(sources);
  const names = transitionNames(ordered);
  const rows = ordered.map((row, i) => toRow(row, names[i], mac));
  const gone = new Set(rows.filter((row) => stillAcknowledged(row, acks, ackTimes, nowMs)).map((row) => row.view));
  return {
    live: rows.filter((row) => !gone.has(row.view)),
    acknowledged: recentlyAcked(
      rows.filter((row) => gone.has(row.view)),
      ackTimes,
      nowMs,
    ).filter((row): row is AcknowledgedRow => Boolean(row.ack)),
  };
}

function toRow(r: PrioritySourceRow, view: string, mac: boolean): PriorityRow {
  const { act, ...row } = r;
  const ack: PriorityAction | undefined = r.ack ? { kind: "ack", key: r.ack.key } : undefined;
  return { ...row, action: mac ? (act ?? ack) : ack, view };
}

function openedAt(cards: { created?: string | null }[]): number | undefined {
  const times = cards.map((c) => (c.created ? Date.parse(c.created) : Number.NaN)).filter((n) => !Number.isNaN(n));
  return times.length ? Math.min(...times) / 1000 : undefined;
}
