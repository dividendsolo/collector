import { finishedWeek, type WeekDay, type WeekRead, type WeekRepoRead, weekDays } from "../week";
import { swr } from "./cache";
import { isoLocal } from "./dates";
import { ghGraphql } from "./gh";
import { KINDS } from "./history";
import { workOwners, workRepos } from "./workstats";

interface CountField {
  issueCount?: number;
}

interface WeekData {
  viewer?: {
    login?: string;
    contributionsCollection?: {
      totalCommitContributions?: number;
      contributionCalendar?: {
        totalContributions?: number;
        weeks?: { contributionDays?: { date?: unknown; contributionCount?: unknown }[] }[];
      };
      commitContributionsByRepository?: unknown[];
    };
  };
  cardsOpened?: CountField;
  cardsClosed?: CountField;
  prsOpened?: CountField;
  prsMerged?: CountField;
  [key: string]: unknown;
}

interface WeekResponse {
  errors?: { message?: unknown }[];
  data?: WeekData;
}

interface MergedResponse {
  data?: {
    repo?: { isPrivate?: boolean };
    prs?: {
      issueCount?: number;
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      nodes?: { title: string; additions: number; deletions: number }[];
    };
  };
}

export const PRS_OPENED = (from: string, to: string) => `is:pr created:${from}..${to}`;

export const repoMerged = (repo: string, from: string, to: string) => `repo:${repo} ${KINDS.merged(from, to)}`;

const searched = (alias: string, term: string, owners: string[]) => {
  const query = owners.length ? `${term} ${owners.map((o) => `user:${o}`).join(" ")}` : term;
  return `${alias}: search(query:${JSON.stringify(query)}, type: ISSUE, first: 1) { issueCount }`;
};

const visibility = (alias: string, repo: string) => {
  const [owner, name] = repo.split("/");
  return `${alias}: repository(owner:${JSON.stringify(owner)}, name:${JSON.stringify(name)}){ isPrivate }`;
};

const calendar = (from: string, to: string) =>
  `viewer{ login contributionsCollection(from:"${from}",to:"${to}"){
    totalCommitContributions
    contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } }
    commitContributionsByRepository(maxRepositories:100){ contributions{ totalCount } repository{ nameWithOwner isPrivate } }
  } }`;

export function weekQuery(week: { from: Date; to: Date }, owners: string[], repos: string[]): string {
  const from = isoLocal(week.from);
  const to = isoLocal(week.to);
  const fields = [
    searched("cardsOpened", KINDS.opened(from, to), owners),
    searched("cardsClosed", KINDS.closed(from, to), owners),
    searched("prsOpened", PRS_OPENED(from, to), owners),
    searched("prsMerged", KINDS.merged(from, to), owners),
    ...repos.map((repo, i) => searched(`r${i}`, repoMerged(repo, from, to), [])),
    ...repos.map((repo, i) => visibility(`p${i}`, repo)),
  ];
  return `query{ ${calendar(from, to)} ${fields.join(" ")} }`;
}

export function mergedQuery(repo: string, from: string, to: string, after: string | null): string {
  const [owner, name] = repo.split("/");
  const page = after ? `, after:${JSON.stringify(after)}` : "";
  return `query{ repo: repository(owner:${JSON.stringify(owner)}, name:${JSON.stringify(name)}){ isPrivate }
    prs: search(query:${JSON.stringify(repoMerged(repo, from, to))}, type: ISSUE, first: 100${page}){
      issueCount pageInfo{ hasNextPage endCursor } nodes{ ... on PullRequest { title additions deletions } }
    } }`;
}

const PAGES = 2;

const CANDIDATE_TITLES = 8;

async function biggest(repo: string, from: string, to: string): Promise<WeekRepoRead | null> {
  const merge = async (after: string | null) => {
    const res = await ghGraphql<MergedResponse>(mergedQuery(repo, from, to, after), { timeout: 60 });
    return res.ok ? res.data.data : undefined;
  };
  const data = await merge(null);
  const first = data?.prs;
  if (!first) return null;
  const nodes: { title: string; additions: number; deletions: number }[] = [...(first.nodes || [])];
  let after = first.pageInfo?.hasNextPage ? (first.pageInfo.endCursor ?? null) : null;
  for (let page = 1; after && page < PAGES; page++) {
    const next = await merge(after);
    nodes.push(...(next?.prs?.nodes || []));
    after = next?.prs?.pageInfo?.hasNextPage ? (next.prs.pageInfo.endCursor ?? null) : null;
  }
  const size = (p: { additions: number; deletions: number }) => (p.additions || 0) + (p.deletions || 0);
  const prs = nodes
    .sort((a, b) => size(b) - size(a))
    .slice(0, CANDIDATE_TITLES)
    .map((p) => p.title);
  return { name: repo, private: data?.repo?.isPrivate !== false, merged: Number(first.issueCount) || 0, prs };
}

