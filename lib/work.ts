import { clockTimeZone, dateTime } from "./clock";
import { calendarDay, duration, prio, runDoing } from "./format";
import { STALE_SECONDS } from "./intervals";
import type { CardRun } from "./runs";
import { AGENT_STACK_STATUSES } from "./statuses";

export interface WorkRun {
  type: string;
  name?: string | null;
  model?: string;
  provider?: string | null;
  kind: string;
  feature?: string;
  machine: string;
  card?: number | null;
  repo?: string | null;
  seconds: number;
  tmux?: boolean | null;
  port?: number | null;
  wait?: { on: string; why?: string | null; until: number } | null;
}

export const runName = (r: {
  name?: string | null;
  repo?: string | null;
  kind?: string | null;
  port?: number | null;
}) => `${r.name || "unknown"}${r.port ? ` :${r.port}` : ""}`;

export const isSession = (r: { kind?: string | null }) => r.kind === "session";

export const SESSION_MACHINE = "local";

export const SESSION_TIME = "interactive";

export const SESSION_TMUX = "tmux";

export const runMachine = (r: { kind?: string | null; machine?: string | null }) =>
  isSession(r) ? SESSION_MACHINE : r.machine || "";

export function runWait(r: Pick<WorkRun, "wait">, timeZone: string | undefined = clockTimeZone()): string {
  if (!r.wait) return "";
  const at = dateTime(r.wait.until * 1000, { hour: "numeric", minute: "2-digit" }, timeZone);
  return `waiting on ${r.wait.on}${r.wait.why ? ` (${r.wait.why})` : ""}, retry at ${at}`;
}

export const dropPastWaits = <R extends Pick<WorkRun, "wait">>(runs: R[], now: number): R[] =>
  runs.map((r) => (r.wait && r.wait.until <= now ? { ...r, wait: undefined } : r));

export const runningTip = (runs: WorkRun[], timeZone?: string): [string, string][] =>
  runs.map((r) => [
    r.card == null ? (r.repo ?? "no repo") : `${r.repo}#${r.card}`,
    `${runName(r)} on ${runMachine(r)}, ${runTime(r)}, ${runWait(r, timeZone) || runDoing(r)}`,
  ]);

export const runTime = (r: { kind?: string | null; seconds: number; tmux?: boolean | null }) =>
  isSession(r) ? (r.tmux ? SESSION_TMUX : SESSION_TIME) : duration(r.seconds);

export interface WorkCard {
  repo: string;
  number: number;
  title: string;
  url: string;
  lane: string;
  priority: string | null;
  created: string;
  since?: string;
  run?: CardRun | null;
  hold?: {
    after: { ref: string; url: string }[];
    from: string | null;
    why: string | null;
    to?: string | null;
    time?: string | null;
  } | null;
  blockers?: { ref: string; url: string }[];
  closed_at?: number;
  labels?: string[];
}

export const BLOCKED = "blocked";

export const waitsOn = (card: WorkCard | null | undefined): { ref: string; url: string }[] =>
  !card ? [] : card.lane === BLOCKED ? (card.blockers ?? []) : (card.hold?.after ?? []);

export interface WorkRow {
  key: string;
  group: number;
  state: string;
  card: WorkCard | null;
  run: WorkRun | null;
  local?: boolean;
  onDeck?: string[];
}

export { STALE_SECONDS };

export interface Staleness {
  page: number | null;
  machines: Record<string, number | null>;
  names: string[];
}

interface SnapMachine {
  name: string;
  stale?: boolean;
  read_at?: number | null;
}

export function staleness(state: { at?: number; machines?: SnapMachine[] } | null, now = Date.now() / 1000) {
  const age = state?.at ? now - state.at : null;
  const machines: Record<string, number | null> = {};
  for (const m of state?.machines || []) if (m.stale) machines[m.name] = m.read_at ? now - m.read_at : null;
  return {
    page: age !== null && age > STALE_SECONDS ? age : null,
    machines,
    names: (state?.machines || []).map((m) => m.name),
  } satisfies Staleness;
}

const ago = (s: number) => (s < 60 ? `${Math.round(s)} s` : duration(s));

function staleText(card: WorkCard | null, stale?: Staleness): string | null {
  if (!stale) return null;
  if (stale.page !== null) return `stale ${ago(stale.page)}`;
  const host = card?.labels?.find((l) => stale.names.includes(l));
  const name = host ?? Object.keys(stale.machines)[0];
  if (!name || !(name in stale.machines)) return null;
  const age = stale.machines[name];
  return age === null ? `${name} unread` : `${name} stale ${ago(age)}`;
}

