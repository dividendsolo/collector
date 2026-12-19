import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SERVED, sleepSync, writeStamp } from "@/lib/rebuild";
import { readUpdateRun, startUpdate, updateNotice, updateRunning, updateRunPath } from "@/lib/update";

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
  return { live, state, restarted, first, merge, buildId, stamp, waitFor, click, held };
}

const at = (offset: number) => new Date(Date.now() - offset).toISOString();

describe("the notice for a newer version", () => {
  it("is quiet when the build in service is the commit main is at", () => {
    const w = world();
    expect(updateNotice(w.live)).toMatchObject({ available: false, served: w.first, latest: w.first });
  });

  it("says a new version is out once main holds a commit the build in service does not", () => {
    const w = world();
    const next = w.merge("second");
    expect(updateNotice(w.live)).toMatchObject({ available: true, served: w.first, latest: next });
  });

  it("keeps its answer for ten minutes, and the click's check reads the remote again", () => {
    const w = world();
    expect(updateNotice(w.live).available).toBe(false);
    const next = w.merge("second");
    expect(updateNotice(w.live).available).toBe(false);
    expect(updateNotice(w.live, { fresh: true })).toMatchObject({ available: true, latest: next });
  });

  it("is quiet when the build in service is not an older version of main", () => {
    const w = world();
    write(path.join(w.live, "local.md"), "local\n");
    git(w.live, "add", "local.md");
    git(w.live, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "local work");
    const own = git(w.live, "rev-parse", "HEAD").trim();
    writeStamp(w.live, own);
    expect(updateNotice(w.live)).toMatchObject({ available: false, served: own });
  });

  it("is quiet when the build records no commit at all", () => {
    const w = world();
    fs.rmSync(path.join(w.live, SERVED, "collector-build.json"));
    expect(updateNotice(w.live)).toMatchObject({ available: false, served: null });
  });
});

describe("the click that updates Collector", () => {
  it("refuses when the build in service is the newest version", () => {
    const w = world();
    const r = w.click();
    expect(r.ok).toBe(false);
    expect(r.why).toContain("newest version");
    expect(fs.existsSync(updateRunPath(w.state))).toBe(false);
    expect(w.held(w.restarted)).toBeNull();
  });

  it("refuses while an update is already running", () => {
    const w = world();
    w.merge("second");
    write(
      updateRunPath(w.state),
      `${JSON.stringify({ phase: "updating", why: "an update started", at: new Date().toISOString() })}\n`,
    );
    const r = w.click();
    expect(r.ok).toBe(false);
    expect(r.why).toContain("already running");
    expect(w.held(w.restarted)).toBeNull();
  });

  it("builds the new version, puts it in service and restarts the page", () => {
    const w = world();
    const next = w.merge("second");
    const r = w.click();
    expect(r.ok).toBe(true);
    expect(w.waitFor(() => w.held(w.restarted) !== null)).toBe(true);
    expect(w.buildId()).toBe("new");
    expect(w.stamp()).toBe(next);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "restarted")).toBe(true);
  });

  it("keeps the old build serving when the build fails, and says why", () => {
    const w = world({ fails: true });
    w.merge("second");
    const r = w.click();
    expect(r.ok).toBe(true);
    expect(w.waitFor(() => readUpdateRun(w.state)?.phase === "failed")).toBe(true);
    expect(readUpdateRun(w.state)?.why).toContain("the page keeps serving its old build");
    expect(w.buildId()).toBe("old");
    expect(w.stamp()).toBe(w.first);
    expect(w.held(w.restarted)).toBeNull();
    expect(updateNotice(w.live, { fresh: true }).available).toBe(true);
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
