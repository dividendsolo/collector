import { bucketCounts, bucketLabel, inWindow, PERIODS, type Period, periodBuckets } from "../history";
import { isoUtc, ymdLocal } from "./dates";
import { ghApi } from "./gh";

interface Deployment {
  sha: string;
  environment?: unknown;
  created_at: string;
}

interface Job {
  id: number;
  name: string;
  conclusion?: string;
}

interface WorkflowRun {
  id: number;
  created_at: string;
  head_branch: string;
  head_sha: string;
}

interface Workflow {
  id: number;
  name?: string;
  path?: string;
}

interface WorkflowRunList {
  workflow_runs?: WorkflowRun[];
}

interface JobList {
  jobs?: Job[];
}

interface WorkflowList {
  workflows?: Workflow[];
}

export interface MachineDeploy {
  app: string;
  sha: string;
  at: string;
}

export interface DeployRow {
  repo: string;
  sha: string;
  at: string;
}

export const DEPLOYMENTS_PER_PAGE = 100;

export const DEPLOY_PAGE_LIMIT = 6;

export const DEPLOY_RUN_PAGE_LIMIT = 3;

const bare = (repo: string) => repo.split("/").pop() as string;

const production = (d: { environment?: unknown }) => `${d?.environment ?? ""}`.toLowerCase() === "production";

export function deployRows(github: DeployRow[], machine: MachineDeploy[]): DeployRow[] {
  const rows = new Map<string, DeployRow>();
  const add = (repo: string, sha: string, at: string) => {
    if (!sha || !at) return;
    const name = bare(repo);
    const key = `${name}\u0000${sha}`;
    const seen = rows.get(key);
    if (!seen) rows.set(key, { repo: name, sha, at });
    else if (at < seen.at) seen.at = at;
  };
  for (const r of github) add(r.repo, r.sha, r.at);
  for (const d of machine) add(d.app, d.sha, d.at);
  return [...rows.values()];
}

export const deployCounts = (rows: DeployRow[]): { repo: string; n: number }[] => {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.repo, (counts.get(r.repo) || 0) + 1);
  return [...counts.entries()]
    .map(([repo, n]) => ({ repo, n }))
    .sort((a, b) => b.n - a.n || a.repo.localeCompare(b.repo));
};

export const repoCounts = (rows: DeployRow[], period: Period, now = new Date()): { repo: string; n: number }[] =>
  deployCounts(rows.filter((r) => inWindow(period, new Date(r.at), now)));

async function repoDeploysToday(repo: string, since: string): Promise<DeployRow[]> {
  const deps = await ghApi<Deployment[]>(`repos/${repo}/deployments?per_page=50`, { timeout: 15 });
  if (deps.ok && deps.data?.length)
    return deps.data
      .filter((d) => production(d) && d.created_at >= since)
      .map((d) => ({ repo, sha: d.sha, at: d.created_at }));
  const runs = await ghApi<WorkflowRunList>(
    `repos/${repo}/actions/runs?event=push&created=>=${since.slice(0, 10)}&per_page=50`,
    { timeout: 15 },
  );
  const out: DeployRow[] = [];
  for (const r of (runs.ok ? runs.data.workflow_runs : []) || []) {
    if (r.created_at < since || !["main", "master"].includes(r.head_branch)) continue;
    const jobs = await ghApi<JobList>(`repos/${repo}/actions/runs/${r.id}/jobs`, { timeout: 15 });
    for (const j of (jobs.ok ? jobs.data.jobs : []) || [])
      if (j.name.toLowerCase().includes("deploy") && j.conclusion === "success")
        out.push({ repo, sha: `${r.head_sha}/${j.id}`, at: r.created_at });
  }
  return out;
}

export const todayDeploys = async (repos: string[], since: string): Promise<DeployRow[]> =>
  (await Promise.all(repos.map((repo) => repoDeploysToday(repo, since)))).flat();

interface RepoRead {
  rows: DeployRow[];
  from: Date | null;
  error: string | null;
}

async function deployRuns(repo: string, start: Date): Promise<RepoRead> {
  const wf = await ghApi<WorkflowList>(`repos/${repo}/actions/workflows?per_page=100`, { timeout: 20 });
  if (!wf.ok) return { rows: [], from: null, error: wf.error };
  const workflows = (wf.data.workflows || []).filter((w) => /deploy/i.test(`${w.name} ${w.path}`));
  const rows: DeployRow[] = [];
  let oldest = "";
  let covered = true;
  for (const w of workflows) {
    for (let page = 1; page <= DEPLOY_RUN_PAGE_LIMIT; page++) {
      const runs = await ghApi<WorkflowRunList>(
        `repos/${repo}/actions/workflows/${w.id}/runs?event=push&created=>=${ymdLocal(start)}&per_page=100&page=${page}`,
        { timeout: 20 },
      );
      const err = runs.ok ? null : runs.error;
      if (err && page === 1) return { rows: [], from: null, error: err };
      if (err) {
        covered = false;
        break;
      }
      const list = (runs.ok ? runs.data.workflow_runs : undefined) ?? [];
      for (const r of list) {
        oldest = oldest && oldest < r.created_at ? oldest : r.created_at;
        if (r.created_at < isoUtc(start) || !["main", "master"].includes(r.head_branch)) continue;
        const jobs = await ghApi<JobList>(`repos/${repo}/actions/runs/${r.id}/jobs`, { timeout: 20 });
        for (const j of (jobs.ok ? jobs.data.jobs : []) || [])
          if (j.name.toLowerCase().includes("deploy") && j.conclusion === "success")
            rows.push({ repo, sha: `${r.head_sha}/${j.id}`, at: r.created_at });
      }
      if (list.length < 100 || (list[list.length - 1]?.created_at ?? "") < isoUtc(start)) break;
      if (page === DEPLOY_RUN_PAGE_LIMIT) covered = false;
    }
  }
  return { rows, from: covered || !oldest ? null : new Date(oldest), error: null };
}

