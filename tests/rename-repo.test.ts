import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renamedRepo, renamedStages } from "../lib/rename-repo";
import type { Config } from "../lib/server/config";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SITUATION = "example-org/situation";
const RENAME = { from: "example-org/collector", to: "example-org/collector-private" };
const OLD_REPO = RENAME.from;
const NEW_REPO = RENAME.to;

describe("the config rename", () => {
  it("moves the stage entry to the new name, read from repo_rename, and keeps its stage", () => {
    const cfg: Config = {
      repo_rename: RENAME,
      projects: { [OLD_REPO]: { stage: { name: "none" } }, [SITUATION]: { stage: { name: "build" } } },
    };
    const renamed = renamedRepo(cfg);
    expect(renamed.problem).toBeNull();
    expect(Object.keys(renamed.cfg.projects as object)).toEqual([NEW_REPO, SITUATION]);
    expect((renamed.cfg.projects as Record<string, unknown>)[NEW_REPO]).toEqual({ stage: { name: "none" } });
    expect(renamed.changed).toEqual([`projects["${OLD_REPO}"]`]);
    expect(cfg.projects).toHaveProperty(OLD_REPO);
  });

  it("renames the roster, a GitHub repo, a subscription's project and an analytics repo", () => {
    const cfg: Config = {
      repo_rename: RENAME,
      projects: [OLD_REPO, SITUATION],
      board: { lanes: {}, priorities: {}, label_repos: [OLD_REPO, SITUATION] },
      github_repos: [{ repo: OLD_REPO }, { repo: SITUATION }],
      subscriptions: [{ name: "Vercel", amount: 20, project: OLD_REPO }],
      analytics: [{ url: "https://example.com", key: "K", sites: ["collector"], repos: { collector: OLD_REPO } }],
    };
    const renamed = renamedRepo(cfg);
    expect(renamed.cfg.projects).toEqual([NEW_REPO, SITUATION]);
    expect(renamed.cfg.board?.label_repos).toEqual([NEW_REPO, SITUATION]);
    expect(renamed.cfg.github_repos).toEqual([{ repo: NEW_REPO }, { repo: SITUATION }]);
    expect(renamed.cfg.subscriptions).toEqual([{ name: "Vercel", amount: 20, project: NEW_REPO }]);
    expect(renamed.cfg.analytics?.[0].repos).toEqual({ collector: NEW_REPO });
    expect(renamed.changed).toEqual([
      "projects[0]",
      "board.label_repos",
      "github_repos[0].repo",
      "subscriptions[0].project",
      "analytics[0].repos.collector",
    ]);
  });

  it("leaves a config that names neither name alone, and one with no repo_rename key", () => {
    const cfg: Config = { projects: { [SITUATION]: { stage: { name: "build" } } }, machines: [{ name: "buildbox" }] };
    expect(renamedRepo(cfg)).toEqual({ cfg, changed: [], problem: null });
    const oldOnly: Config = { projects: { [OLD_REPO]: { stage: { name: "none" } } } };
    expect(renamedRepo(oldOnly)).toEqual({ cfg: oldOnly, changed: [], problem: null });
  });

  it("refuses a config that already holds both keys, and names why", () => {
    const cfg: Config = {
      repo_rename: RENAME,
      projects: { [OLD_REPO]: { stage: { name: "none" } }, [NEW_REPO]: { stage: { name: "build" } } },
    };
    const renamed = renamedRepo(cfg);
    expect(renamed.problem).toContain(OLD_REPO);
    expect(renamed.problem).toContain(NEW_REPO);
    expect(renamed.cfg).toEqual(cfg);
    expect(renamed.changed).toEqual([]);
  });
});

