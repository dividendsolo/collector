export const GITHUB_LOW = 500;
export const AI_LOW_PERCENT = 10;
export const AI_LOW_USD = 5;

export interface FindingPort {
  proto: string;
  port: number;
  reach?: string | null;
}

export interface FindingNet {
  sockets?: FindingPort[] | null;
  ssh?: { source: string | null; passwordauthentication?: boolean | null; permitrootlogin?: boolean | null } | null;
}

export interface FindingGithubLimit {
  used: number;
  limit: number;
  reset: number;
}

export interface FindingGithub {
  error?: string | null;
  core?: FindingGithubLimit;
  graphql?: FindingGithubLimit;
}

export interface FindingAiWindow {
  label: string;
  used: number;
  resets: string | null;
  limit?: boolean;
  low?: boolean;
  left?: string;
}

export interface FindingAiPlan {
  provider: string;
  low?: boolean;
  out?: boolean;
  left?: string | null;
  windows?: FindingAiWindow[];
  link?: string;
  waits?: boolean;
}

export interface PortsFinding {
  key: string;
  kind: "ports";
  machine: string;
  ports: string[];
  count: number;
}

export interface SshFinding {
  key: string;
  kind: "ssh";
  machine: string;
  flags: ("passwordauthentication" | "permitrootlogin")[];
}

export interface GithubLimitFinding {
  key: string;
  kind: "github";
  name: "core" | "graphql";
  left: number;
  low: boolean;
  out: boolean;
  limit: number;
  reset: number;
}

export interface AiPlanFinding {
  key: string;
  kind: "ai";
  provider: string;
  low: boolean;
  out: boolean;
  left: string | null;
  windows: FindingAiWindow[];
  link?: string;
  waits: boolean;
}

export const isInternet = (s: { reach?: string | null } | null | undefined): boolean => s?.reach === "internet";

export function portsFinding(machine: string, net: FindingNet | null | undefined): PortsFinding | null {
  const seen = new Set<string>();
  for (const s of net?.sockets || []) if (isInternet(s)) seen.add(`${s.proto} ${s.port}`);
  const ports = [...seen].sort();
  if (!ports.length) return null;
  return { key: `ports:${machine}`, kind: "ports", machine, ports, count: ports.length };
}

export function sshFinding(machine: string, net: FindingNet | null | undefined): SshFinding | null {
  const ssh = net?.ssh;
  if (ssh?.source !== "sshd -T") return null;
  const flags: SshFinding["flags"] = [];
  if (ssh.passwordauthentication) flags.push("passwordauthentication");
  if (ssh.permitrootlogin) flags.push("permitrootlogin");
  return { key: `ssh:${machine}`, kind: "ssh", machine, flags };
}

export function githubLimitFindings(github: FindingGithub | null | undefined): GithubLimitFinding[] {
  if (!github || github.error) return [];
  const out: GithubLimitFinding[] = [];
  for (const name of ["core", "graphql"] as const) {
    const l = github[name];
    if (!l) continue;
    const left = Math.max(0, l.limit - l.used);
    out.push({
      key: `github:${name}`,
      kind: "github",
      name,
      left,
      low: left < GITHUB_LOW,
      out: left === 0,
      limit: l.limit,
      reset: l.reset,
    });
  }
  return out;
}

export function aiPlanFindings(ai: FindingAiPlan[] | null | undefined): AiPlanFinding[] {
  return (ai || []).map((a) => ({
    key: `ai:${a.provider}`,
    kind: "ai",
    provider: a.provider,
    low: !!a.low,
    out: !!a.out,
    left: a.left ?? null,
    windows: a.windows || [],
    ...(a.link ? { link: a.link } : {}),
    waits: !!a.waits,
  }));
}
