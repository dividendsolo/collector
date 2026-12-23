import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const RESTART_HOST = "127.0.0.1";
export const ANSWER_TIMEOUT_MS = 30_000;
export const STOP_TIMEOUT_MS = 10_000;
export const KILL_TIMEOUT_MS = 2_000;
export const POLL_MS = 150;

export const serverPort = (env: NodeJS.ProcessEnv = process.env) => Number(env.COLLECTOR_PORT || 4000);

const bunBinary = () => (path.basename(process.execPath).includes("bun") ? process.execPath : "bun");

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, ms)));

const sleepSync = (ms: number) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const lsof = (args: string[]) => spawnSync("lsof", args, { encoding: "utf8", timeout: 5000 });

export function listenerPids(port: number): number[] {
  const r = lsof(["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]);
  if (r.status !== 0 || !r.stdout) return [];
  const pids = r.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map(Number)
    .filter((pid) => Number.isInteger(pid) && pid > 0);
  return [...new Set(pids)];
}

export function processCwd(pid: number): string | null {
  const r = lsof(["-a", "-p", String(pid), "-d", "cwd", "-Fn"]);
  if (r.status !== 0 || !r.stdout) return null;
  const line = r.stdout.split("\n").find((entry) => entry.startsWith("n"));
  if (!line) return null;
  const cwd = line.slice(1);
  try {
    return fs.realpathSync(cwd);
  } catch {
    return path.resolve(cwd);
  }
}

const realDir = (dir: string) => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

export type FoundServer = { pid: number } | { why: string };

export function findServer(port: number, dir: string, expectedPid?: number): FoundServer {
  const pids = listenerPids(port);
  if (!pids.length) return { why: `no server is listening on port ${port}` };
  if (expectedPid && !pids.includes(expectedPid)) {
    return { why: `the server on port ${port} is not process ${expectedPid}` };
  }
  const want = realDir(dir);
  for (const pid of expectedPid ? [expectedPid] : pids) {
    const cwd = processCwd(pid);
    if (cwd && realDir(cwd) === want) return { pid };
  }
  return { why: `the server on port ${port} is not serving ${dir}` };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export function stopServer(pid: number, timeoutMs = STOP_TIMEOUT_MS): { ok: boolean; why: string } {
  try {
    process.kill(pid, "SIGTERM");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ESRCH") return { ok: true, why: "" };
    return { ok: false, why: (e as Error).message };
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!alive(pid)) return { ok: true, why: "" };
    sleepSync(50);
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {}
  const killDeadline = Date.now() + KILL_TIMEOUT_MS;
  while (Date.now() < killDeadline) {
    if (!alive(pid)) return { ok: true, why: "" };
    sleepSync(50);
  }
  return { ok: false, why: `it was still running after ${Math.round((timeoutMs + KILL_TIMEOUT_MS) / 1000)} s` };
}

export async function readVersion(host: string, port: number, timeoutMs = 1000): Promise<string | null> {
  try {
    const r = await fetch(`http://${host}:${port}/api/version`, {
      cache: "no-store",
      signal: AbortSignal.timeout(Math.max(50, timeoutMs)),
    });
    if (!r.ok) return null;
    return (await r.text()).trim();
  } catch {
    return null;
  }
}

export interface LaunchOptions {
  dir: string;
  port: number;
  expectedId: string | null;
  timeoutMs: number;
  host?: string;
  env?: NodeJS.ProcessEnv;
}

export type LaunchResult = { ok: true; child: ChildProcess } | { ok: false; why: string; child: ChildProcess };

export async function launchServer(o: LaunchOptions): Promise<LaunchResult> {
  const host = o.host ?? RESTART_HOST;
  const log = path.join(o.dir, ".next", "collector-restart.log");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const fd = fs.openSync(log, "a");
  const child = spawn(bunBinary(), ["run", "start"], {
    cwd: o.dir,
    env: { ...(o.env ?? process.env), COLLECTOR_PORT: String(o.port) },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  child.unref();
  let exited: string | null = null;
  child.once("exit", (code, signal) => {
    exited = signal ? `signal ${signal}` : `code ${code}`;
  });
  const deadline = Date.now() + o.timeoutMs;
  let seen: string | null = null;
  while (Date.now() < deadline) {
    if (exited) return { ok: false, why: `it exited (${exited}) before it answered`, child };
    const left = deadline - Date.now();
    const answer = await readVersion(host, o.port, Math.min(1000, Math.max(100, left)));
    if (answer !== null) {
      seen = answer;
      if (o.expectedId === null || answer === o.expectedId) return { ok: true, child };
    }
    await wait(Math.min(POLL_MS, Math.max(0, deadline - Date.now())));
  }
  if (exited) return { ok: false, why: `it exited (${exited}) before it answered`, child };
  const detail = seen !== null && o.expectedId !== null ? ` (it answered with ${seen}, not ${o.expectedId})` : "";
  return {
    ok: false,
    why: `it gave no answer on http://${host}:${o.port} in ${Math.round(o.timeoutMs / 1000)} s${detail}`,
    child,
  };
}

export async function endChild(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 10; i++) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await wait(50);
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {}
}
