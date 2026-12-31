import { type ClosedRow, closedRows } from "../work";
import { readStatusRepos, ready, storeRoster, workView } from "./board";
import { swr } from "./cache";
import { cardStore, cardUrl, readStoreCards, readStoreEvents } from "./card-store";
import { config, projectRepos } from "./config";
import { isoLocal, isoUtc, localMidnight, ymdLocal } from "./dates";
import { deployCounts, deployRows, type MachineDeploy, todayDeploys } from "./deploys";
import { ghApi, ghGraphql } from "./gh";
import { snapshot } from "./machines";

interface SearchResponse {
  total_count?: number;
  items?: any[];
}

interface CalendarResponse {
  data?: {
    viewer?: {
      contributionsCollection?: {
        contributionCalendar?: {
          totalContributions: number;
          weeks?: { contributionDays?: { date: string; contributionCount: number; contributionLevel: string }[] }[];
        };
      };
    };
  };
}

const MERGED = "is:pr is:merged";

const STORE_BATCH = 25;

interface StoreCloses {
  repos: string[];
  today: ClosedRow[];
  month: ClosedRow[];
}

async function readStoreCloses(midnightMs: number, monthMs: number): Promise<StoreCloses> {
  const store = cardStore();
  if (!store) return { repos: [], today: [], month: [] };
  const cards = await readStoreCards(store);
  const month: ClosedRow[] = [];
  for (let i = 0; i < cards.length; i += STORE_BATCH) {
    const batch = await Promise.all(
      cards.slice(i, i + STORE_BATCH).map(async (card) => {
        const events = await readStoreEvents(card.repo, card.number);
        return events
          .filter((e) => e.field === "status" && e.newValue === "closed" && Date.parse(e.at) >= monthMs)
          .map((e) => ({
            repo: card.repo,
            number: card.number,
            title: card.title,
            url: cardUrl(card.repo, card.number),
            closed_at: e.at,
          }));
      }),
    );
    month.push(...batch.flat());
  }
  month.sort((a, b) => b.closed_at.localeCompare(a.closed_at));
  const today = month.filter((row) => Date.parse(row.closed_at) >= midnightMs);
  return { repos: [...new Set(cards.map((card) => card.repo))], today, month };
}

export const NO_NAMED_REPOS = "No repos are named in config.json, github_repos or the store roster.";

export const mergedTerm = (from: string, to: string) => `${MERGED} merged:${from}..${to}`;

export function searchQuery(kind: "closed" | "merged", day: string, owners: string[]): string {
  if (!owners.length) return "";
  const what = kind === "merged" ? `${MERGED} merged:>=${day}` : `is:issue is:closed reason:completed closed:>=${day}`;
  return `${what} ${owners.map((o) => `user:${o}`).join(" ")}`;
}

export async function workRepos(): Promise<string[]> {
  await ready();
  const cfg = config();
  return [
    ...new Set([
      ...projectRepos(cfg),
      ...(cfg.github_repos || []).map((row) => row.repo),
      ...((await readStatusRepos()) || []),
      ...storeRoster(),
    ]),
  ];
}

export const workOwners = (repos: string[]): string[] => [...new Set(repos.map((r) => r.split("/")[0]))].sort();

export const CAL =
  "{viewer{contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}";

interface PushNode {
  oid: string;
  committedDate: string;
  parents?: { nodes?: { oid: string }[] };
  associatedPullRequests?: { totalCount?: number };
}

interface PushPage {
  oid: string | null;
  nodes: PushNode[];
  hasNextPage: boolean;
  endCursor: string | null;
}

interface PushResponse {
  data?: {
    repository?: {
      defaultBranchRef?: {
        target?: {
          oid?: string;
          history?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: PushNode[];
          };
        } | null;
      } | null;
    } | null;
  };
}

const PUSH_PAGES = 50;
const NO_REPO = /Could not resolve to a Repository/i;

