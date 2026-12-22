import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SERVED, STAGING, sleepSync, writeStamp } from "@/lib/rebuild";
import {
  readUpdateRun,
  rememberServed,
  startUpdate,
  updateNotice,
  updateRunning,
  updateRunPath,
  updateView,
} from "@/lib/update";
import { timingException } from "./timing-exception";

const ROOT = process.cwd();
const STAMP_SCRIPT = path.join(ROOT, "scripts", "build-stamp.ts");

const gitEnv = () => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" });
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: gitEnv() });

const write = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

const commit = (dir: string, body: string) => {
  write(path.join(dir, "notes.md"), `${body}\n`);
  git(dir, "add", "notes.md");
  git(dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", body);
};

const nextBuild = (id: string, fails: boolean) =>
  `d=\${COLLECTOR_DIST_DIR:-.next}; rm -rf "$d"; mkdir -p "$d/static"; ${
    fails ? "exit 3" : `printf '%s\\n' ${id} > "$d/BUILD_ID"; echo chunk > "$d/static/app.js"`
  }`;

function world(opts: { fails?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "collector-notice-"));
  const origin = path.join(root, "origin.git");
  const seed = path.join(root, "seed");
  git(root, "init", "-b", "main", "seed");
  commit(seed, "first");
  git(root, "init", "--bare", "-b", "main", "origin.git");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "origin", "main");

  const live = path.join(root, "live");
  const work = path.join(root, "work");
  git(root, "clone", origin, "live");
  git(root, "clone", origin, "work");

  const first = git(live, "rev-parse", "HEAD").trim();
  write(
    path.join(live, "package.json"),
    `${JSON.stringify(
      { name: "live", scripts: { build: nextBuild("new", !!opts.fails), postbuild: `bun ${STAMP_SCRIPT}` } },
      null,
      2,
    )}\n`,
  );
  write(path.join(live, SERVED, "BUILD_ID"), "old\n");
  writeStamp(live, first);

  const state = path.join(root, "state");
  const restarted = path.join(live, "restarted.txt");
  const merge = (body: string) => {
    commit(work, body);
    git(work, "push", "origin", "main");
    return git(work, "rev-parse", "HEAD").trim();
  };
  const held = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : null);
  const buildId = () => held(path.join(live, SERVED, "BUILD_ID"));
  const stamp = () => JSON.parse(held(path.join(live, SERVED, "collector-build.json")) ?? "{}").commit ?? null;
  const waitFor = (done: () => boolean, ms = 30_000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (done()) return true;
      sleepSync(100);
    }
    return done();
  };
  const click = (dir = live) => startUpdate({ dir, state, restart: `echo clicked >> ${restarted}` });
  const clickWith = (restart: string) => startUpdate({ dir: live, state, restart });
  const clickByHand = () => startUpdate({ dir: live, state, job: () => null });
  return { root, clickWith, clickByHand, live, state, restarted, first, merge, buildId, stamp, waitFor, click, held };
}

const at = (offset: number) => new Date(Date.now() - offset).toISOString();

describe("the notice for a newer version", () => {
  it("is quiet when the build in service is the commit main is at", async () => {
    const w = world();
    expect(await updateNotice(w.live)).toMatchObject({ available: false, served: w.first, latest: w.first });
  });

  it("says a new version is out once main holds a commit the build in service does not", async () => {
    const w = world();
    const next = w.merge("second");
    expect(await updateNotice(w.live)).toMatchObject({ available: true, served: w.first, latest: next });
  });

  it("keeps its answer for ten minutes, and the click's check reads the remote again", async () => {
    const w = world();
    expect((await updateNotice(w.live)).available).toBe(false);
    const next = w.merge("second");
    expect((await updateNotice(w.live)).available).toBe(false);
    expect(await updateNotice(w.live, { fresh: true })).toMatchObject({ available: true, latest: next });
  });

  it("is quiet when the build in service is not an older version of main", async () => {
    const w = world();
    write(path.join(w.live, "local.md"), "local\n");
    git(w.live, "add", "local.md");
    git(w.live, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "local work");
    const own = git(w.live, "rev-parse", "HEAD").trim();
    writeStamp(w.live, own);
    expect(await updateNotice(w.live)).toMatchObject({ available: false, served: own });
  });

  it("is quiet when the build records no commit at all", async () => {
    const w = world();
    fs.rmSync(path.join(w.live, SERVED, "collector-build.json"));
    expect(await updateNotice(w.live)).toMatchObject({ available: false, served: null });
  });

  it("lets the server answer while a fetch hangs, runs one fetch at a time, and gives up after its timeout", async () => {
    const w = world();
    const calls = path.join(w.state, "fetches.txt");
    fs.mkdirSync(w.state, { recursive: true });
    git(w.live, "config", "protocol.ext.allow", "always");
    git(w.live, "remote", "set-url", "origin", `ext::sh -c echo% fetch% >>% ${calls};% sleep% 30`);
    git(w.live, "update-ref", "-d", "refs/remotes/origin/main");
    const timeoutMs = 1000 * timingException(1.5, "time limit", "a fetch that hangs has to reach the limit");
    const probeMs =
      1000 * timingException(0.05, "responsiveness", "a timer fires on time only if nothing blocks the server");
    const started = Date.now();
    const first = updateNotice(w.live, { fresh: true, timeoutMs });
    const second = updateNotice(w.live, { fresh: true, timeoutMs });
    const other = await new Promise<number>((done) => setTimeout(() => done(Date.now() - started), probeMs));
    expect(other).toBeLessThan(500);
    const [a, b] = await Promise.all([first, second]);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(a).toMatchObject({ available: false, latest: null });
    expect(a.why).toContain("gave no answer");
    expect(b).toEqual(a);
    expect(w.held(calls)).toBe("fetch");
  });
});