export const cardState = (
  row: Pick<WorkRow, "state" | "local" | "run"> & { card?: WorkCard | null },
  stale?: Staleness,
  working: string[] = AGENT_STACK_STATUSES.working,
) =>
  row.run
    ? null
    : row.state === "closed"
      ? "closed in the last hour"
      : row.local
        ? "session"
        : working.includes(row.state)
          ? (staleText(row.card ?? null, stale) ?? row.state)
          : row.state;

const CLOSED_GROUP = 5;
const groupOf = (lane: string) =>
  lane === "ready-for-agent" ? 3 : lane === BLOCKED ? 4 : lane === "scheduled" ? 6 : 1;
const held = (group: number) => group === 4 || group === 6;

const moving = (r: WorkRow) => r.group < 2;

export const LANE_ORDER = [
  "merging",
  "ready-to-merge",
  "code-review",
  "changes-requested",
  "agent-in-progress",
  "verify-in-progress",
];

export const AGENT_LANES = ["ready-for-agent", "code-review", "changes-requested", "verify-in-progress"];
export const WAIT_LONG_S = 3600;
export const WAIT_STUCK_S = 2 * 3600;
export const BLOCKED_LONG_S = 3 * 86_400;
export const BLOCKED_STUCK_S = 7 * 86_400;

export const waitedSeconds = (card: WorkCard | null | undefined, now = Date.now() / 1000) => {
  const at = card?.since ? Date.parse(card.since) / 1000 : Number.NaN;
  return Number.isNaN(at) ? 0 : Math.max(0, now - at);
};

export const waitTone = (card: WorkCard, now = Date.now() / 1000) => {
  const limits =
    card.lane === "blocked"
      ? [BLOCKED_LONG_S, BLOCKED_STUCK_S]
      : AGENT_LANES.includes(card.lane)
        ? [WAIT_LONG_S, WAIT_STUCK_S]
        : null;
  if (!limits) return "";
  const s = waitedSeconds(card, now);
  return s > limits[1] ? "stuck" : s > limits[0] ? "long" : "";
};

const laneRank = (r: WorkRow) => {
  if (r.run || r.group !== 1) return 0;
  const i = LANE_ORDER.indexOf(r.card?.lane ?? "");
  return i < 0 ? LANE_ORDER.length : i;
};

const holdKey = (ref: string, repo: string) => (ref.startsWith("#") ? `${repo}${ref}` : ref);

const deckOf = ({ group, card }: WorkRow, working: Set<string>) =>
  held(group) && card && waitsOn(card).length
    ? waitsOn(card)
        .filter((a) => working.has(holdKey(a.ref, card.repo)))
        .map((a) => a.ref)
    : [];

export function crewCards(
  machines: { crew?: { slots?: { state?: string; repo?: string; card?: number }[] } | null }[],
) {
  return new Set(
    machines.flatMap((m) =>
      (m.crew?.slots ?? [])
        .filter((s) => s.state === "held" && s.repo && s.card != null)
        .map((s) => `${s.repo}#${s.card}`),
    ),
  );
}

