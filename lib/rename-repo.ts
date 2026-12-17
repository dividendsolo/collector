import type { AnalyticsSource, Config, GithubRepo, ProjectEntry, RepoRename, Subscription } from "./server/config";
import { repoRenameOf } from "./server/config";

export interface RenameResult {
  cfg: Config;
  changed: string[];
  problem: string | null;
}

const object = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function renamedRepo(cfg: Config): RenameResult {
  const rename = repoRenameOf(cfg);
  if (!rename) return { cfg, changed: [], problem: null };
  const next = structuredClone(cfg);
  const changed: string[] = [];
  const swap = (at: string, value: string) => {
    if (value !== rename.from) return value;
    changed.push(at);
    return rename.to;
  };

  const projects = next.projects;
  if (Array.isArray(projects)) next.projects = projects.map((repo, i) => swap(`projects[${i}]`, repo));
  if (object(projects)) {
    const map = next.projects as Record<string, ProjectEntry>;
    if (rename.from in map) {
      if (rename.to in map) return { cfg, changed: [], problem: `projects holds ${rename.from} and ${rename.to}` };
      next.projects = Object.fromEntries(
        Object.entries(map).map(([repo, entry]) => [repo === rename.from ? rename.to : repo, entry]),
      );
      changed.push(`projects["${rename.from}"]`);
    }
  }

  if (next.board?.label_repos)
    next.board.label_repos = next.board.label_repos.map((repo) => swap("board.label_repos", repo));

  if (next.github_repos) {
    next.github_repos = next.github_repos.map(
      (row: GithubRepo, i: number): GithubRepo => ({ ...row, repo: swap(`github_repos[${i}].repo`, row.repo) }),
    );
  }

  if (next.subscriptions) {
    next.subscriptions = next.subscriptions.map(
      (row: Subscription, i: number): Subscription =>
        row.project === undefined ? row : { ...row, project: swap(`subscriptions[${i}].project`, row.project) },
    );
  }

  for (const [i, source] of (next.analytics ?? []).entries()) {
    if (!source.repos) continue;
    const repos: Record<string, string> = {};
    for (const [site, repo] of Object.entries(source.repos)) repos[site] = swap(`analytics[${i}].repos.${site}`, repo);
    (next.analytics as AnalyticsSource[])[i] = { ...source, repos };
  }

  return { cfg: next, changed, problem: null };
}

export interface StagesRenameResult {
  stages: Record<string, unknown>;
  changed: boolean;
  problem: string | null;
}

export function renamedStages(stages: Record<string, unknown>, rename: RepoRename | null): StagesRenameResult {
  if (!rename) return { stages, changed: false, problem: null };
  if (!(rename.from in stages)) return { stages, changed: false, problem: null };
  if (rename.to in stages) return { stages, changed: false, problem: `holds ${rename.from} and ${rename.to}` };
  const next = Object.fromEntries(
    Object.entries(stages).map(([repo, stage]) => [repo === rename.from ? rename.to : repo, stage]),
  );
  return { stages: next, changed: true, problem: null };
}
