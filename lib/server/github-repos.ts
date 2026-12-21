import { swr } from "./cache";
import { config, type GithubRepo } from "./config";
import { ghApi } from "./gh";

interface RepoInfo {
  html_url?: unknown;
  stargazers_count?: unknown;
  forks_count?: unknown;
  subscribers_count?: unknown;
}

interface TrafficCount {
  count?: number;
  uniques?: number;
}

interface Views {
  count?: number;
  uniques?: number;
  views?: { timestamp?: unknown; count?: number; uniques?: number }[];
}

interface Referrer {
  referrer?: unknown;
  count?: number;
  uniques?: number;
}

interface Release {
  assets?: { download_count?: unknown }[];
}

export interface Count {
  count: number;
  uniques: number;
}

export interface RepoDay {
  day: string;
  views: number;
  uniques: number;
}

export interface RepoStats {
  repo: string;
  name: string;
  url: string;
  stars: number | null;
  forks: number | null;
  watchers: number | null;
  views: Count | null;
  clones: Count | null;
  daily: RepoDay[];
  referrers: { referrer: string; count: number; uniques: number }[];
  downloads: number | null;
  error?: string;
}

const count = (v: TrafficCount | null | undefined): Count | null =>
  v && typeof v.count === "number" ? { count: v.count, uniques: Number(v.uniques) || 0 } : null;

export async function readRepo(entry: GithubRepo): Promise<RepoStats> {
  const name = entry.name || entry.repo.split("/").pop() || entry.repo;
  const base = `repos/${entry.repo}`;
  const ask = <T>(p: string) => ghApi<T>(p, { timeout: 20 });
  const repo = await ask<RepoInfo>(base);
  const blank: RepoStats = {
    repo: entry.repo,
    name,
    url: `https://github.com/${entry.repo}`,
    stars: null,
    forks: null,
    watchers: null,
    views: null,
    clones: null,
    daily: [],
    referrers: [],
    downloads: null,
  };
  if (!repo.ok) return { ...blank, error: repo.error || "no answer" };
  const [viewsRes, clonesRes, refsRes, releasesRes] = await Promise.all([
    ask<Views>(`${base}/traffic/views`),
    ask<TrafficCount>(`${base}/traffic/clones`),
    ask<Referrer[]>(`${base}/traffic/popular/referrers`),
    ask<Release[]>(`${base}/releases?per_page=100`),
  ]);
  const views = viewsRes.ok ? viewsRes.data : null;
  const clones = clonesRes.ok ? clonesRes.data : null;
  const refs = refsRes.ok ? refsRes.data : null;
  const releases = releasesRes.ok ? releasesRes.data : null;
  const errors = [!viewsRes.ok && `views: ${viewsRes.error}`, !clonesRes.ok && `clones: ${clonesRes.error}`].filter(
    Boolean,
  );
  const info = repo.data;
  return {
    ...blank,
    url: typeof info.html_url === "string" ? info.html_url : blank.url,
    stars: Number(info.stargazers_count) || 0,
    forks: Number(info.forks_count) || 0,
    watchers: Number(info.subscribers_count) || 0,
    views: count(views),
    clones: count(clones),
    daily: Array.isArray(views?.views)
      ? views.views.map((d) => ({
          day: String(d.timestamp).slice(0, 10),
          views: d.count ?? 0,
          uniques: d.uniques ?? 0,
        }))
      : [],
    referrers: Array.isArray(refs)
      ? refs.map((r) => ({
          referrer: String(r.referrer),
          count: r.count ?? 0,
          uniques: r.uniques ?? 0,
        }))
      : [],
    downloads: Array.isArray(releases)
      ? releases.reduce(
          (n: number, r) => n + (r.assets || []).reduce((m, a) => m + (Number(a.download_count) || 0), 0),
          0,
        )
      : null,
    ...(errors.length ? { error: errors.join("; ") } : {}),
  };
}

const cached = swr<RepoStats[]>("github-repos", 600_000, () =>
  Promise.all((config().github_repos || []).map(readRepo)),
);

export const githubRepos = () => cached.get();
