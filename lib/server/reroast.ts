import { periodBuckets } from "../history";
import { type Config, config, type Service } from "./config";
import { type DeployRow, readDeployRows } from "./deploys";
import { hermesEnv, secret } from "./env";
import {
  type FullRoasts,
  fullPrompt,
  PROMPT_FILE,
  PROMPT_REPO_ENV,
  readFullRoasts,
  roastSites,
  runFullRoast,
} from "./full-roast";
import { snapshot } from "./machines";

export const REROAST_INTERVAL_MS = 15 * 60_000;

const say = (line: string) => console.log(`[reroast] ${line}`);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const bare = (repo: string) => repo.split("/").pop() || repo;

const repoMatches = (wanted: string, repo: string) =>
  wanted.includes("/")
    ? norm(wanted) === norm(repo) || (!repo.includes("/") && norm(bare(wanted)) === norm(repo))
    : norm(wanted) === norm(bare(repo));

const serviceMatches = (service: Service, repo: string) =>
  service.repo ? repoMatches(service.repo, repo) : norm(service.name) === norm(bare(repo));

export function dueRoasts(services: Service[], deploys: DeployRow[], roasts: FullRoasts): Service[] {
  return services.filter((service) => {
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
  const key = secret("ANTHROPIC_API_KEY") || hermesEnv().ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || "";
  if (!key) {
    say("no ANTHROPIC_API_KEY in this checkout's .env or in ~/.hermes/.env");
    return;
  }
  const repo = secret(PROMPT_REPO_ENV) || hermesEnv()[PROMPT_REPO_ENV] || process.env[PROMPT_REPO_ENV] || "";
  if (!repo && !process.env.COLLECTOR_FULL_PROMPT) {
    say(
      `nothing names ${PROMPT_FILE}: set ${PROMPT_REPO_ENV} in this checkout's .env or in ~/.hermes/.env, or COLLECTOR_FULL_PROMPT`,
    );
    return;
  }
  let system: string;
  try {
    system = await fullPrompt(repo);
  } catch (e) {
    say(`prompt failed: ${(e as Error).message}`);
    return;
  }
  const cfg = config();
  for (const service of due) {
    try {
      const { usage } = await runFullRoast(cfg, service.url, key, system);
      say(`${service.name} ${service.url}: ${usage?.input_tokens ?? "?"} in, ${usage?.output_tokens ?? "?"} out`);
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
  if (running) return;
  running = true;
  try {
    const cfg = config();
    const services = roastSites(cfg);
    if (!services.length) return;
    const repos = candidateRepos(cfg, services);
    const machine = ((await snapshot.get()).machines || []).flatMap((m: any) => m.pull_deploys || []);
    const start = periodBuckets("months", new Date())[0].from;
    const deploys = await readDeployRows(repos, machine, start);
    const due = dueRoasts(services, deploys, readFullRoasts());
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
