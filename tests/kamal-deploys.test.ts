import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deployCounts, deployRows } from "@/lib/server/deploys";

const read = (state: unknown) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-pull-deploy-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(state));
  const code = `import json,sys; sys.path.insert(0, ${JSON.stringify(process.cwd())}); import collect; print(json.dumps(collect.pull_deploys(${JSON.stringify(path.join(dir, "state.json"))})))`;
  return JSON.parse(execFileSync("python3", ["-S", "-c", code], { encoding: "utf8" }));
};

describe("collect.py's pull-deploy reader", () => {
  it("lists every deploy in the history with its repo", () => {
    expect(
      read({
        apps: { situation: { sha: "b", at: "2026-11-11T20:00:00Z", how: "deploy" } },
        history: [
          { app: "situation", sha: "a", at: "2026-11-11T03:12:37Z" },
          { app: "situation", sha: "b", at: "2026-11-11T20:00:00Z" },
        ],
      }),
    ).toEqual([
      { app: "situation", sha: "a", at: "2026-11-11T03:12:37Z" },
      { app: "situation", sha: "b", at: "2026-11-11T20:00:00Z" },
    ]);
  });

  it("falls back to each app's last deploy when there is no history yet", () => {
    expect(
      read({
        apps: {
          quarry: { sha: "p", at: "2026-11-11T15:41:01Z", how: "deploy" },
          abide: { sha: "q", at: "2026-11-09T16:53:50Z", how: "found" },
        },
      }),
    ).toEqual([{ app: "quarry", sha: "p", at: "2026-11-11T15:41:01Z" }]);
  });

  it("reads no file as no deploys", () => {
    const code = `import json,sys; sys.path.insert(0, ${JSON.stringify(process.cwd())}); import collect; print(json.dumps(collect.pull_deploys("/nonexistent/state.json")))`;
    expect(JSON.parse(execFileSync("python3", ["-S", "-c", code], { encoding: "utf8" }))).toEqual([]);
  });
});

describe("deploys today", () => {
  const since = "2026-11-11T05:00:00Z";
  const today = (machine: { app: string; sha: string; at: string }[]) => machine.filter((d) => d.at >= since);
  it("adds buildbox's Kamal deploys to GitHub's, a commit once per repo", () => {
    const github = [
      { repo: "example-org/northwind", sha: "z1", at: "2026-11-11T06:10:00Z" },
      { repo: "example-org/northwind", sha: "z2", at: "2026-11-11T06:20:00Z" },
    ];
    const kamal = [
      { app: "northwind", sha: "z2", at: "2026-11-11T19:07:35Z" },
      { app: "situation", sha: "s1", at: "2026-11-11T20:00:00Z" },
      { app: "situation", sha: "s0", at: "2026-11-11T03:12:37Z" },
    ];
    expect(deployCounts(deployRows(github, today(kamal)))).toEqual([
      { repo: "northwind", n: 2 },
      { repo: "situation", n: 1 },
    ]);
  });

  it("counts a Kamal app that is not in the project list", () => {
    expect(deployCounts(deployRows([], [{ app: "quarry", sha: "p", at: "2026-11-11T15:41:01Z" }]))).toEqual([
      { repo: "quarry", n: 1 },
    ]);
  });
});