async function repoDeploys(repo: string, start: Date): Promise<RepoRead> {
  const probe = await ghApi<Deployment[]>(`repos/${repo}/deployments?per_page=1`, { timeout: 20 });
  if (!probe.ok) return { rows: [], from: null, error: probe.error };
  if (!probe.data?.length) return deployRuns(repo, start);
  const rows: DeployRow[] = [];
  let oldest = "";
  for (let page = 1; page <= DEPLOY_PAGE_LIMIT; page++) {
    const list = await ghApi<Deployment[]>(
      `repos/${repo}/deployments?per_page=${DEPLOYMENTS_PER_PAGE}&environment=production&page=${page}`,
      { timeout: 20 },
    );
    const error = list.ok ? null : list.error;
    if (error && page === 1) return { rows: [], from: null, error };
    if (error) return { rows, from: new Date(oldest), error: null };
    const deployments = (list.ok ? list.data : []) || [];
    for (const d of deployments.filter(production)) rows.push({ repo, sha: d.sha, at: d.created_at });
    oldest = deployments.length ? (deployments[deployments.length - 1].created_at ?? oldest) : oldest;
    if (deployments.length < DEPLOYMENTS_PER_PAGE || oldest < isoUtc(start)) return { rows, from: null, error: null };
    if (page === DEPLOY_PAGE_LIMIT) return { rows, from: new Date(oldest), error: null };
  }
  return { rows, from: oldest ? new Date(oldest) : null, error: null };
}

export function coverageNote(from: string | null, machineFrom: string | null, failed: string[]): string | null {
  const parts: string[] = [];
  if (from) parts.push(`Counting from ${bucketLabel("days", from)}: GitHub gives no older deploy history.`);
  if (machineFrom)
    parts.push(
      `The machines keep a week of deploy records, so before ${bucketLabel("days", machineFrom)} the count is GitHub's alone.`,
    );
  if (failed.length) parts.push(`Could not read ${failed.join(", ")}.`);
  return parts.length ? parts.join(" ") : null;
}

export interface DeployHistory {
  buckets: Record<Period, { key: string; count: number }[]>;
  repos: Record<Period, { repo: string; n: number }[]>;
  note: string | null;
  error: string | null;
}

const empty = (): Record<Period, { key: string; count: number }[]> => ({ days: [], weeks: [], months: [] });

const emptyRepos = (): Record<Period, { repo: string; n: number }[]> => ({ days: [], weeks: [], months: [] });

export async function readDeployRows(repos: string[], machine: MachineDeploy[], start: Date): Promise<DeployRow[]> {
  const reads = await Promise.all(repos.map((repo) => repoDeploys(repo, start)));
  return deployRows(
    reads.flatMap((r) => r.rows),
    machine,
  );
}

export async function readDeployHistory(
  repos: string[],
  machine: MachineDeploy[],
  now = new Date(),
): Promise<DeployHistory> {
  const start = periodBuckets("months", now)[0].from;
  const reads = await Promise.all(repos.map((repo) => repoDeploys(repo, start)));
  const failed = repos.filter((_, i) => reads[i].error);
  if (repos.length && failed.length === repos.length)
    return { buckets: empty(), repos: emptyRepos(), note: null, error: reads[0].error };
  const rows = deployRows(
    reads.flatMap((r) => r.rows),
    machine,
  );
  const latest = reads.reduce((at, r) => (!r.from || r.from < at ? at : r.from), start);
  const machineFrom = machine.reduce((at, d) => (!at || d.at < at ? d.at : at), "");
  const buckets = Object.fromEntries(
    PERIODS.map((p) => [
      p,
      bucketCounts(
        p,
        rows.map((r) => r.at),
        now,
      ),
    ]),
  ) as Record<Period, { key: string; count: number }[]>;
  const perRepo = Object.fromEntries(PERIODS.map((p) => [p, repoCounts(rows, p, now)])) as Record<
    Period,
    { repo: string; n: number }[]
  >;
  return {
    buckets,
    repos: perRepo,
    note: coverageNote(
      latest > start ? ymdLocal(latest) : null,
      machineFrom && new Date(machineFrom) > start ? ymdLocal(new Date(machineFrom)) : null,
      failed,
    ),
    error: null,
  };
}
