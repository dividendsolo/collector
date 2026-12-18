import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { badConfigValues, stageValue } from "@/lib/server/config";
import { readStageFile, stageDrift, stageFileProblems, stageSource } from "@/lib/server/stages";

const ROOT = process.cwd();

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "collector-stages-"));

const wrote = (body: unknown) => {
  const file = path.join(scratch(), "stages.json");
  fs.writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
  return file;
};

const tree = (files: Record<string, unknown>) => {
  const dir = scratch();
  for (const [name, body] of Object.entries(files))
    fs.writeFileSync(path.join(dir, name), typeof body === "string" ? body : JSON.stringify(body));
  return dir;
};

const configOf = (stages: Record<string, unknown>) => ({
  projects: Object.fromEntries(Object.entries(stages).map(([repo, stage]) => [repo, { stage }])),
});

const STAGE = { name: "first-100", customers: 3, as_of: "2026-11-30", cold: "2026-11-16" };

const NAMES = "idea, manual, build, first-100, grow, sustain, shelf, none";

const tracked = (...files: string[]) =>
  execFileSync("git", ["ls-files", "--", ...files], { cwd: ROOT, encoding: "utf8" }).trim();

describe("the ladder stage file an agent reads (collector#365)", () => {
  it("passes two sides that agree, whatever order or whitespace the file was written in", () => {
    expect(stageDrift(configOf({ "acme/app": STAGE }), { "acme/app": { ...STAGE } })).toEqual([]);
    expect(stageDrift(configOf({ "acme/app": { name: "none" } }), { "acme/app": { name: "none" } })).toEqual([]);
  });

  it("names the repo and the field each differing field differs in", () => {
    const mine = configOf({ "acme/app": STAGE });
    expect(stageDrift(mine, { "acme/app": { ...STAGE, customers: 2 } })).toEqual([
      `stages.json["acme/app"].customers is 2, and config.json's is 3`,
    ]);
    expect(stageDrift(mine, { "acme/app": { ...STAGE, as_of: "2026-11-16" } })).toEqual([
      `stages.json["acme/app"].as_of is "2026-11-16", and config.json's is "2026-11-30"`,
    ]);
    expect(stageDrift(mine, { "acme/app": { ...STAGE, name: "shelf" } })).toEqual([
      `stages.json["acme/app"].name is "shelf", and config.json's is "first-100"`,
    ]);
    expect(stageDrift(mine, { "acme/app": { name: "first-100", customers: 3, as_of: "2026-11-30" } })).toEqual([
      `stages.json["acme/app"].cold is nothing, and config.json's is "2026-11-16"`,
    ]);
  });

  it("names a stage one side has and the other does not, in both directions", () => {
    expect(stageDrift(configOf({}), { "acme/app": STAGE })).toEqual([
      "stages.json has a stage for acme/app, and config.json has none",
    ]);
    expect(stageDrift(configOf({ "acme/app": STAGE }), {})).toEqual([
      "stages.json has no stage for acme/app, and config.json has one",
    ]);
    expect(stageDrift(configOf({ "acme/app": {} }), { "acme/app": STAGE })).toEqual([
      "stages.json has a stage for acme/app, and config.json has none",
    ]);
  });

  it("reads the file with the same validator config.json's stages go through", () => {
    const off = wrote({ "acme/app": { name: "production" } });
    const offConfig = { projects: { "acme/app": { stage: { name: "production" } } } };
    expect(stageFileProblems(offConfig, off)).toEqual([`${off}["acme/app"].name "production" is not one of ${NAMES}`]);
    const days = wrote({ "acme/app": STAGE, "acme/lib": { name: "shelf", cold: "" } });
    const daysConfig = configOf({ "acme/app": STAGE, "acme/lib": { name: "shelf", cold: "" } });
    expect(stageFileProblems(daysConfig, days)).toEqual([`${days}["acme/lib"].cold "" is not a date (YYYY-MM-DD)`]);
    expect(stageFileProblems(configOf({ "acme/app": STAGE }), wrote({ "acme/app": STAGE }))).toEqual([]);
  });

  it("reads a product's stage out of the file with no server, no config.json and off workmac", () => {
    const file = wrote({ "acme/app": STAGE, "acme/lib": { name: "shelf" } });
    const { repos, why } = readStageFile(file);
    expect(why).toBeNull();
    expect(stageValue(repos?.["acme/app"])).toEqual(STAGE);
    expect(stageValue(repos?.["acme/lib"])).toEqual({ name: "shelf" });
    expect(stageValue(repos?.["acme/absent"])).toBeUndefined();
  });

  it("has nothing to say about a tree with no stages.json", () => {
    const missing = path.join(scratch(), "stages.json");
    expect(readStageFile(missing)).toEqual({ repos: null, why: null });
    expect(stageFileProblems(configOf({ "acme/app": STAGE }), missing)).toEqual([]);
  });

  it("names a file that does not parse, and one that is not a map", () => {
    const broken = wrote('{ "acme/app": ');
    expect(stageFileProblems({}, broken)).toHaveLength(1);
    expect(stageFileProblems({}, broken)[0]).toContain(`${broken} is not valid JSON:`);
    const notMap = wrote([]);
    expect(stageFileProblems({}, notMap)).toEqual([`${notMap} is not a map of owner/repo to a stage object`]);
  });

  it("reads whatever stage file this tree has, a legal stage object per entry", () => {
    const { repos, why } = readStageFile(stageSource(ROOT));
    expect(why).toBeNull();
    const entries = Object.entries(repos ?? {});
    expect(entries.length).toBeGreaterThan(0);
    for (const [repo, stage] of entries) {
      expect(repo, "a key is owner/name").toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(badConfigValues({ projects: { [repo]: { stage } } }), repo).toEqual([]);
      expect(stageValue(stage), repo).toBeDefined();
    }
  });
});

