import { type Bucket, PERIODS, type Period, periodBuckets } from "../history";
import { swr } from "./cache";
import { isoLocal } from "./dates";
import { readDeployHistory } from "./deploys";
import { ghGraphql } from "./gh";
import { snapshot } from "./machines";
import { mergedTerm, NO_NAMED_REPOS, workOwners, workRepos } from "./workstats";

export interface HistoryBucket {
  key: string;
  count: number;
}

export interface HistoryRepoCount {
  repo: string;
  n: number;
}

export interface HistoryRead {
  kind: string;
  at: number;
  owners: string[];
  buckets: Record<Period, HistoryBucket[]>;
  repos: Record<Period, HistoryRepoCount[]> | null;
  note: string | null;
  error: string | null;
}

export const KINDS: Record<string, (from: string, to: string) => string> = {
  opened: (from, to) => `is:issue created:${from}..${to}`,
  closed: (from, to) => `is:issue is:closed reason:completed closed:${from}..${to}`,
  merged: mergedTerm,
};

export function bucketQuery(term: (from: string, to: string) => string, bucket: Bucket, owners: string[]): string {
  if (!owners.length) return "";
  const range = term(isoLocal(bucket.from), isoLocal(bucket.to));
  return `${range} ${owners.map((o) => `user:${o}`).join(" ")}`;
}

export function historyQuery(searches: { alias: string; query: string }[]): string {
  const fields = searches.map(
    (s) => `${s.alias}: search(query:${JSON.stringify(s.query)}, type: ISSUE, first: 1) { issueCount }`,
  );
  return `query{ ${fields.join(" ")} rateLimit{cost} }`;
}

const noBuckets = () => ({ days: [], weeks: [], months: [] }) as Record<Period, HistoryBucket[]>;

const graphqlError = (body: any): string | null => {
  const first = body?.errors?.[0];
  return first ? String(first.message ?? first).slice(0, 300) : null;
};

interface Counted {
  buckets: Record<Period, HistoryBucket[]>;
  repos?: Record<Period, HistoryRepoCount[]> | null;
  note?: string | null;
  error: string | null;
}

interface HistoryResponse {
  errors?: { message?: unknown }[];
  data?: Record<string, { issueCount?: number } | undefined>;
}

interface CountContext {
  repos: string[];
  owners: string[];
  now: Date;
}

async function searchCounts(term: (from: string, to: string) => string, owners: string[], now: Date): Promise<Counted> {
  if (!owners.length) return { buckets: noBuckets(), error: NO_NAMED_REPOS };
  const ranges = {} as Record<Period, Bucket[]>;
  const searches: { alias: string; query: string }[] = [];
  for (const period of PERIODS) {
    ranges[period] = periodBuckets(period, now);
    ranges[period].forEach((bucket, i) => {
      searches.push({ alias: `${period[0]}${i}`, query: bucketQuery(term, bucket, owners) });
    });
  }
  const res = await ghGraphql<HistoryResponse>(historyQuery(searches), { timeout: 60 });
  if (!res.ok) return { buckets: noBuckets(), error: res.error };
  const body = res.data;
  if (!body?.data) return { buckets: noBuckets(), error: graphqlError(body) || "no answer from GitHub" };
  const data = body.data;
  const buckets = {} as Record<Period, HistoryBucket[]>;
  for (const period of PERIODS)
    buckets[period] = ranges[period].map((bucket, i) => ({
      key: bucket.key,
      count: Number(data[`${period[0]}${i}`]?.issueCount) || 0,
    }));
  return { buckets, error: null };
}

const deployHistory = async ({ repos, now }: CountContext): Promise<Counted> =>
  readDeployHistory(
    repos,
    ((await snapshot.get()).machines || []).flatMap((m: any) => m.pull_deploys || []),
    now,
  );

const searched = (kind: string) => (ctx: CountContext) => searchCounts(KINDS[kind], ctx.owners, ctx.now);

const COUNTERS: Record<string, (ctx: CountContext) => Promise<Counted>> = {
  ...Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, searched(kind)])),
  deploys: deployHistory,
};

export const isHistoryKind = (kind: string | null): kind is string => !!kind && Object.hasOwn(COUNTERS, kind);

async function readHistory(kind: string): Promise<HistoryRead> {
  const now = new Date();
  const repos = await workRepos();
  const owners = workOwners(repos);
  const counted = await COUNTERS[kind]({ repos, owners, now });
  return {
    kind,
    at: Date.now() / 1000,
    owners,
    buckets: counted.buckets,
    repos: counted.repos ?? null,
    note: counted.note ?? null,
    error: counted.error,
  };
}

const caches = new Map<string, { get: () => Promise<HistoryRead> }>();

function cacheFor(kind: string) {
  let cache = caches.get(kind);
  if (!cache) {
    cache = swr<HistoryRead>(`history:${kind}`, 300_000, () => readHistory(kind));
    caches.set(kind, cache);
  }
  return cache;
}

export const history = (kind: string): Promise<HistoryRead> => cacheFor(kind).get();