export function currentWork(
  cards: WorkCard[],
  closed: WorkCard[],
  allRuns: WorkRun[],
  waiting: string[],
  now = Date.now() / 1000,
  onCrew: Set<string> = new Set(),
): WorkRow[] {
  const rows: WorkRow[] = [];
  const byCard = new Map<string, WorkRow>();
  const runs = allRuns.filter((r) => !(r.repo && r.card != null && onCrew.has(`${r.repo}#${r.card}`)));
  for (const c of cards) {
    if (waiting.includes(c.lane) || onCrew.has(`${c.repo}#${c.number}`) || byCard.has(`${c.repo}#${c.number}`))
      continue;
    const local = Boolean(c.labels?.includes("local"));
    const row: WorkRow = { key: c.url, group: local ? 0 : groupOf(c.lane), state: c.lane, card: c, run: null, local };
    byCard.set(`${c.repo}#${c.number}`, row);
    rows.push(row);
  }
  for (const c of closed) {
    if (c.closed_at == null || now - c.closed_at > 3600 || byCard.has(`${c.repo}#${c.number}`)) continue;
    rows.push({ key: `closed-${c.url}`, group: CLOSED_GROUP, state: "closed", card: c, run: null });
  }
  const run = new Set(runs.filter((r) => r.repo && r.card != null).map((r) => `${r.repo}#${r.card}`));
  const working = new Set([
    ...rows.filter(moving).map((r) => (r.card ? `${r.card.repo}#${r.card.number}` : "")),
    ...run,
  ]);
  const left = rows.filter((row) => !(row.card && run.has(`${row.card.repo}#${row.card.number}`)));
  rows.length = 0;
  rows.push(...left);
  const deck = (r: WorkRow) => (r.onDeck ? 1 : 0);
  const waitKind = (r: WorkRow) =>
    !held(r.group) ? 0 : r.card?.lane === BLOCKED || r.card?.hold?.after.length ? 0 : r.card?.hold?.from ? 1 : 2;
  const fromDay = (r: WorkRow) => (held(r.group) ? (r.card?.hold?.from ?? "") : "");
  for (const row of rows) {
    const after = deckOf(row, working);
    if (after.length) row.onDeck = after;
  }
  const waits = (r: WorkRow) => (r.run?.wait ? 1 : 0);
  return rows.sort(
    (a, b) =>
      a.group - b.group ||
      waits(b) - waits(a) ||
      deck(b) - deck(a) ||
      waitKind(a) - waitKind(b) ||
      fromDay(a).localeCompare(fromDay(b)) ||
      (b.run?.seconds ?? 0) - (a.run?.seconds ?? 0) ||
      (b.run ? 0 : waitedSeconds(b.card, now)) - (a.run ? 0 : waitedSeconds(a.card, now)) ||
      laneRank(a) - laneRank(b) ||
      prio(a.card?.priority) - prio(b.card?.priority) ||
      (a.card?.created ?? "").localeCompare(b.card?.created ?? ""),
  );
}

export const NO_DATE = "no date set";

export const holdText = (h: WorkCard["hold"]) =>
  h?.after.length
    ? `after ${h.after.map((a) => a.ref).join(", ")}`
    : h?.from
      ? `${calendarDay(`${h.from}T12:00`, { month: "short", day: "numeric", year: "numeric" })}${h.time ? ` ${h.time} ET` : ""}`
      : NO_DATE;

type Held = Pick<WorkCard, "url" | "lane" | "hold" | "blockers">;

export function scheduledHold(card: Held, cards: Held[], seen: string[] = []): { hold: WorkCard["hold"] } | null {
  if (card.lane === "scheduled") return card.hold?.after.length ? null : { hold: card.hold };
  if (card.lane !== BLOCKED || !card.blockers?.length || seen.includes(card.url)) return null;
  const holds: WorkCard["hold"][] = [];
  for (const blocker of card.blockers) {
    const on = cards.find((c) => c.url === blocker.url);
    const found = on && scheduledHold(on, cards, [...seen, card.url]);
    if (!found) return null;
    holds.push(found.hold);
  }
  const day = (h: WorkCard["hold"]) => (h?.from ? `${h.from} ${h.time ?? ""}` : "~");
  return { hold: holds.reduce((last, h) => (day(h) > day(last) ? h : last)) };
}

export function holdTip(h: WorkCard["hold"]): { title: string; text: string } | null {
  if (!h) return null;
  const why = h.why?.trim();
  if (why) return { title: h.from ? `Scheduled for ${holdText(h)}` : "Why it waits", text: why };
  if (h.after.length)
    return { title: "Why it waits", text: `It waits until ${h.after.map((a) => a.ref).join(", ")} closes.` };
  if (!h.from) return null;
  return {
    title: "No reason given",
    text: `This card does not say why it waits, so it belongs in needs-info. It waits until ${holdText(h)}${h.to ? `, then moves to ${h.to}` : ""}.`,
  };
}

export const holdLacksReason = (h: WorkCard["hold"]) => !!h && !h.after.length && !h.why?.trim();

export interface ClosedRow {
  repo: string;
  number: number;
  title: string;
  url: string;
  closed_at: string;
}

export function closedRows(items: any[]): ClosedRow[] {
  return (items || [])
    .filter((i) => /\/issues\/\d+$/.test(i?.html_url || ""))
    .map((i) => ({
      repo: (i.html_url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\//) || [])[1] || "",
      number: i.number,
      title: i.title,
      url: i.html_url,
      closed_at: i.closed_at,
    }))
    .sort((a, b) => b.closed_at.localeCompare(a.closed_at));
}
