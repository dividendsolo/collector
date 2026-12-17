import { EventEmitter } from "node:events";
import { typeOf } from "@/lib/card-store";
import { kindOfCard, kindsByCard } from "@/lib/kinds";
import { repoName } from "@/lib/queue";
import { statusSets, WAITING_CHECK_LABEL } from "../statuses";
import { cardRuns, refreshCardRuns } from "./card-runs";
import { BLOCKED, type CardSource, STORE_OK, type StoreHealth } from "./card-source";
import { type Board, type Config, config, productOrder } from "./config";
import { onHost } from "./host";
import { expandHome } from "./paths";
import { run } from "./run";
import { cardSources } from "./sources";
import { once } from "./store";
import type { Reason } from "./text";

export interface Row {
  repo: string;
  number: number;
  title: string;
  url: string;
  lane: string;
  priority: string | null;
  created: string;
  since?: string;
  waitingSince?: string;
  labels: string[];
  area?: string | null;
  type?: string | null;
  hold?: Hold | null;
  blockers?: Blocker[];
}

export interface Blocker {
  ref: string;
  url: string;
  open: boolean;
}

export interface Hold {
  after: { ref: string; url: string }[];
  from: string | null;
  why: string | null;
  to?: string | null;
  time: string | null;
}

export interface Diff {
  added: Row[];
  removed: Row[];
  moved: { row: Row; from: string }[];
  changed: Row[];
}

export function diffBoard(prev: Row[], next: Row[]): Diff {
  const before = new Map(prev.map((r) => [r.url, r]));
  const after = new Set(next.map((r) => r.url));
  const d: Diff = { added: [], removed: prev.filter((r) => !after.has(r.url)), moved: [], changed: [] };
  for (const r of next) {
    const o = before.get(r.url);
    if (!o) d.added.push(r);
    else if (o.lane !== r.lane) d.moved.push({ row: r, from: o.lane });
    else if (
      o.title !== r.title ||
      o.priority !== r.priority ||
      o.labels.join() !== r.labels.join() ||
      JSON.stringify(o.hold) !== JSON.stringify(r.hold)
    )
      d.changed.push(r);
  }
  return d;
}

export const isEmpty = (d: Diff) => !d.added.length && !d.removed.length && !d.moved.length && !d.changed.length;

export function describe(d: Diff): string {
  const ref = (r: Row) => `${r.repo}#${r.number}`;
  return [
    ...d.moved.map((m) => `${ref(m.row)} ${m.from} -> ${m.row.lane}`),
    ...d.added.map((r) => `+${ref(r)} (${r.lane})`),
    ...d.removed.map((r) => `-${ref(r)}`),
    ...d.changed.map((r) => `~${ref(r)}`),
  ].join(", ");
}

interface Stats {
  polls: number;
  cost: number;
  since: number;
  last_ms: number;
  last_at: number;
  remaining: number | null;
  costs: [number, number][];
}

export interface BoardState {
  rows: Row[] | null;
  at: number;
  error: string | null;
  reasons: Map<string, { at: number; reason: Reason | null }>;
  events: EventEmitter;
  timer: NodeJS.Timeout | null;
  busy: boolean;
  clients: number;
  lastClientAt: number;
  stats: Stats;
  closed: Map<string, { row: Row; at: number }>;
  storeLast: Row[];
  storeRepos: Set<string> | null;
  store: StoreHealth;
  repos: { at: number; list: string[] | null };
  filling: boolean;
  fillingBlockers: boolean;
}

export const laneSet = (board: Board, all: string[] = []) => new Set([...Object.keys(board.lanes), ...all]);

export function labelReposFrom(board: Board, fromStatus: string[] | null): string[] {
  return fromStatus?.length ? fromStatus : board.label_repos || [];
}

const S = once<BoardState>("board", () => {
  const events = new EventEmitter();
  events.setMaxListeners(100);
  return {
    rows: null,
    at: 0,
    error: null,
    reasons: new Map(),
    events,
    timer: null,
    busy: false,
    clients: 0,
    lastClientAt: 0,
    stats: { polls: 0, cost: 0, since: Date.now(), last_ms: 0, last_at: 0, remaining: null, costs: [] },
    closed: new Map(),
    storeLast: [],
    storeRepos: null,
    store: STORE_OK,
    repos: { at: 0, list: null },
    filling: false,
    fillingBlockers: false,
  };
});

export async function readStatusRepos(): Promise<string[] | null> {
  if (Date.now() - S.repos.at < 60_000) return S.repos.list;
  const [repos] = await run<string[]>(onHost([expandHome("~/.local/bin/status"), "repos", "--json"]), { timeout: 15 });
  S.repos = { at: Date.now(), list: Array.isArray(repos) && repos.length ? repos : S.repos.list };
  return S.repos.list;
}

const tickets = () => config().tickets || {};
const statuses = () => statusSets(config());
const lanesOf = () => {
  const t = tickets();
  return [...new Set([...(t.all || []), ...statuses().waiting, ...(t.count || [])])];
};