describe("the stages rename", () => {
  it("moves the stage entry to the new name, in place, and keeps the stage", () => {
    const stages = { "acme/app": { name: "shelf" }, [OLD_REPO]: { name: "none" }, [SITUATION]: { name: "build" } };
    const renamed = renamedStages(stages, RENAME);
    expect(renamed.changed).toBe(true);
    expect(Object.keys(renamed.stages)).toEqual(["acme/app", NEW_REPO, SITUATION]);
    expect(renamed.stages[NEW_REPO]).toEqual({ name: "none" });
    expect(stages).toHaveProperty(OLD_REPO);
  });

  it("changes nothing when the file already names the new repo, or no rename is configured", () => {
    const stages = { [NEW_REPO]: { name: "none" } };
    expect(renamedStages(stages, RENAME)).toEqual({ stages, changed: false, problem: null });
    const old = { [OLD_REPO]: { name: "none" } };
    expect(renamedStages(old, null)).toEqual({ stages: old, changed: false, problem: null });
  });

  it("refuses a file that holds both names rather than drop a stage", () => {
    const stages = { [OLD_REPO]: { name: "none" }, [NEW_REPO]: { name: "build" } };
    const renamed = renamedStages(stages, RENAME);
    expect(renamed.changed).toBe(false);
    expect(renamed.stages).toEqual(stages);
    expect(renamed.problem).toContain(NEW_REPO);
  });
});

describe("scripts/rename-repo.ts", () => {
  const run = (config: string) =>
    spawnSync("bun", [join(ROOT, "scripts/rename-repo.ts")], {
      cwd: dirname(config),
      encoding: "utf8",
      env: { ...process.env, COLLECTOR_CONFIG: config, COLLECTOR_STATE_DIR: "" },
    });

  const temp = () => mkdtempSync(join(tmpdir(), "collector-rename-"));

  it("writes the live config, and a second run writes nothing", () => {
    const dir = temp();
    const path = join(dir, "config.json");
    writeFileSync(
      path,
      `${JSON.stringify({ repo_rename: RENAME, projects: { [OLD_REPO]: { stage: { name: "none" } } }, machines: [{ name: "buildbox" }] }, null, 2)}\n`,
    );

    const first = run(path);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain(`projects["${OLD_REPO}"]`);
    const written = JSON.parse(readFileSync(path, "utf8")) as Config;
    expect(Object.keys(written.projects as object)).toEqual([NEW_REPO]);
    expect(written.machines).toEqual([{ name: "buildbox" }]);

    const second = run(path);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain("nothing to write");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(written);
  });

  it("writes the live stages.json beside the config, and a second run writes nothing", () => {
    const dir = temp();
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, `${JSON.stringify({ repo_rename: RENAME }, null, 2)}\n`);
    const stagesPath = join(dir, "stages.json");
    writeFileSync(
      stagesPath,
      `${JSON.stringify({ [OLD_REPO]: { name: "none" }, [SITUATION]: { name: "build" } }, null, 2)}\n`,
    );

    const first = run(configPath);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain(`${stagesPath}: its stage entry now ${NEW_REPO}`);
    const written = readFileSync(stagesPath, "utf8");
    expect(JSON.parse(written)).toEqual({ [NEW_REPO]: { name: "none" }, [SITUATION]: { name: "build" } });

    const second = run(configPath);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain(`${stagesPath}: already ${NEW_REPO}, nothing to write`);
    expect(readFileSync(stagesPath, "utf8")).toBe(written);
  });

  it("leaves the stages file alone when the config names no repo_rename", () => {
    const dir = temp();
    const configPath = join(dir, "config.json");
    writeFileSync(configPath, `${JSON.stringify({ machines: [{ name: "buildbox" }] }, null, 2)}\n`);
    const stagesPath = join(dir, "stages.json");
    const before = `${JSON.stringify({ [OLD_REPO]: { name: "none" } }, null, 2)}\n`;
    writeFileSync(stagesPath, before);
    const out = run(configPath);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("no repo_rename");
    expect(readFileSync(stagesPath, "utf8")).toBe(before);
  });

  it("says there is nothing to rename on a machine with no config", () => {
    const path = join(temp(), "config.json");
    const out = run(path);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(`no config at ${path}`);
  });

  it("writes nothing when the file does not parse", () => {
    const path = join(temp(), "config.json");
    writeFileSync(path, "{ not json");
    const out = run(path);
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("does not parse");
    expect(readFileSync(path, "utf8")).toBe("{ not json");
  });
});
