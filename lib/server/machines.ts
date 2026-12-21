import { type GithubRefusal, recentRefusal, refusalKind, retryAfterSeconds } from "../github-limit";
import type { MachineRead, MachineRecord } from "../snapshot";
import { swr } from "./cache";
import { type Config, config, type Machine, type Watch } from "./config";
import { ghApi, ghCli, githubOff } from "./gh";
import { hostSsh, overSsh, shellQuote } from "./host";
import { type JogUsage, jogUsage } from "./jog";
import { withHostNames } from "./names";
import { COLLECT } from "./paths";
import { pythonPayload } from "./payload";
import { run } from "./run";
import { once } from "./store";

const REMOTE_KEYS = [
  "launchd_prefixes",
  "ok_exits",
  "work_script",
  "watch",
  "verify_label",
  "repos_dir",
  "foreman_dir",
  "waiting_profile",
  "hermes",
  "crew",
  "scheduled",
] as const;

export function pythonOver(machine: Machine, script: string, args: string[]): { cmd: string[]; input?: string } {
  const target = machine.ssh || hostSsh();
  if (!target) return { cmd: ["python3", script, ...args] };
  return {
    cmd: overSsh(target, !machine.ssh, ["python3", "-", ...args.map(shellQuote)]),
    input: pythonPayload(script),
  };
}

export function watchFor(watch: unknown, machine: string, here: string): Watch[] {
  if (watch == null) return [];
  if (!Array.isArray(watch)) return machine === here ? (watch as Watch[]) : [];
  return watch.filter((w) => ((w && typeof w === "object" && w.machine) || here) === machine);
}

export function remoteConfig(machine: Machine, cfg: Partial<Config>): Record<string, unknown> {
  const picked = Object.fromEntries(REMOTE_KEYS.filter((k) => k in cfg).map((k) => [k, cfg[k]]));
  return !machine.ssh && hostSsh() ? { ...picked, containers: true } : picked;
}

export async function collect(machine: Machine, cfg: Config, read: string[] = []) {
  const remote = JSON.stringify(remoteConfig(machine, cfg));
  const { cmd, input } = pythonOver(machine, COLLECT, [remote, ...read]);
  return run(cmd, input ? { input } : {});
}

export interface GithubLimit {
  error?: string | null;
  graphql?: { used: number; limit: number; reset: number };
  core?: { used: number; limit: number; reset: number };
  actions?: ActionsUsage;
  refusal?: GithubRefusal | null;
}

export interface ActionsUsage {
  error?: string | null;
  used?: number;
  billed?: number;
  limit?: number;
  reset?: number;
}

export interface UsageSummary {
  usageItems?: UsageItem[];
}

export interface UsageItem {
  product?: string;
  sku?: string;
  unitType?: string;
  grossQuantity?: number;
  netAmount?: number;
}

export function actionsBilled(sum: UsageSummary | null | undefined): number {
  const net = (sum?.usageItems ?? [])
    .filter((x) => String(x.product ?? "").toLowerCase() === "actions")
    .reduce((t, x) => t + (x.netAmount || 0), 0);
  return Math.round(net * 100) / 100;
}

const PLAN_MINUTES: Record<string, number> = { free: 2000, pro: 3000, team: 3000, enterprise: 50000 };

interface User {
  login: string;
  plan?: { name?: string };
}

interface RateResource {
  used: number;
  limit: number;
  reset: number;
}

interface RateLimitResponse {
  resources: Record<string, RateResource>;
}

const actionsUsage = swr<ActionsUsage>("actions-usage", 5 * 60_000, async () => {
  const user = await ghApi<User>("user", { timeout: 10 });
  if (!user.ok) return { error: user.error };
  const sum = await ghApi<UsageSummary>(`users/${user.data.login}/settings/billing/usage/summary`, {
    timeout: 15,
  });
  if (!sum.ok) return { error: sum.error };
  const used = (sum.data.usageItems ?? [])
    .filter((x) => x.product === "Actions" && x.unitType === "minutes")
    .reduce((t, x) => t + (x.grossQuantity || 0), 0);
  const now = new Date();
  return {
    used: Math.round(used),
    billed: actionsBilled(sum.data),
    limit: config().actions_minutes ?? PLAN_MINUTES[user.data.plan?.name ?? ""] ?? 2000,
    reset: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) / 1000,
  };
});

export async function probeRefusal(): Promise<GithubRefusal | null> {
  const at = Math.floor(Date.now() / 1000);
  const r = await ghCli(["api", "graphql", "--include", "-f", "query={ viewer { login } }"], {
    timeout: 10,
    attempts: 1,
  });
  if (r.ok || r.kind !== "rate-limited") return null;
  const text = `${r.output ?? ""}\n${r.error}`;
  const rate = await ghApi<{ resources?: { graphql?: { remaining?: number } } }>("rate_limit", {
    timeout: 10,
  });
  const remaining = (rate.ok ? rate.data.resources?.graphql?.remaining : null) ?? null;
  return { at, limit: refusalKind(text, remaining), retryAfter: retryAfterSeconds(text) };
}

const lastRefusal = once<{ value: GithubRefusal | null }>("github-refusal", () => ({ value: null }));

const graphqlProbe = swr<GithubRefusal | null>("graphql-probe", 60_000, async () => {
  const refused = await probeRefusal();
  if (refused) lastRefusal.value = refused;
  return lastRefusal.value;
});

export async function githubLimit(): Promise<GithubLimit> {
  if (githubOff()) return {};
  const [rate, probed] = await Promise.all([
    ghApi<RateLimitResponse>("rate_limit", { timeout: 10 }),
    graphqlProbe.get().catch(() => null),
  ]);
  const data = rate.ok ? rate.data : null;
  const refusal = recentRefusal(probed, Math.floor(Date.now() / 1000), data?.resources.graphql?.reset);
  if (!data) return { error: rate.error, refusal };
  const r = data.resources;
  const pick = (k: string) => ({ used: r[k].used, limit: r[k].limit, reset: r[k].reset });
  const actions = await actionsUsage.get().catch((e) => ({ error: String(e) }));
  return { graphql: pick("graphql"), core: pick("core"), actions, refusal };
}

export interface Snapshot {
  at: number;
  machines: MachineRecord[];
  github: GithubLimit;
  jog: JogUsage;
}

export const READ_SECONDS = 10;

export function mergeMachines(prev: MachineRecord[] | undefined, next: MachineRead[], at: number): MachineRecord[] {
  return next.map((m): MachineRecord => {
    if (m.error === null) return { ...m, read_at: at, stale: false };
    const last = prev?.find((p) => p.name === m.name && p.read_at !== null);
    return last ? { ...last, error: m.error, stale: true } : { ...m, read_at: null, stale: true };
  });
}

export const snapshot = swr<Snapshot>("snapshot", READ_SECONDS * 1000, async (): Promise<Snapshot> => {
  const cfg = config();
  const targets = cfg.machines?.length ? cfg.machines : [{ name: "this machine" }];
  const here = targets.find((t) => !t.ssh)?.name ?? targets[0].name;
  const [limit, jog, ...results] = await Promise.all([
    githubLimit(),
    jogUsage(),
    ...targets.map((t) => collect(t, { ...cfg, watch: watchFor(cfg.watch, t.name, here) })),
  ]);
  const read = targets.map((t, i) => ({ ...(results[i][0] || {}), name: t.name, local: !t.ssh, error: results[i][1] }));
  const at = Math.floor(Date.now() / 1000);
  const named = await withHostNames(read);
  return { at, machines: mergeMachines(snapshot.peek()?.machines, named, at), github: limit, jog };
});