async function sourcesFor(base: Config): Promise<CardSource[]> {
  const board = base.board;
  const lanes = laneSet(board ?? { lanes: {}, priorities: {} }, base.tickets?.all || []);
  const roster = board ? labelReposFrom(board, await readStatusRepos()) : null;
  const composed = await cardSources(base, {
    lanes,
    commandLanes: lanesOf(),
    roster,
    rows: S.rows,
    storeLast: S.storeLast,
    store: S.store,
    storeRepos: S.storeRepos,
  });
  S.store = composed.store;
  S.storeRepos = composed.storeRepos;
  S.storeLast = composed.storeLast;
  return composed.sources;
}

function fail(e: unknown) {
  S.error = String((e as Error).message).slice(0, 300);
  console.log(`[board] read failed: ${S.error}`);
  emit();
}

export async function poll(reason = "timer"): Promise<void> {
  if (S.busy) return;
  S.busy = true;
  try {
    await pollSourceList(await sourcesFor(config()), reason);
  } catch (e) {
    fail(e);
  } finally {
    S.busy = false;
  }
}

export async function pollSources(sources: CardSource[], reason = "timer"): Promise<void> {
  if (S.busy) return;
  S.busy = true;
  try {
    await pollSourceList(sources, reason);
  } catch (e) {
    fail(e);
  } finally {
    S.busy = false;
  }
}

async function pollSourceList(sources: CardSource[], reason: string) {
  const start = Date.now();
  const storeWasOk = S.store.ok;
  const rows: Row[] = [];
  for (const source of sources) {
    rows.push(...(await source.rows()));
    const usage = source.usage?.() ?? null;
    if (!usage) continue;
    S.stats.cost += usage.cost;
    S.stats.costs.push([Date.now(), usage.cost]);
    S.stats.remaining = usage.remaining;
  }
  const byUrl = new Map(rows.map((r) => [r.url, r]));
  for (const source of sources) {
    for (const [url, hold] of source.holds(rows)) {
      const row = byUrl.get(url);
      if (row) row.hold = hold;
    }
  }
  S.stats.polls++;
  S.stats.last_ms = Date.now() - start;
  S.stats.last_at = Date.now();
  S.stats.costs = S.stats.costs.filter(([t]) => Date.now() - t < 3600_000);
  const prev = S.rows;
  S.rows = uniqueRows(rows);
  S.at = Date.now();
  const hadError = S.error;
  S.error = null;
  const d = diffBoard(prev || [], rows);
  keepClosed(S.closed, d, statuses().waiting, Date.now());
  if (prev === null || !isEmpty(d) || hadError || storeWasOk !== S.store.ok) {
    if (prev !== null && !isEmpty(d))
      console.log(
        `[board] ${new Date().toISOString()} change seen in ${S.stats.last_ms} ms (${reason}): ${describe(d)}`,
      );
    emit();
  }
  void fillReasons(sources);
  void fillBlockers(sources);
  void fillCardRuns();
}

async function fillCardRuns() {
  if (await refreshCardRuns()) emit();
}

function emit() {
  S.events.emit("board", view());
}

const REASON_SECONDS = 600;
const reasonKey = (r: Row) => `${r.url}|${r.lane}`;
const staleReason = (r: Row) => {
  const hit = S.reasons.get(reasonKey(r));
  return !hit || Date.now() - hit.at > REASON_SECONDS * 1000;
};

async function fillReasons(sources: CardSource[]) {
  if (S.filling || !S.rows) return;
  S.filling = true;
  try {
    const each = new Set(statuses().waiting);
    const want = S.rows.filter((r) => each.has(r.lane) && staleReason(r));
    if (!want.length) return;
    const byUrl = new Map(want.map((r) => [r.url, r]));
    let answered = false;
    for (const source of sources) {
      for (const [url, reason] of await source.reasons(want)) {
        const row = byUrl.get(url);
        if (!row) continue;
        S.reasons.set(reasonKey(row), { at: Date.now(), reason });
        answered = true;
      }
    }
    if (answered) emit();
  } finally {
    S.filling = false;
  }
}

async function fillBlockers(sources: CardSource[]) {
  if (S.fillingBlockers || !S.rows) return;
  S.fillingBlockers = true;
  try {
    const blocked = S.rows.filter((r) => r.lane === BLOCKED);
    if (!blocked.length) return;
    const byUrl = new Map(blocked.map((r) => [r.url, r]));
    let changed = false;
    for (const source of sources) {
      for (const [url, blockers] of await source.blockers(blocked)) {
        const row = byUrl.get(url);
        if (!row || JSON.stringify(row.blockers ?? []) === JSON.stringify(blockers)) continue;
        row.blockers = blockers;
        changed = true;
      }
    }
    if (changed) emit();
  } finally {
    S.fillingBlockers = false;
  }
}

export const CLOSED_SECONDS = 3600;

