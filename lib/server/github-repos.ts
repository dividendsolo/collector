import { swr } from "./cache";
import { config, type GithubRepo } from "./config";
import { run } from "./run";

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

const count = (v: any): Count | null =>
  v && typeof v.count === "number" ? { count: v.count, uniques: Number(v.uniques) || 0 } : null;

export async function readRepo(entry: GithubRepo): Promise<RepoStats> {
  const name = entry.name || entry.repo.split("/").pop() || entry.repo;
  const base = `repos/${entry.repo}`;
  const ask = (p: string) => run(["gh", "api", p], { timeout: 20 });
  const [repo, repoError] = await ask(base);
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
  if (!repo) return { ...blank, error: repoError || "no answer" };
  const [[views, viewsError], [clones, clonesError], [refs], [releases]] = await Promise.all([
    ask(`${base}/traffic/views`),
    ask(`${base}/traffic/clones`),
    ask(`${base}/traffic/popular/referrers`),
    ask(`${base}/releases?per_page=100`),
  ]);
  const errors = [viewsError && `views: ${viewsError}`, clonesError && `clones: ${clonesError}`].filter(Boolean);
  return {
    ...blank,
    url: typeof repo.html_url === "string" ? repo.html_url : blank.url,
    stars: Number(repo.stargazers_count) || 0,
    forks: Number(repo.forks_count) || 0,
    watchers: Number(repo.subscribers_count) || 0,
    views: count(views),
    clones: count(clones),
    daily: Array.isArray(views?.views)
      ? views.views.map((d: any) => ({ day: String(d.timestamp).slice(0, 10), views: d.count, uniques: d.uniques }))
      : [],
    referrers: Array.isArray(refs)
      ? refs.map((r: any) => ({ referrer: String(r.referrer), count: r.count, uniques: r.uniques }))
      : [],
    downloads: Array.isArray(releases)
      ? releases.reduce(
          (n: number, r: any) =>
            n + (r.assets || []).reduce((m: number, a: any) => m + (Number(a.download_count) || 0), 0),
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
