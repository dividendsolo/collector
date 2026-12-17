import { flat, hostingLabel, hostingWords } from "../hosting";
import { swr } from "./cache";
import { onHostBin } from "./host";
import { runText } from "./run";

const VERCEL_ARGS = ["vercel", "project", "ls", "-F", "json"];

export interface VercelRead {
  at: number;
  names: string[];
  error: string | null;
}

const KAMAL_CONFIG = /(^|\/)config\/deploy\.yml$/;

export const deployConfig = (paths: string[]): string | null =>
  paths.filter((p) => KAMAL_CONFIG.test(p)).sort()[0] ?? null;

export function kamalHosts(text: string): string[] {
  const out: string[] = [];
  let servers = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trimEnd();
    if (!line.trim()) continue;
    if (/^servers:\s*$/.test(line)) {
      servers = true;
      continue;
    }
    if (!servers) continue;
    if (/^\S/.test(line)) break;
    const item = /^\s*-\s*(\S+)\s*$/.exec(line);
    if (item) out.push(item[1].replace(/^["']|["']$/g, ""));
  }
  return [...new Set(out)];
}

export const kamalHost = (hosts: string[], machines: { name: string }[] = []) =>
  hosts.map((h) => machines.find((m) => m.name === h.split(".")[0])?.name ?? h).join(", ");

export function parseVercel(stdout: string): string[] {
  const at = stdout.indexOf("{");
  if (at < 0) return [];
  let data: unknown;
  try {
    data = JSON.parse(stdout.slice(at));
  } catch {
    return [];
  }
  const list = (data as { projects?: unknown }).projects;
  if (!Array.isArray(list)) return [];
  return list.map((p) => (p as { name?: unknown })?.name).filter((n): n is string => typeof n === "string");
}

export const vercelHolds = (repo: string, names: string[]) =>
  names.some((n) => flat(n) === flat(repo.split("/").pop() as string));

export const vercelCommand = () => onHostBin(VERCEL_ARGS);

export const vercelProjects = swr<VercelRead>("vercel-projects", 300_000, async () => {
  const r = await runText(vercelCommand(), { timeout: 30, attempts: 1 });
  return { at: Date.now(), names: r.ok ? parseVercel(r.stdout) : [], error: r.ok ? null : r.error };
});

export function hostingFacts(o: {
  hosts: string[];
  machines?: { name: string }[];
  vercel?: boolean;
  kept?: string | null;
}): string | null {
  return hostingWords([
    o.hosts.length ? `Kamal on ${kamalHost(o.hosts, o.machines)}` : null,
    o.vercel ? "Vercel" : null,
    hostingLabel(o.kept),
  ]);
}