export function keepClosed(closed: Map<string, { row: Row; at: number }>, d: Diff, waiting: string[], now: number) {
  for (const r of d.removed) if (!waiting.includes(r.lane)) closed.set(r.url, { row: r, at: now });
  for (const r of d.added) closed.delete(r.url);
  for (const [url, c] of closed) if (now - c.at > CLOSED_SECONDS * 1000) closed.delete(url);
}

export function ticketsView() {
  const t = tickets();
  const s = statuses();
  const each = s.waiting;
  const count = t.count || [];
  const keep = new Set([...each, ...count]);
  return {
    each,
    count,
    working: s.working,
    done: s.done,
    tickets: (S.rows || [])
      .filter((r) => keep.has(r.lane))
      .map((r) => ({
        repo: r.repo,
        number: r.number,
        title: r.title,
        url: r.url,
        lane: r.lane,
        priority: r.priority,
        created: r.created,
        since: r.since ?? r.created,
        labels: r.labels,
        type: r.type ?? typeOf(r.labels),
        kind: kindOfCard(r),
        checking: r.labels.includes(WAITING_CHECK_LABEL),
        ...(each.includes(r.lane) ? { reason: S.reasons.get(reasonKey(r))?.reason ?? null } : {}),
      })),
    error: S.error,
    loaded: S.rows !== null,
  };
}

export const uniqueRows = (rows: Row[]) => [...new Map(rows.map((r) => [r.url, r])).values()];

const runOf = (repo: string, number: number) => {
  const runs = cardRuns();
  return runs.ok ? (runs.byCard.get(`${repoName(repo)}#${number}`) ?? null) : undefined;
};

export function workCards(rows: Row[], lanes: string[], done: string[]) {
  const known = new Set(lanesOf());
  return uniqueRows(rows)
    .filter((r) => lanes.includes(r.lane) && !done.includes(r.lane))
    .map((r) => ({
      repo: r.repo,
      number: r.number,
      title: r.title,
      url: r.url,
      lane: r.lane,
      priority: r.priority,
      created: r.created,
      since: r.since ?? r.created,
      ...(r.waitingSince ? { waitingSince: r.waitingSince } : {}),
      labels: r.labels.filter(
        (l) => !known.has(l) && l !== r.priority && !l.startsWith("area:") && !l.startsWith("type:"),
      ),
      kind: kindOfCard(r),
      hold: r.hold ?? null,
      run: runOf(r.repo, r.number),
      ...(r.lane === BLOCKED ? { blockers: r.blockers ?? [] } : {}),
    }));
}

export function workView() {
  const lanes = tickets().all || [];
  const s = statuses();
  return {
    at: S.at / 1000,
    lanes,
    cards: workCards(S.rows || [], lanes, s.done),
    products: productOrder(config()),
    closed: [...S.closed.values()]
      .filter((c) => Date.now() - c.at <= CLOSED_SECONDS * 1000)
      .map(({ row: r, at }) => ({
        repo: r.repo,
        number: r.number,
        title: r.title,
        url: r.url,
        lane: r.lane,
        priority: r.priority,
        created: r.created,
        closed_at: at / 1000,
      })),
    error: S.error,
    loaded: S.rows !== null,
  };
}

export const storeView = () => (config().store ? S.store : null);
export const view = () => ({
  at: S.at,
  tickets: ticketsView(),
  work: workView(),
  kinds: kindsByCard(S.rows || []),
  store: storeView(),
});
export const boardError = () => S.error;
export const boardRows = () => S.rows;
export const storeRoster = () => [...(S.storeRepos || [])];

export function boardStats() {
  const hour = S.stats.costs.reduce((n, [, c]) => n + c, 0);
  return {
    ...S.stats,
    costs: undefined,
    cost_last_hour: hour,
    clients: S.clients,
    interval_s: intervalSeconds(),
    rows: S.rows?.length ?? null,
  };
}

const intervalSeconds = () => {
  const base = config().board?.interval || 10;
  const idle = S.clients === 0 && Date.now() - S.lastClientAt > 120_000;
  return idle ? Math.max(base, 60) : base;
};

export function startBoard() {
  if (S.timer) return;
  const loop = async () => {
    const t0 = Date.now();
    await poll();
    S.timer = setTimeout(loop, Math.max(1000, intervalSeconds() * 1000 - (Date.now() - t0)));
  };
  S.timer = setTimeout(loop, 0);
}

export function subscribe(fn: (v: ReturnType<typeof view>) => void): () => void {
  startBoard();
  S.clients++;
  S.lastClientAt = Date.now();
  S.events.on("board", fn);
  if (S.rows !== null || S.error) fn(view());
  if (Date.now() - S.at > (config().board?.interval || 10) * 1000) void poll("page opened");
  return () => {
    S.clients--;
    S.lastClientAt = Date.now();
    S.events.off("board", fn);
  };
}

export async function ready(ms = 30_000) {
  startBoard();
  const t0 = Date.now();
  while (S.rows === null && !S.error && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100));
}
