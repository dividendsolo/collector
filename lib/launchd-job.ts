import { spawnSync } from "node:child_process";

const ask = (command: string, ...args: string[]): string => {
  const r = spawnSync(command, args, { encoding: "utf8", timeout: 5000 });
  return r.status === 0 ? r.stdout || "" : "";
};

export type Ask = typeof ask;

const LEVELS_UP = 2;

export function servingJob(env: NodeJS.ProcessEnv = process.env, pid = process.pid, run: Ask = ask): string | null {
  if (env.COLLECTOR_LABEL) return env.COLLECTOR_LABEL;
  const label = env.XPC_SERVICE_NAME || "";
  if (!label || label === "0" || label.startsWith("application.")) return null;
  const job = Number(/"PID"\s*=\s*(\d+)/.exec(run("launchctl", "list", label))?.[1] ?? 0);
  if (!job) return null;
  let at = pid;
  for (let level = 0; level <= LEVELS_UP; level++) {
    if (at === job) return label;
    at = Number(run("ps", "-o", "ppid=", "-p", String(at)).trim());
    if (!at || at === 1) return null;
  }
  return null;
}
