import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { backoffDelay } from "./server/retry";

export interface GitResult {
  ok: boolean;
  out: string;
  err: string;
}

export const GIT_TIMEOUT_MS = 60_000;

export function runGit(dir: string, ...args: string[]): GitResult {
  const r = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: GIT_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  const err = (r.stderr || "").trim() || (r.error ? r.error.message : "");
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err };
}

export function runGitAsync(dir: string, args: string[], timeoutMs = GIT_TIMEOUT_MS): Promise<GitResult> {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let settled = false;
    const child = spawn("git", ["-C", dir, ...args], {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    const finish = (r: GitResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {}
      finish({ ok: false, out: "", err: `git ${args[0]} gave no answer in ${Math.round(timeoutMs / 1000)} s` });
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      out += d;
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => {
      err += d;
    });
    child.on("error", (e) => finish({ ok: false, out: "", err: e.message }));
    child.on("close", (code) => finish({ ok: code === 0, out: out.trim(), err: err.trim() }));
  });
}

export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export const FETCH_ATTEMPTS = 3;

export function fetchOrigin(dir: string, attempts = FETCH_ATTEMPTS): GitResult {
  let last: GitResult = { ok: false, out: "", err: "no fetch made" };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    last = runGit(dir, "fetch", "--quiet", "origin", "main");
    if (last.ok) return last;
    if (attempt < attempts) sleepSync(backoffDelay(attempt + 1, { baseDelayMs: 500, maxDelayMs: 4000 }));
  }
  return last;
}

export const lastLine = (text: string) =>
  (text || "")
    .split("\n")
    .filter((l) => l.trim())
    .slice(-1)[0] || "";

export const short = (commit: string) => commit.slice(0, 7);

export function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  const next = argv[i + 1];
  return i >= 0 && next && !next.startsWith("--") ? next : undefined;
}

export interface BuildStamp {
  commit: string;
  built_at: string;
}

export const SERVED = ".next";

export const STAGING = ".next-rebuild";

export const stampPath = (dir: string, build = SERVED) => path.join(dir, build, "collector-build.json");

export function readStamp(dir: string, build = SERVED): BuildStamp | null {
  let raw: string;
  try {
    raw = fs.readFileSync(stampPath(dir, build), "utf8");
  } catch {
    return null;
  }
  try {
    const s = JSON.parse(raw) as Partial<BuildStamp>;
    if (!s || typeof s.commit !== "string" || !s.commit) return null;
    return { commit: s.commit, built_at: typeof s.built_at === "string" ? s.built_at : "" };
  } catch {
    return null;
  }
}

export function writeStamp(dir: string, commit: string, at = new Date(), build = SERVED): BuildStamp {
  const stamp: BuildStamp = { commit, built_at: at.toISOString() };
  fs.mkdirSync(path.dirname(stampPath(dir, build)), { recursive: true });
  fs.writeFileSync(stampPath(dir, build), `${JSON.stringify(stamp, null, 2)}\n`);
  return stamp;
}

export function swapIn(dir: string, staged = STAGING, served = SERVED, keepPrevious = false): void {
  const from = path.join(dir, staged);
  const to = path.join(dir, served);
  const old = path.join(dir, `${served}-previous`);
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(to)) fs.renameSync(to, old);
  fs.renameSync(from, to);
  if (!keepPrevious) fs.rmSync(old, { recursive: true, force: true });
}

export function restorePrevious(dir: string, served = SERVED): boolean {
  const from = path.join(dir, `${served}-previous`);
  const to = path.join(dir, served);
  if (!fs.existsSync(from)) return false;
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(from, to);
  return true;
}

export function discardPrevious(dir: string, served = SERVED): void {
  fs.rmSync(path.join(dir, `${served}-previous`), { recursive: true, force: true });
}

export interface Commits {
  built: string | null;
  head: string;
  main: string;
}

export interface Rebuild {
  pull: boolean;
  build: boolean;
  why: string;
}

export function rebuildPlan(c: Commits): Rebuild | null {
  if (c.built !== null && c.built === c.main) return null;
  return {
    pull: c.head !== c.main,
    build: true,
    why: c.built ? `the build was made from ${short(c.built)}` : "no build has recorded a commit",
  };
}

export function isClean(dir: string): boolean {
  const r = runGit(dir, "status", "--porcelain", "--untracked-files=no");
  return r.ok && r.out === "";
}

export const leftBehindBranch = (commit: string) => `rebuild-left-behind/${short(commit)}`;

export function resetToMain(dir: string, main: string): GitResult {
  const head = runGit(dir, "rev-parse", "HEAD");
  if (head.ok && head.out && head.out !== main)
    runGit(dir, "branch", "--no-track", "-f", leftBehindBranch(head.out), head.out);
  return runGit(dir, "reset", "--hard", "--quiet", main);
}

export const RESTART_GAP_MS = 5 * 60_000;

export const restartPath = (dir: string) => path.join(dir, SERVED, "collector-restarted.json");

export function lastRestart(dir: string): number | null {
  try {
    const at = Date.parse((JSON.parse(fs.readFileSync(restartPath(dir), "utf8")) as { at?: string }).at ?? "");
    return Number.isNaN(at) ? null : at;
  } catch {
    return null;
  }
}

export function markRestart(dir: string, at = new Date()): void {
  fs.writeFileSync(restartPath(dir), `${JSON.stringify({ at: at.toISOString() })}\n`);
}

export const restartWait = (last: number | null, now = Date.now()) =>
  last === null ? 0 : Math.min(RESTART_GAP_MS, Math.max(0, last + RESTART_GAP_MS - now));
