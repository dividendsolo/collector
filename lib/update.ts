import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { servingJob } from "./launchd-job";
import { lastLine, readStamp, runGitAsync, SERVED, STAGING, short } from "./rebuild";
import { ROOT, STATE_DIR } from "./server/paths";
import { once } from "./server/store";

export const BUILD_FILE = "BUILD_ID";

export interface Side {
  id: string | null;
  commit: string | null;
}

function readId(build: string): string | null {
  try {
    return fs.readFileSync(path.join(build, BUILD_FILE), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export function readSide(dir: string, folder = SERVED): Side {
  return { id: readId(path.join(dir, folder)), commit: readStamp(dir, folder)?.commit ?? null };
}

const BOOT_KEY = "__collector:running-build";

function boot(): { side: Side | null } {
  return once(BOOT_KEY, () => ({ side: null as Side | null }));
}

export function rememberServed(side: Side): void {
  boot().side = side;
}

export function servedSide(dir = ROOT): Side {
  const served = boot().side;
  return served?.id ? served : readSide(dir, SERVED);
}

export function stagedSide(dir = ROOT): Side | null {
  const side = readSide(dir, STAGING);
  return side.id ? side : null;
}

export function pendingCommit(dir = ROOT): string | null {
  return stagedSide(dir)?.commit ?? readSide(dir, SERVED).commit;
}

export const restartCommand = (label = process.env.COLLECTOR_LABEL || "com.example.collector") =>
  `launchctl kickstart -k gui/${process.getuid ? process.getuid() : ""}/${label}`;

export const NOTICE_TTL_MS = 10 * 60_000;

export const RUN_STALE_MS = 30 * 60_000;

export interface Notice {
  available: boolean;
  served: string | null;
  latest: string | null;
  why: string;
}

export const FETCH_TIMEOUT_MS = 15_000;

interface Remote {
  at: number;
  latest: string | null;
  why: string;
  reading: Promise<void> | null;
}

const remote = (dir: string): Remote =>
  once(`update-remote:${dir}`, () => ({ at: 0, latest: null, why: "", reading: null }) as Remote);

async function readRemote(dir: string, cache: Remote, timeoutMs: number): Promise<void> {
  const fetched = await runGitAsync(dir, ["fetch", "--quiet", "origin", "main"], timeoutMs);
  const main = await runGitAsync(dir, ["rev-parse", "origin/main"], timeoutMs);
  cache.at = Date.now();
  if (main.ok && main.out) cache.latest = main.out;
  cache.why = !fetched.ok
    ? `could not read ${short(cache.latest ?? "")} or newer from origin (${lastLine(fetched.err)})`
    : main.ok && main.out
      ? ""
      : `${dir} has no origin/main to compare a build with`;
}

async function latestOnMain(dir: string, fresh: boolean, timeoutMs: number): Promise<Remote> {
  const cache = remote(dir);
  if (!fresh && cache.at > 0 && Date.now() - cache.at < NOTICE_TTL_MS) return cache;
  cache.reading ??= readRemote(dir, cache, timeoutMs).finally(() => {
    cache.reading = null;
  });
  await cache.reading;
  return cache;
}

export interface NoticeOptions {
  fresh?: boolean;
  timeoutMs?: number;
}

export async function updateNotice(
  dir = ROOT,
  { fresh = false, timeoutMs = FETCH_TIMEOUT_MS }: NoticeOptions = {},
): Promise<Notice> {
  const served = servedSide(dir).commit;
  const { latest, why } = await latestOnMain(dir, fresh, timeoutMs);
  if (!served) return { available: false, served: null, latest, why: "the build in service records no commit" };
  if (!latest) return { available: false, served, latest: null, why };
  if (latest === served)
    return { available: false, served, latest, why: `the build in service is ${short(served)}, the newest version` };
  if (!(await runGitAsync(dir, ["merge-base", "--is-ancestor", served, latest], timeoutMs)).ok)
    return {
      available: false,
      served,
      latest,
      why: `${short(latest)} is not a newer version of the build in service (${short(served)})`,
    };
  return {
    available: true,
    served,
    latest,
    why: `${short(latest)} is newer than the build in service (${short(served)})`,
  };
}

export type RunPhase = "updating" | "failed" | "restarted" | "current" | "ready";

export interface UpdateRun {
  phase: RunPhase;
  why: string;
  at: string;
}

export const updateRunPath = (state = STATE_DIR) => path.join(state, "update.json");

export function readRunFile(file: string): UpdateRun | null {
  let parsed: Partial<UpdateRun>;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<UpdateRun>;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.phase !== "string" || typeof parsed.at !== "string") return null;
  return { phase: parsed.phase as RunPhase, why: typeof parsed.why === "string" ? parsed.why : "", at: parsed.at };
}

export function readUpdateRun(state = STATE_DIR): UpdateRun | null {
  return readRunFile(updateRunPath(state));
}

export function updateRunning(run: UpdateRun | null, now = Date.now()): boolean {
  if (run?.phase !== "updating") return false;
  const at = Date.parse(run.at);
  return !Number.isNaN(at) && now - at < RUN_STALE_MS;
}

export function writeUpdateRun(file: string, phase: RunPhase, why: string, at = new Date()): UpdateRun {
  const run: UpdateRun = { phase, why, at: at.toISOString() };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, `${JSON.stringify(run)}\n`);
  fs.renameSync(tmp, file);
  return run;
}

const bunBinary = () => (path.basename(process.execPath).includes("bun") ? process.execPath : "bun");

export type UpdateMode = "launchd" | "self" | "none";

export const canRestartSelf = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.NODE_ENV === "production" && !env.__NEXT_PRIVATE_STANDALONE_CONFIG;

export function updateMode(job: () => string | null = servingJob, env: NodeJS.ProcessEnv = process.env): UpdateMode {
  if (job()) return "launchd";
  return canRestartSelf(env) ? "self" : "none";
}

export const serverPort = (env: NodeJS.ProcessEnv = process.env) => Number(env.COLLECTOR_PORT || 4000);

export interface StartOptions {
  dir?: string;
  state?: string;
  restart?: string;
  job?: () => string | null;
  self?: boolean;
  servePid?: number;
  port?: number;
  host?: string;
}

export async function startUpdate({
  dir = ROOT,
  state = STATE_DIR,
  restart,
  job = servingJob,
  self,
  servePid,
  port,
  host,
}: StartOptions = {}): Promise<{
  ok: boolean;
  why: string;
}> {
  const notice = await updateNotice(dir, { fresh: true });
  if (!notice.available) return { ok: false, why: notice.why };
  if (updateRunning(readUpdateRun(state))) return { ok: false, why: "an update is already running" };
  const file = updateRunPath(state);
  writeUpdateRun(file, "updating", "an update started");
  const args = [path.join(ROOT, "scripts", "rebuild-if-stale.ts"), "--dir", dir, "--now", "--status", file];
  if (notice.served) args.push("--running", notice.served);
  const label = restart ? null : job();
  if (restart) args.push("--restart", restart);
  else if (label) args.push("--label", label);
  else if (self ?? canRestartSelf()) {
    args.push("--self", "--serve-pid", String(servePid ?? process.pid), "--port", String(port ?? serverPort()));
    if (host) args.push("--host", host);
  } else args.push("--by-hand");
  try {
    spawn(bunBinary(), args, { cwd: dir, detached: true, stdio: "ignore" }).unref();
  } catch (e) {
    const why = `could not start the update (${(e as Error).message})`;
    writeUpdateRun(file, "failed", why);
    return { ok: false, why };
  }
  return { ok: true, why: notice.why };
}

export interface UpdateView extends Notice {
  run: UpdateRun | null;
  running: boolean;
  ready: boolean;
  restartable: boolean;
}

export interface ViewOptions extends NoticeOptions {
  mode?: UpdateMode;
  job?: () => string | null;
}

export async function updateView(dir = ROOT, state = STATE_DIR, options: ViewOptions = {}): Promise<UpdateView> {
  const run = readUpdateRun(state);
  const notice = await updateNotice(dir, options);
  const ready = notice.available && run?.phase === "ready" && pendingCommit(dir) === notice.latest;
  const mode = options.mode ?? updateMode(options.job ?? servingJob);
  return { ...notice, run, running: updateRunning(run), ready, restartable: mode !== "none" };
}
