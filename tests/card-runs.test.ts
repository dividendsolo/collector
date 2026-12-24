import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { newestRunByCard, type RunFile, type RunLine, runRows } from "@/lib/runs";

const ROOT = process.cwd();
const START = Date.parse("2026-12-10T11:22:33Z") / 1000;

const file = (name: string, started: number, text = ""): RunFile => ({
  file: name,
  started,
  ended: started + 600,
  text,
});

const gate = (at: number, text: string): RunLine => ({ at, text });

describe("the newest run of each card", () => {
  it("is the newest build or review run, whichever came last", () => {
    const rows = runRows(
      [
        file("review-collector-600-20261210-112233.log", START),
        file("build-collector-600-20261211-112233.log", START + 86_400),
      ],
      [],
    );
    expect(newestRunByCard(rows).get("collector#600")).toEqual({
      at: START + 86_400,
      role: "build",
      failed: false,
    });
  });

  it("takes the later run across machines, keyed by the repo's own name", () => {
    const workmac = runRows([file("build-example-org/collector-600-20261210-112233.log", START)], [], "workmac");
    const buildbox = runRows([file("build-collector-600-20261211-090000.log", START + 86_400)], [], "buildbox");
    expect(newestRunByCard([...workmac, ...buildbox]).get("collector#600")?.at).toBe(START + 86_400);
  });

  it("reads a run whose gate failed as a failed run, and one that passed as not", () => {
    const files = [
      file("build-collector-600-20261210-112233.log", START),
      file("build-collector-601-20261210-112233.log", START),
    ];
    const rows = runRows(files, [
      gate(START + 60, "build collector#600 done: gate FAILED (1/2), card now ready-for-agent"),
      gate(START + 60, "build collector#601 done: exit 0, gate passed, card now code-review"),
    ]);
    expect(rows.map((r) => r.failed)).toEqual([true, false]);
  });
});

const WALL = "2026-12-10 11:22:33";

function foremanHome(logs: { name: string; wall: string; ended: number }[], foremanLog: string) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-card-runs-"));
  const dir = path.join(home, ".hermes", "foreman");
  fs.mkdirSync(dir, { recursive: true });
  for (const log of logs) {
    const at = path.join(dir, log.name);
    fs.writeFileSync(at, `# ${log.wall} collector-builder in /x\nsome work\nRESULT: ready\n`);
    fs.utimesSync(at, log.ended, log.ended);
  }
  fs.writeFileSync(path.join(dir, "foreman.log"), foremanLog);
  return home;
}

function cardRuns(home: string) {
  const python = spawnSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], {
    encoding: "utf8",
  }).stdout.trim();
  const config = JSON.stringify({ foreman_dir: path.join(home, ".hermes", "foreman") });
  const run = spawnSync(python, ["-S", path.join(ROOT, "collect.py"), config, "card-runs"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: home, NODE_ENV: "test" },
  });
  return { run, data: JSON.parse(run.stdout) as { runs: RunFile[]; lines: RunLine[] } };
}

describe("collect.py card-runs", () => {
  it("gives one run per card, the newest, with the foreman's line that says how it ended", () => {
    const home = foremanHome(
      [
        { name: "build-collector-600-20261209-100000.log", wall: "2026-12-09 10:00:00", ended: START - 86_400 },
        { name: "build-collector-600-20261210-112233.log", wall: WALL, ended: START },
        { name: "review-collector-601-20261210-112233.log", wall: WALL, ended: START },
      ],
      [
        `=== tick ${WALL} ===`,
        "build collector#600: claiming",
        "build collector#600 done: gate FAILED (1/2), card now ready-for-agent",
        "review collector#601 done: exit 0, card now ready-to-merge",
        "",
      ].join("\n"),
    );
    const { run, data } = cardRuns(home);
    expect(run.stderr).toBe("");
    expect(data.runs.map((r) => r.file).sort()).toEqual([
      "build-collector-600-20261210-112233.log",
      "review-collector-601-20261210-112233.log",
    ]);

    const newest = data.runs.find((r) => r.file === "build-collector-600-20261210-112233.log");
    const rows = runRows(
      data.runs.map((f) => ({ ...f, text: "" })),
      data.lines,
    );
    expect(newestRunByCard(rows).get("collector#600")).toEqual({ at: newest?.started, role: "build", failed: true });
    expect(newestRunByCard(rows).get("collector#601")).toEqual({ at: newest?.started, role: "review", failed: false });
  });

  it("reads nothing on a machine with no foreman folder", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-card-runs-none-"));
    const { run, data } = cardRuns(home);
    expect(run.stderr).toBe("");
    expect(data).toEqual({ runs: [], lines: [] });
  });
});
