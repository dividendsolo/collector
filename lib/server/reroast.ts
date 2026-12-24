import { periodBuckets } from "../history";
import { type Config, config, type Service } from "./config";
import { type DeployRow, readDeployRows } from "./deploys";
import {
  type FullRoasts,
  type RoastTry,
  readFullRoasts,
  readRoastTries,
  roastKey,
  roastSites,
  runFullRoast,
} from "./full-roast";
import { snapshot } from "./machines";

export const REROAST_INTERVAL_MS = 15 * 60_000;
export const TRY_AGAIN_MS = 24 * 60 * 60_000;

const say = (line: string) => console.log(`[reroast] ${line}`);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const bare = (repo: string) => repo.split("/").pop() || repo;

const repoMatches = (wanted: string, repo: string) =>
  wanted.includes("/")
    ? norm(wanted) === norm(repo) || (!repo.includes("/") && norm(bare(wanted)) === norm(repo))
    : norm(wanted) === norm(bare(repo));

const serviceMatches = (service: Service, repo: string) =>
  service.repo ? repoMatches(service.repo, repo) : norm(service.name) === norm(bare(repo));

export function dueRoasts(
  services: Service[],
  deploys: DeployRow[],
  roasts: FullRoasts,
  tries: Record<string, RoastTry> = {},
  now = Date.now(),
): Service[] {
  return services.filter((service) => {
    const tried = tries[service.url];
    if (tried && now - tried.at < TRY_AGAIN_MS) return false;
    let latest = Number.NEGATIVE_INFINITY;
    for (const d of deploys) {
      if (!serviceMatches(service, d.repo)) continue;
      const at = Date.parse(d.at);
      if (Number.isFinite(at) && at > latest) latest = at;
    }
    if (!Number.isFinite(latest)) return false;
    const roast = roasts[service.url];
    return !roast || latest > roast.at;
  });
}

export async function runDueRoasts(due: Service[]): Promise<void> {
  if (!due.length) return;
  const key = roastKey();
  if (!key) return;
  const cfg = config();
  for (const service of due) {
    try {
      await runFullRoast(cfg, service.url, key);
      say(`${service.name} ${service.url}: done`);
    } catch (e) {
      say(`${service.name} ${service.url} failed: ${(e as Error).message}`);
    }
  }
}

const candidateRepos = (cfg: Config, services: Service[]): string[] => {
  const projects = Array.isArray(cfg.projects) ? cfg.projects : Object.keys(cfg.projects || {});
  return [
    ...new Set([
      ...projects.filter((r): r is string => typeof r === "string" && Boolean(r)),
      ...(cfg.github_repos || []).map((r) => r.repo),
      ...services.map((s) => s.repo).filter((r): r is string => Boolean(r)),
    ]),
  ];
};

let running = false;

export async function reroastPass(): Promise<void> {
  if (running || !roastKey()) return;
  running = true;
  try {
    const cfg = config();
    const services = roastSites(cfg);
    if (!services.length) return;
    const repos = candidateRepos(cfg, services);
    const machine = ((await snapshot.get()).machines || []).flatMap((m: any) => m.pull_deploys || []);
    const start = periodBuckets("months", new Date())[0].from;
    const deploys = await readDeployRows(repos, machine, start);
    const due = dueRoasts(services, deploys, readFullRoasts(), readRoastTries());
    await runDueRoasts(due);
  } finally {
    running = false;
  }
}

export function startReroast(): void {
  const loop = () => {
    setTimeout(async () => {
      try {
        await reroastPass();
      } catch (e) {
        say(`pass failed: ${(e as Error).message}`);
      }
      loop();
    }, REROAST_INTERVAL_MS);
  };
  void reroastPass()
    .catch((e) => say(`pass failed: ${(e as Error).message}`))
    .then(loop);
}