describe("the click that updates Collector", () => {
  it("refuses when the build in service is the newest version", async () => {
    const w = world();
    const r = await w.click();
    expect(r.ok).toBe(false);
    expect(r.why).toContain("newest version");
    expect(fs.existsSync(updateRunPath(w.state))).toBe(false);
    expect(w.held(w.restarted)).toBeNull();
  });

  it("refuses while an update is already running", async () => {
    const w = world();
    w.merge("second");
    write(
      updateRunPath(w.state),
      `${JSON.stringify({ phase: "updating", why: "an update started", at: new Date().toISOString() })}\n`,
    );
    const r = await w.click();
    expect(r.ok).toBe(false);
    expect(r.why).toContain("already running");
    expect(w.held(w.restarted)).toBeNull();
  });

  it("builds the new version, puts it in service and restarts the page", async () => {
    const w = world();
    const next = w.merge("second");
    const r = await w.click();
    expect(r.ok).toBe(true);
    expect(w.waitFor(() => w.held(w.restarted) !== null)).toBe(true);
    expect(w.buildId()).toBe("new");
    expect(w.stamp()).toBe(next);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "restarted")).toBe(true);
  });

  it("keeps the old build serving when the build fails, and says why", async () => {
    const w = world({ fails: true });
    w.merge("second");
    const r = await w.click();
    expect(r.ok).toBe(true);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "failed")).toBe(true);
    expect(readUpdateRun(w.state)?.why).toContain("the page keeps serving its old build");
    expect(w.buildId()).toBe("old");
    expect(w.stamp()).toBe(w.first);
    expect(w.held(w.restarted)).toBeNull();
    expect((await updateNotice(w.live, { fresh: true })).available).toBe(true);
  });

  it("restarts on the build it already has when an earlier restart failed, instead of calling itself up to date", async () => {
    const w = world();
    const next = w.merge("second");
    rememberServed({ id: "old", commit: w.first });
    try {
      expect((await w.clickWith("exit 3")).ok).toBe(true);
      expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "failed")).toBe(true);
      expect(w.stamp()).toBe(next);
      expect((await updateNotice(w.live, { fresh: true })).available).toBe(true);
      expect((await w.click()).ok).toBe(true);
      expect(w.waitFor(() => ["restarted", "current"].includes(readUpdateRun(w.state)?.phase ?? ""))).toBe(true);
      expect(readUpdateRun(w.state)?.phase).toBe("restarted");
      expect(w.held(w.restarted)).toBe("clicked");
    } finally {
      rememberServed({ id: null, commit: null });
    }
  });

  it("restarts the launchd job that runs the page, whatever that job is called", async () => {
    const w = world();
    w.merge("second");
    const calls = path.join(w.root, "launchctl.txt");
    const bin = path.join(w.root, "bin");
    write(path.join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> ${calls}\n`);
    fs.chmodSync(path.join(bin, "launchctl"), 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    try {
      expect((await startUpdate({ dir: w.live, state: w.state, job: () => "my-collector" })).ok).toBe(true);
      expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "restarted")).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(w.held(calls)).toMatch(/^kickstart -k gui\/\d*\/my-collector$/);
  });

  it("with no job to restart: keeps the running build in place, says to restart by hand, and the next start uses the new one", async () => {
    const w = world();
    const next = w.merge("second");
    expect((await w.clickByHand()).ok).toBe(true);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "ready")).toBe(true);
    expect(readUpdateRun(w.state)?.why).toContain("Stop Collector and start it again");
    expect(w.buildId()).toBe("old");
    expect(await updateView(w.live, w.state, { fresh: true })).toMatchObject({ available: true, ready: true });
    execFileSync("bun", [path.join(ROOT, "scripts", "apply-update.ts"), "--dir", w.live, "--swap-only"]);
    expect(w.buildId()).toBe("new");
    expect(w.stamp()).toBe(next);
    expect(await updateView(w.live, w.state, { fresh: true })).toMatchObject({ available: false, ready: false });
  });

  it("offers Update again when main moves past the version that waits for a restart", async () => {
    const w = world();
    w.merge("second");
    expect((await w.clickByHand()).ok).toBe(true);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "ready")).toBe(true);
    w.merge("third");
    expect(await updateView(w.live, w.state, { fresh: true })).toMatchObject({ available: true, ready: false });
  });

  it("never starts on a staged build that has not finished", () => {
    const w = world();
    write(path.join(w.live, STAGING, "BUILD_ID"), "half\n");
    execFileSync("bun", [path.join(ROOT, "scripts", "apply-update.ts"), "--dir", w.live, "--swap-only"]);
    expect(w.buildId()).toBe("old");
  });
});

describe("an update already on record", () => {
  it("holds a second click back only while the run is young", () => {
    expect(updateRunning({ phase: "updating", why: "started", at: at(60_000) })).toBe(true);
    expect(updateRunning({ phase: "updating", why: "started", at: at(31 * 60_000) })).toBe(false);
    expect(updateRunning({ phase: "failed", why: "broke", at: at(60_000) })).toBe(false);
    expect(updateRunning(null)).toBe(false);
  });
});
