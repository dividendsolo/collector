import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOKS = path.join(process.cwd(), ".githooks");

let dir: string;
let repo: string;
let env: NodeJS.ProcessEnv;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8" }).trim();
const push = (ref: string) => spawnSync("git", ["push", "origin", ref], { cwd: repo, env, encoding: "utf8" });
const remoteHas = (branch: string) => git("ls-remote", "origin", `refs/heads/${branch}`) !== "";
const checked = () => existsSync(path.join(dir, "ran"));

const fakeCheck = (exit: number) => {
  const bun = path.join(dir, "bun");
  writeFileSync(bun, `#!/bin/sh\necho "$@" > "${dir}/ran"\nexit ${exit}\n`);
  chmodSync(bun, 0o755);
};

const commit = (name: string) => {
  writeFileSync(path.join(repo, name), name);
  git("add", name);
  git("commit", "-q", "-m", name);
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pre-push-"));
  repo = path.join(dir, "repo");
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  env = {
    ...clean,
    NODE_ENV: "test",
    PATH: `${dir}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  execFileSync("git", ["init", "-q", "--bare", path.join(dir, "origin.git")], { env });
  execFileSync("git", ["init", "-q", "-b", "work", repo], { env });
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.com");
  git("config", "core.hooksPath", HOOKS);
  git("remote", "add", "origin", path.join(dir, "origin.git"));
  commit("one");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the pre-push hook", () => {
  it("pushes to main when the check passes", () => {
    fakeCheck(0);
    expect(push("HEAD:main").status).toBe(0);
    expect(checked()).toBe(true);
    expect(remoteHas("main")).toBe(true);
  });

  it("blocks a push to main when the check fails", () => {
    fakeCheck(1);
    const out = push("HEAD:main");
    expect(out.status).not.toBe(0);
    expect(out.stderr).toContain("bun run check failed");
    expect(remoteHas("main")).toBe(false);
  });

  it("lets a push to another branch through without the check", () => {
    fakeCheck(1);
    expect(push("HEAD:card-wip").status).toBe(0);
    expect(checked()).toBe(false);
    expect(remoteHas("card-wip")).toBe(true);
  });

  it("blocks a push to main while files are uncommitted", () => {
    fakeCheck(0);
    writeFileSync(path.join(repo, "forgotten"), "x");
    expect(push("HEAD:main").stderr).toContain("uncommitted files");
    expect(remoteHas("main")).toBe(false);
  });

  it("blocks a push to main of a commit that is not checked out", () => {
    fakeCheck(0);
    commit("two");
    expect(push("HEAD~1:refs/heads/main").stderr).toContain("not the one checked out");
    expect(remoteHas("main")).toBe(false);
  });
});