export function pushesQuery(repo: string, since: string, after: string | null): string {
  const [owner, name] = repo.split("/");
  const page = after ? `, after:${JSON.stringify(after)}` : "";
  return `query{ repository(owner:${JSON.stringify(owner)}, name:${JSON.stringify(name)}){
    defaultBranchRef{ target{ ... on Commit { oid history(first:100, since:${JSON.stringify(since)}${page}){
      pageInfo{ hasNextPage endCursor }
      nodes{ oid committedDate parents(first:1){ nodes{ oid } } associatedPullRequests(first:1){ totalCount } }
    } } } }
  } }`;
}

function parsePushPage(body: PushResponse): PushPage | null {
  const repo = body?.data?.repository;
  if (!repo) return null;
  const target = repo.defaultBranchRef?.target;
  if (!target) return { oid: null, nodes: [], hasNextPage: false, endCursor: null };
  const history = target.history;
  return {
    oid: target.oid ?? null,
    nodes: (history?.nodes ?? []).filter((n): n is PushNode => !!n),
    hasNextPage: !!history?.pageInfo?.hasNextPage,
    endCursor: history?.pageInfo?.endCursor ?? null,
  };
}

export function countPushes(
  head: string | null,
  commits: PushNode[],
  midnightMs: number,
  monthMs: number,
): { today: number; month: number } {
  const byOid = new Map(commits.map((c) => [c.oid, c]));
  let today = 0;
  let month = 0;
  let cur = head;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const commit = byOid.get(cur);
    if (!commit) break;
    const at = Date.parse(commit.committedDate);
    if (at < monthMs) break;
    if ((commit.associatedPullRequests?.totalCount ?? 0) === 0) {
      month++;
      if (at >= midnightMs) today++;
    }
    cur = commit.parents?.nodes?.[0]?.oid ?? null;
  }
  return { today, month };
}

function chainReachesMonth(head: string, commits: PushNode[], monthMs: number): boolean {
  const byOid = new Map(commits.map((c) => [c.oid, c]));
  let cur: string | null = head;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const commit = byOid.get(cur);
    if (!commit) return false;
    if (Date.parse(commit.committedDate) < monthMs) return true;
    cur = commit.parents?.nodes?.[0]?.oid ?? null;
  }
  return true;
}

async function readRepoPushes(
  repo: string,
  since: string,
  midnightMs: number,
  monthMs: number,
): Promise<{ today: number; month: number } | null> {
  const commits: PushNode[] = [];
  let head: string | null = null;
  let after: string | null = null;
  let more = false;
  for (let page = 0; page < PUSH_PAGES; page++) {
    const res = await ghGraphql<PushResponse>(pushesQuery(repo, since, after), { timeout: 20 });
    if (!res.ok) return NO_REPO.test(res.error) ? { today: 0, month: 0 } : null;
    const parsed = parsePushPage(res.data);
    if (!parsed) return null;
    if (page === 0) head = parsed.oid;
    commits.push(...parsed.nodes);
    if (!head) return { today: 0, month: 0 };
    if (chainReachesMonth(head, commits, monthMs)) return countPushes(head, commits, midnightMs, monthMs);
    more = parsed.hasNextPage && !!parsed.endCursor;
    if (!more) return countPushes(head, commits, midnightMs, monthMs);
    after = parsed.endCursor;
  }
  return more ? null : countPushes(head, commits, midnightMs, monthMs);
}

export async function readPushes(
  repos: string[],
  since: string,
  midnightMs: number,
  monthMs: number,
): Promise<{ today: number; month: number } | null> {
  if (!repos.length) return { today: 0, month: 0 };
  const reads = await Promise.all(repos.map((repo) => readRepoPushes(repo, since, midnightMs, monthMs)));
  const total = { today: 0, month: 0 };
  for (const r of reads) {
    if (!r) return null;
    total.today += r.today;
    total.month += r.month;
  }
  return total;
}

function emptyWork(error: string | null) {
  return {
    at: Date.now() / 1000,
    closed_today: null as number | null,
    closed_today_cards: [] as ClosedRow[],
    closed_30d: null as number | null,
    merged_today: null as number | null,
    merged_30d: null as number | null,
    pushed_today: null as number | null,
    pushed_30d: null as number | null,
    contributions: null as { total: number; weeks: any[] } | null,
    deploys: [] as { repo: string; n: number }[],
    error,
  };
}