export const privateRepos = (repos: string[], data: any): string[] => [
  ...new Set<string>([
    ...repos.filter((_, i) => data?.[`p${i}`]?.isPrivate !== false),
    ...(data?.viewer?.contributionsCollection?.commitContributionsByRepository || [])
      .filter((r: any) => r?.repository?.isPrivate === true)
      .map((r: any) => String(r.repository.nameWithOwner)),
  ]),
];

const graphqlError = (body: { errors?: { message?: unknown }[] } | null | undefined): string | null => {
  const first = body?.errors?.[0];
  return first ? String(first.message ?? first).slice(0, 300) : null;
};

const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

const readWeek = async (): Promise<WeekRead> => {
  const week = finishedWeek();
  const repos = await workRepos();
  const owners = workOwners(repos);
  const from = isoLocal(week.from);
  const to = isoLocal(week.to);
  const empty = (error: string): WeekRead => ({
    at: Date.now() / 1000,
    key: week.key,
    login: "",
    contributions: 0,
    days: [],
    commits: 0,
    commitRepos: 0,
    prsOpened: 0,
    prsMerged: 0,
    cardsOpened: 0,
    cardsClosed: 0,
    repos: [],
    hidden: [],
    error,
  });
  if (!owners.length) return empty("no project repos to count");
  const res = await ghGraphql<WeekResponse>(weekQuery(week, owners, repos), { timeout: 60 });
  if (!res.ok) return empty(res.error);
  const body = res.data;
  if (!body?.data) return empty(graphqlError(body) || "no answer from GitHub");
  const data = body.data;
  const view = data.viewer;
  const c = view?.contributionsCollection;
  const cal = c?.contributionCalendar;
  const contributions = num(cal?.totalContributions);
  const commits = num(c?.totalCommitContributions);
  const counts = [
    num(data.cardsOpened?.issueCount),
    num(data.cardsClosed?.issueCount),
    num(data.prsOpened?.issueCount),
    num(data.prsMerged?.issueCount),
  ];
  if (contributions === null || commits === null || counts.some((n) => n === null))
    return empty("GitHub answered without this week's numbers");
  const login = typeof view?.login === "string" ? view.login : "";
  const wanted = new Set(weekDays(week.key));
  const days: WeekDay[] = (cal?.weeks || [])
    .flatMap((w) => w.contributionDays || [])
    .filter((d) => wanted.has(String(d.date)))
    .map((d) => ({ date: String(d.date), count: Number(d.contributionCount) || 0 }))
    .sort((a: WeekDay, b: WeekDay) => a.date.localeCompare(b.date));
  const commitRepos = (c?.commitContributionsByRepository || []).length;
  const top = repos
    .map((repo, i) => ({ repo, merged: num((data[`r${i}`] as CountField | undefined)?.issueCount) ?? 0 }))
    .sort((a, b) => b.merged - a.merged || a.repo.localeCompare(b.repo))
    .slice(0, 2)
    .filter((r) => r.merged > 0);
  const shown = (await Promise.all(top.map((t) => biggest(t.repo, from, to)))).filter(
    (r): r is WeekRepoRead => r !== null,
  );
  return {
    at: Date.now() / 1000,
    key: week.key,
    login,
    contributions,
    days,
    commits,
    commitRepos,
    prsOpened: counts[2] as number,
    prsMerged: counts[3] as number,
    cardsOpened: counts[0] as number,
    cardsClosed: counts[1] as number,
    repos: shown,
    hidden: privateRepos(repos, data),
    error: null,
  };
};

const cache = swr<WeekRead>("week", 300_000, readWeek);

export const weekStats = () => cache.get({ key: finishedWeek().key });
