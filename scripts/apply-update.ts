#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discardPrevious, lastLine, option, restorePrevious, SERVED, STAGING, short, swapIn } from "../lib/rebuild";
import { ANSWER_TIMEOUT_MS, endChild, findServer, launchServer, stopServer } from "../lib/restart";
import { readSide, restartCommand, stagedSide, writeUpdateRun } from "../lib/update";

const say = (line: string) => console.log(`[update] ${line}`);
const warn = (line: string) => console.error(`[update] ${line}`);

const argv = process.argv.slice(2);
const dir = path.resolve(option(argv, "dir") || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const swapOnly = argv.includes("--swap-only");
const restartOnly = argv.includes("--restart-only");
const self = argv.includes("--self");
const statusFile = option(argv, "status");
const restart = option(argv, "restart") || restartCommand(option(argv, "label"));

const RESTART_TIMEOUT_MS = 60_000;

function fail(why: string): never {
  warn(why);
  if (statusFile) writeUpdateRun(statusFile, "failed", why);
  process.exit(1);
}

const staged = stagedSide(dir);
if (swapOnly && !staged?.commit) process.exit(0);
if (!staged && !restartOnly) {
  say(`nothing staged in ${dir}: no update to apply`);
  process.exit(0);
}

const side = staged ?? readSide(dir);
const name = short(side.commit ?? side.id ?? "");

if (self) {
  const port = Number(option(argv, "port") || process.env.COLLECTOR_PORT || 4000);
  const host = option(argv, "host") || "127.0.0.1";
  const expectedPid = Number(option(argv, "serve-pid") || 0) || undefined;
  const waitMs = Number(option(argv, "wait") || ANSWER_TIMEOUT_MS);
  const found = findServer(port, dir, expectedPid);
  if ("why" in found) {
    fail(`could not restart Collector: ${found.why}: the old build keeps running`);
  }
  const oldId = readSide(dir).id;
  if (staged) {
    say(`moving the staged build ${name} into ${SERVED}`);
    try {
      swapIn(dir, STAGING, SERVED, true);
    } catch (e) {
      fail(`could not move the staged build into ${SERVED} (${(e as Error).message}): not restarting`);
    }
  }
  const stopped = stopServer(found.pid);
  if (!stopped.ok) {
    if (staged) restorePrevious(dir);
    fail(
      `could not stop the Collector server (pid ${found.pid}) on port ${port}: ${stopped.why}: the old build keeps running`,
    );
  }
  const newId = readSide(dir).id ?? oldId;
  const first = await launchServer({ dir, env: process.env, port, host, expectedId: newId, timeoutMs: waitMs });
  if (first.ok) {
    if (staged) discardPrevious(dir);
    say(`restarted on ${name}: http://${host}:${port}`);
    process.exit(0);
  }
  await endChild(first.child);
  const putBack = !staged || restorePrevious(dir);
  if (!putBack) {
    fail(`the new server did not answer (${first.why}) and the old build could not be put back: Collector is down`);
  }
  const oldSide = readSide(dir);
  const restored = await launchServer({
    dir,
    env: process.env,
    port,
    host,
    expectedId: oldSide.id ?? oldId,
    timeoutMs: Math.min(waitMs, 15_000),
  });
  if (!restored.ok) {
    await endChild(restored.child);
    fail(
      `the new server did not answer (${first.why}) and the old build was put back but did not answer either (${restored.why})`,
    );
  }
  fail(`the new server did not answer (${first.why}): the old build was put back and started`);
}

if (staged) {
  say(`moving the staged build ${name} into ${SERVED}`);
  try {
    swapIn(dir);
  } catch (e) {
    fail(`could not move the staged build into ${SERVED} (${(e as Error).message}): not restarting`);
  }
}
if (swapOnly) process.exit(0);

const page = spawnSync("/bin/sh", ["-c", restart], { cwd: dir, encoding: "utf8", timeout: RESTART_TIMEOUT_MS });
if (page.status !== 0) {
  fail(`${name} is in ${SERVED}, but could not restart the page (${restart}): ${lastLine(page.stderr || page.stdout)}`);
}
say(`restarted on ${name}: ${restart}`);
process.exit(0);