export async function readWorkStats(repos: string[]) {
  const owners = workOwners(repos);
  if (!owners.length) return emptyWork(NO_NAMED_REPOS);
  const midnight = localMidnight();
  const since = isoUtc(midnight);
  const month = new Date(midnight);
  month.setDate(month.getDate() - 30);
  const storeRead = await readStoreCloses(midnight.getTime(), month.getTime()).catch((e) => {
    console.log(`[work-stats] card store close read failed: ${String((e as Error).message).slice(0, 300)}`);
    return null;
  });
  const storeOk = !cardStore() || storeRead !== null;
  const inStore = new Set(storeRead?.repos ?? []);
  const closeOwners = workOwners(repos.filter((r) => !inStore.has(r)));
  const search = async (day: string, perPage: number, kind: "closed" | "merged" = "closed", who: string[] = owners) => {
    const q = searchQuery(kind, day, who);
    const res = await ghApi<SearchResponse>("search/issues", {
      method: "GET",
      fields: { q, per_page: perPage, sort: "updated" },
      timeout: 20,
    });
    return res.ok ? res.data : null;
  };
  const count = async (day: string, kind: "closed" | "merged", who: string[] = owners) =>
    ((await search(day, 1, kind, who))?.total_count as number | undefined) ?? null;
  const names = [...repos].sort();
  const [todays, thirty, mergedToday, merged30, pushes, deployRowsToday, calRes] = await Promise.all([
    closeOwners.length ? search(isoLocal(midnight), 100, "closed", closeOwners) : null,
    closeOwners.length ? count(ymdLocal(month), "closed", closeOwners) : 0,
    count(isoLocal(midnight), "merged"),
    count(ymdLocal(month), "merged"),
    readPushes(names, isoUtc(month), midnight.getTime(), month.getTime()),
    todayDeploys(names, since),
    ghGraphql<CalendarResponse>(CAL, { timeout: 20 }),
  ]);
  const cal = calRes.ok ? calRes.data : null;
  const c = cal?.data?.viewer?.contributionsCollection?.contributionCalendar;
  const closedToday =
    storeOk && (closeOwners.length === 0 || todays?.total_count != null)
      ? Number(todays?.total_count ?? 0) + (storeRead?.today.length ?? 0)
      : null;
  const closed30dFloor =
    storeOk && (closeOwners.length === 0 || thirty != null)
      ? Number(thirty ?? 0) + (storeRead?.month.length ?? 0)
      : null;
  const closedTodayCards =
    closedToday === null
      ? []
      : [...closedRows(todays?.items || []), ...(storeRead?.today ?? [])].sort((a, b) =>
          b.closed_at.localeCompare(a.closed_at),
        );
  return {
    at: Date.now() / 1000,
    closed_today: closedToday,
    closed_today_cards: closedTodayCards,
    closed_30d: closed30dFloor,
    merged_today: mergedToday,
    merged_30d: merged30,
    pushed_today: pushes?.today ?? null,
    pushed_30d: pushes?.month ?? null,
    contributions: c
      ? {
          total: c.totalContributions,
          weeks: (c.weeks || []).map((w) =>
            (w.contributionDays || []).map((d) => [d.date, d.contributionCount, d.contributionLevel]),
          ),
        }
      : null,
    deploys: deployCounts(
      deployRows(
        deployRowsToday,
        ((await snapshot.get()).machines || [])
          .flatMap((m: any) => m.pull_deploys || [])
          .filter((d: MachineDeploy) => d.at >= since),
      ),
    ),
    error: null,
  };
}

const cache = swr("work-stats", 300_000, async () => readWorkStats(await workRepos()));

export async function workStats() {
  const s = await cache.get();
  return { ...s, open: workView().cards.length };
}

export type WorkStats = Awaited<ReturnType<typeof workStats>>;
