#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  fetchOrigin,
  isClean,
  lastLine,
  lastRestart,
  leftBehindBranch,
  markRestart,
  option,
  readStamp,
  rebuildPlan,
  resetToMain,
  restartWait,
  runGit,
  SERVED,
  STAGING,
  short,
  writeStamp,
} from "../lib/rebuild";
import { containerStep } from "../lib/rebuild-container";
import { pendingCommit, type RunPhase, readRunFile, writeUpdateRun } from "../lib/update";

const say = (line: string) => console.log(`[rebuild] ${line}`);
const warn = (line: string) => console.error(`[rebuild] ${line}`);

const argv = process.argv.slice(2);
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const BUILD_TIMEOUT_MS = 15 * 60_000;
const APPLY_TIMEOUT_MS = 2 * 60_000;
const dir = path.resolve(option(argv, "dir") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const check = argv.includes("--check");
const containerOnly = argv.includes("--container-only");
const container = containerOnly || argv.includes("--container");
const clicked = argv.includes("--now");
const statusFile = option(argv, "status");
const byHand = argv.includes("--by-hand");
const selfRestart = argv.includes("--self");
const running = option(argv, "running");

function report(phase: RunPhase, why: string): void {
  if (!statusFile) return;
  writeUpdateRun(statusFile, phase, why);
}

const head = runGit(dir, "rev-parse", "HEAD");
if (!head.ok) {
  warn(`${dir} is not a git checkout (${lastLine(head.err)}): nothing to rebuild`);
  process.exit(1);
}
if (containerOnly) {
  const ok = containerStep({ dir, main: head.out, check, say, warn });
  process.exit(ok ? 0 : 1);
}
if (!check) {
  const fetched = fetchOrigin(dir);
  if (!fetched.ok) warn(`could not fetch origin/main (${lastLine(fetched.err)}): reading the last fetch`);
}
const main = runGit(dir, "rev-parse", "origin/main");
if (!main.ok || !main.out) {
  warn(`${dir} has no origin/main to compare a build with (${lastLine(main.err)}): nothing to rebuild`);
  process.exit(1);
}

function finish(code: number): never {
  const ok = !container || containerStep({ dir, main: main.out, check, say, warn });
  process.exit(code !== 0 || !ok ? code || 1 : 0);
}

function onMain(): boolean {
  const branch = runGit(dir, "rev-parse", "--abbrev-ref", "HEAD").out || "(no branch)";
  if (branch === "main") return true;
  const why = `${dir} is on ${branch}, not main: not rebuilding (this job only ever pulls and builds main)`;
  warn(why);
  report("failed", why);
  return false;
}

function syncMain(): number {
  const pulled = runGit(dir, "pull", "--ff-only", "--quiet", "origin", "main");
  if (pulled.ok) {
    say(`pulled to ${short(main.out)}`);
    return 0;
  }
  if (!isClean(dir)) {
    const why = `could not fast-forward to ${short(main.out)} (${lastLine(pulled.err)}) and ${dir} holds uncommitted changes a reset would lose: nothing was rebuilt`;
    warn(why);
    report("failed", why);
    return 1;
  }
  const stray = head.out;
  const reset = resetToMain(dir, main.out);
  if (!reset.ok) {
    const why = `could not set ${dir} to ${short(main.out)} (${lastLine(reset.err)}): nothing was rebuilt`;
    warn(why);
    report("failed", why);
    return 1;
  }
  say(
    `${dir} could not fast-forward (${lastLine(pulled.err)}), so it is reset to ${short(main.out)}; its own commit ${short(stray)} is kept on ${leftBehindBranch(stray)}`,
  );
  return 0;
}

const staging = path.join(dir, STAGING);
const served = readStamp(dir);
const staged = readStamp(dir, STAGING);
const leftover = staged !== null && served?.commit === main.out && staged.commit !== main.out;
if (leftover && !check) {
  fs.rmSync(staging, { recursive: true, force: true });
  say(`removed a staged build of ${short(staged.commit)}: the page already serves ${short(main.out)}`);
}
const pending = leftover ? (served?.commit ?? null) : pendingCommit(dir);
const waiting = !leftover && staged !== null && staged.commit === main.out;

function putInService(commit: string, restartOnly = false): number {
  if (byHand) {
    const why = `${short(commit)} is built. Stop Collector and start it again to use it.`;
    say(why);
    report("ready", why);
    return 0;
  }
  const wait = clicked ? 0 : restartWait(lastRestart(dir));
  if (wait > 0) {
    say(
      `${short(commit)} stays staged: the page restarted less than five minutes ago, so a run in ${Math.ceil(wait / 60_000)} min puts it in service`,
    );
    return 0;
  }
  const args = [path.join(path.dirname(fileURLToPath(import.meta.url)), "apply-update.ts"), "--dir", dir];
  if (restartOnly) args.push("--restart-only");
  if (selfRestart) {
    args.push("--self");
    for (const name of ["port", "host", "serve-pid", "wait"]) {
      const value = option(argv, name);
      if (value) args.push(`--${name}`, value);
    }
  }
  if (statusFile) args.push("--status", statusFile);
  for (const name of ["label", "restart"]) {
    const value = option(argv, name);
    if (value) args.push(`--${name}`, value);
  }
  const applied = spawnSync(process.execPath, args, { cwd: dir, stdio: "inherit", timeout: APPLY_TIMEOUT_MS });
  if (applied.status !== 0) {
    const recorded = statusFile ? readRunFile(statusFile) : null;
    const why =
      recorded?.phase === "failed"
        ? recorded.why
        : `could not put ${short(commit)} in service (scripts/apply-update.ts exited ${applied.status ?? applied.signal})`;
    warn(why);
    report("failed", why);
    return 1;
  }
  markRestart(dir);
  report("restarted", `built ${short(commit)} and restarted the page`);
  return 0;
}

const plan = rebuildPlan({ built: pending, head: head.out, main: main.out });
if (!plan) {
  if (waiting && !check) finish(putInService(main.out));
  if (clicked && !check && running && running !== main.out) {
    say(`${short(main.out)} is built, but the page still runs ${short(running)}`);
    finish(putInService(main.out, true));
  }
  if (check) {
    say(
      waiting
        ? `a build of ${short(main.out)} is staged: would swap it in and restart the page${restartWait(lastRestart(dir)) > 0 ? " once five minutes have passed since the last restart" : ""}`
        : `the page's build is ${short(main.out)}, the commit origin/main is at: nothing to do`,
    );
  }
  if (!check && !waiting) report("current", `the build in service is ${short(main.out)}, the newest version`);
  finish(0);
}

if (!onMain()) process.exit(1);
say(`${check ? "would rebuild" : "rebuilding"}: ${plan.why}; origin/main is at ${short(main.out)}`);
if (check) {
  say(
    `would ${plan.pull ? "pull, " : ""}build into ${path.join(dir, STAGING)}, then swap it into ${SERVED} and restart the page`,
  );
  finish(0);
}

if (plan.pull) {
  const moved = syncMain();
  if (moved) finish(moved);
}

const installed = spawnSync(process.execPath, ["install", "--frozen-lockfile"], {
  cwd: dir,
  encoding: "utf8",
  timeout: INSTALL_TIMEOUT_MS,
});
if (installed.status !== 0) {
  const why = `bun install failed (${lastLine(`${installed.stdout || ""}${installed.stderr || ""}`)}): the page keeps serving its old build`;
  warn(why);
  report("failed", why);
  finish(1);
}

fs.rmSync(staging, { recursive: true, force: true });
const since = Date.now();
const built = spawnSync(process.execPath, ["run", "build"], {
  cwd: dir,
  encoding: "utf8",
  timeout: BUILD_TIMEOUT_MS,
  env: { ...process.env, COLLECTOR_DIST_DIR: STAGING },
});
const secs = Math.round((Date.now() - since) / 1000);
if (built.status !== 0) {
  const said = `${built.stdout || ""}${built.stderr || ""}`
    .split("\n")
    .filter((l) => l.trim())
    .slice(-3)
    .join(" | ");
  fs.rmSync(staging, { recursive: true, force: true });
  const why = `the build failed after ${secs} s: ${said}: the page keeps serving its old build`;
  warn(why);
  report("failed", why);
  finish(1);
}

const now = runGit(dir, "rev-parse", "HEAD").out || head.out;
say(`built ${short(now)} in ${secs} s`);
if (readStamp(dir, STAGING)?.commit !== now) {
  writeStamp(dir, now, new Date(), STAGING);
  warn(`the build did not record its own commit: stamped ${short(now)} here, so it is not built twice`);
}
finish(putInService(now));
