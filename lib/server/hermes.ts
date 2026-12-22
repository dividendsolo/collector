import { runText } from "./run";

export const GATEWAY_LABEL = "ai.hermes.gateway";

const RUNTIME_JOB = ".hermes.runtime.";

const RUNTIME_GATEWAY = /-m hermes_cli\.main(?: --profile default)? gateway run\b/;

export const TICKER_STALE_S = 600;

export const GATEWAY_SETTLE_S = 15 * 60;

export const GATEWAY_START_S = 10 * 60;

export const kickstartArgs = (uid = process.getuid?.() ?? 0, label = GATEWAY_LABEL) => [
  "/bin/launchctl",
  "kickstart",
  "-k",
  `gui/${uid}/${label}`,
];

export function parsePid(out: string, code: number): string | null {
  if (code !== 0) return null;
  return out.match(/"PID"\s*=\s*(\d+)\s*;/)?.[1] ?? "";
}

export const pidFromRun = (r: { ok: boolean; stdout: string; error: string | null }) =>
  parsePid(r.stdout, r.ok ? 0 : 1);

export async function gatewayPid(label = GATEWAY_LABEL): Promise<string | null> {
  return pidFromRun(await runText(["/bin/launchctl", "list", label], { timeout: 5 }));
}

export async function gatewayLabel(uid = process.getuid?.() ?? 0, run = runText): Promise<string> {
  const listed = await run(["/bin/launchctl", "list"], { timeout: 5 });
  const jobs = listed.stdout.split("\n").map((line) => {
    const [pid, , label = ""] = line.split("\t");
    return { up: /^\d+$/.test(pid), label: label.trim() };
  });
  if (jobs.some((j) => j.label === GATEWAY_LABEL && j.up)) return GATEWAY_LABEL;
  let stopped: string | undefined;
  for (const { up, label } of jobs) {
    if (!label.includes(RUNTIME_JOB)) continue;
    const job = await run(["/bin/launchctl", "print", `gui/${uid}/${label}`], { timeout: 5 });
    if (!RUNTIME_GATEWAY.test(job.stdout)) continue;
    if (up) return label;
    stopped ??= label;
  }
  return stopped ?? GATEWAY_LABEL;
}

export interface GatewayStart {
  ok: boolean;
  state: string | null;
  pid?: string;
  why?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitPid(read: () => Promise<string | null>, waitMs: number): Promise<string | null> {
  const until = Date.now() + waitMs;
  let pid = await read();
  while (!pid && Date.now() < until) {
    await sleep(250);
    pid = await read();
  }
  return pid;
}

export async function startGateway({
  uid = process.getuid?.() ?? 0,
  run = runText,
  read = gatewayPid,
  waitMs = 5000,
}: {
  uid?: number;
  run?: typeof runText;
  read?: (label: string) => Promise<string | null>;
  waitMs?: number;
} = {}): Promise<GatewayStart> {
  const label = await gatewayLabel(uid, run);
  const kick = await run(kickstartArgs(uid, label), { timeout: 20 });
  const pid = await waitPid(() => read(label), waitMs);
  if (pid) return { ok: true, state: "running", pid };
  const tail = kick.error ? ` (${kick.error})` : "";
  if (pid === null) return { ok: false, state: null, why: `launchd has no ${label} job on this machine${tail}` };
  return { ok: false, state: "stopped", why: kick.error || `${label} is not running after the kickstart` };
}