describe("stages.json leaves git, and a committed example answers for a fresh clone (collector#608)", () => {
  it("reads the tree's own stages.json when it has one, and the example when it has none", () => {
    const dir = tree({ "stages.example.json": { "acme/app": { name: "shelf" } } });
    expect(stageSource(dir)).toBe(path.join(dir, "stages.example.json"));
    expect(readStageFile(stageSource(dir)).repos).toEqual({ "acme/app": { name: "shelf" } });
    fs.writeFileSync(path.join(dir, "stages.json"), JSON.stringify({ "acme/own": { name: "none" } }));
    expect(stageSource(dir)).toBe(path.join(dir, "stages.json"));
    expect(readStageFile(stageSource(dir)).repos).toEqual({ "acme/own": { name: "none" } });
  });

  it("never holds the example to config.json: it is a sample, not a claim about this tree", () => {
    const dir = tree({ "stages.example.json": { "acme/app": STAGE } });
    expect(stageSource(dir)).toBe(path.join(dir, "stages.example.json"));
    expect(
      stageFileProblems(configOf({ "acme/app": { ...STAGE, customers: 9 } }), path.join(dir, "stages.json")),
    ).toEqual([]);
  });

  it("ships a short example of legal stage objects that names no repo of ours", () => {
    const file = path.join(ROOT, "stages.example.json");
    const { repos, why } = readStageFile(file);
    expect(why).toBeNull();
    const entries = Object.entries(repos ?? {});
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.length).toBeLessThanOrEqual(3);
    for (const repo of Object.keys(repos ?? {})) expect(repo.split("/")[0], repo).toBe("acme");
    for (const [repo, stage] of entries) {
      expect(repo, "a key is owner/name").toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(badConfigValues({ projects: { [repo]: { stage } } }), repo).toEqual([]);
    }
  });

  it("keeps stages.json and config.json out of git, and the example in it", () => {
    expect(tracked("stages.json", "config.json")).toBe("");
    expect(tracked("stages.example.json")).toBe("stages.example.json");
    const ignored = fs
      .readFileSync(path.join(ROOT, ".gitignore"), "utf8")
      .split("\n")
      .map((line) => line.trim());
    expect(ignored).toContain("stages.json");
  });
});
