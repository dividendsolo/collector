import { flat } from "../hosting";
import { webUrl } from "../links";
import { shortRepo } from "../repo-icon";
import { billing } from "./billing";
import { swr } from "./cache";
import { accountsOf, config, configToWrite, projectHosting, projectRepos, projectStage, writeConfig } from "./config";
import { datafast } from "./datafast";
import { envFile } from "./env";
import { deployConfig, hostingFacts, kamalHosts, vercelHolds, vercelProjects } from "./hosting";
import { ENV_PATH } from "./paths";
import { run } from "./run";
import { gemsOf, near, type StackGroup, stackChips } from "./stack";

async function readFile(repo: string, p: string): Promise<string> {
  const [data] = await run(["gh", "api", `repos/${repo}/contents/${p}`], { timeout: 15 });
  try {
    return data?.content ? Buffer.from(data.content, "base64").toString("utf8") : "";
  } catch {
    return "";
  }
}

async function kamalDeploy(repo: string, paths: string[]): Promise<string[]> {
  const file = deployConfig(paths);
  return file ? kamalHosts(await readFile(repo, file)) : [];
}

async function techStack(repo: string, paths: string[], hosting: string | null): Promise<StackGroup[]> {
  const deps = new Set<string>();
  const gems = new Set<string>();
  for (const p of near(paths, "package.json").slice(0, 3)) {
    try {
      const pkg = JSON.parse((await readFile(repo, p)) || "{}");
      for (const k of ["dependencies", "devDependencies"]) for (const d of Object.keys(pkg[k] || {})) deps.add(d);
    } catch {}
  }
  for (const p of near(paths, "Gemfile").slice(0, 2)) for (const g of gemsOf(await readFile(repo, p))) gems.add(g);
  return stackChips(paths, deps, gems, hosting);
}

async function project(repo: string): Promise<any> {
  const [info, err] = await run(["gh", "api", `repos/${repo}`], { timeout: 15 });
  if (!info) return { repo, error: err };
  const branch = info.default_branch;
  const [[pulls], [runs], [tree]] = await Promise.all([
    run(["gh", "api", `repos/${repo}/pulls?state=open&per_page=100`], { timeout: 15 }),
    run(["gh", "api", `repos/${repo}/actions/runs?branch=${branch}&event=push&per_page=1`], { timeout: 15 }),
    run(["gh", "api", `repos/${repo}/git/trees/${branch}?recursive=1`], { timeout: 20 }),
  ]);
  const last = (runs?.workflow_runs || [])[0];
  const paths: string[] = (tree?.tree || []).map((x: any) => x.path);
  const cfg = config();
  const [hosts, vercel] = await Promise.all([kamalDeploy(repo, paths), vercelProjects.get()]);
  const hosting = hostingFacts({
    hosts,
    machines: cfg.machines,
    vercel: vercelHolds(repo, vercel.names),
    kept: projectHosting(cfg, repo),
  });
  const prs = (pulls || []).length;
  return {
    repo,
    name: info.name,
    url: info.html_url,
    description: info.description || "",
    homepage: webUrl(info.homepage) ?? "",
    private: info.private,
    pushed_at: info.pushed_at,
    archived: info.archived,
    hosting,
    issues: info.open_issues_count - prs,
    prs,
    ci: last ? { status: last.status, conclusion: last.conclusion, name: last.name, url: last.html_url } : null,
    stack: await techStack(repo, paths, hosting),
  };
}

const cache = swr<{ at: number; list: any[] }>("projects", 300_000, async () => {
  const list = await Promise.all(projectRepos(config()).map(project));
  return { at: Math.floor(Date.now() / 1000), list };
});

export async function projects(force = false) {
  const cfg = config();
  const chosen = projectRepos(cfg);
  const [{ at, list }, df, mrr] = await Promise.all([
    cache.get({ key: chosen.join(","), force, wait: force }),
    datafast.get(),
    billing(),
  ]);
  const sites = new Map((cfg.services || []).map((x) => [flat(x.name), x]));
  const subs = cfg.subscriptions || [];
  const out = list.map((p) => {
    if (!("name" in p)) return p;
    const site = sites.get(flat(p.name));
    const live = webUrl(site?.url) || p.homepage;
    const host = (live || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return {
      ...p,
      live,
      title: site?.name || p.name.replace(/-/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()),
      stage: projectStage(cfg, p.repo),
      traffic: df.sites[host] || { error: df.error || "not on DataFast" },
      subscriptions: subs.filter((x) => x.project === p.name || x.project === p.repo),
      billing: mrr[p.repo] ?? null,
    };
  });
  const keys = envFile();
  const titles = new Map(out.map((p) => [p.repo, p.title || p.repo]));
  const needed = Object.entries(cfg.billing || {}).flatMap(([repo, accounts]) =>
    accountsOf(accounts).map((b) => {
      const text = JSON.stringify(mrr[repo] || {});
      return {
        repo,
        project: titles.get(repo) ?? repo,
        provider: b.provider,
        key: b.key,
        note: b.note || "",
        present: Boolean(keys[b.key] || process.env[b.key]),
        refused: text.includes(b.key) && text.includes("refused"),
      };
    }),
  );
  const vercel = vercelProjects.peek();
  return {
    at,
    projects: out,
    keys: needed,
    env_path: ENV_PATH,
    vercel_error: vercel && !vercel.names.length ? vercel.error : null,
  };
}

export type Projects = Awaited<ReturnType<typeof projects>>;

export function saveProjects(repos: unknown[]) {
  const cfg = configToWrite();
  const before = cfg.projects;
  const kept = (repo: string) => {
    const entry = before && !Array.isArray(before) ? before[repo] : undefined;
    return entry && typeof entry === "object" ? entry : {};
  };
  const next = {
    ...cfg,
    projects: Object.fromEntries(
      repos.filter((r): r is string => typeof r === "string" && /^[\w.-]+\/[\w.-]+$/.test(r)).map((r) => [r, kept(r)]),
    ),
  };
  writeConfig(next);
  return Object.keys(next.projects);
}

export const allRepos = swr<any[]>("repos", 600_000, async () => {
  const [orgs] = await run(["gh", "api", "user/orgs"], { timeout: 15 });
  const owners: (string | null)[] = [null, ...(orgs || []).map((o: any) => o.login)];
  const lists = await Promise.all(
    owners.map((owner) =>
      run(
        [
          "gh",
          "repo",
          "list",
          ...(owner ? [owner] : []),
          "--limit",
          "300",
          "--json",
          "nameWithOwner,description,isPrivate,isArchived,pushedAt",
        ],
        { timeout: 30 },
      ),
    ),
  );
  return lists
    .flatMap(([d]) => d || [])
    .filter((r: any) => !r.isArchived)
    .sort((a: any, b: any) => (b.pushedAt || "").localeCompare(a.pushedAt || ""));
});

export const publicRepos = async () =>
  (await allRepos.get())
    .filter((repo: any) => repo.isPrivate === false)
    .map((repo: any) => shortRepo(String(repo.nameWithOwner)));
