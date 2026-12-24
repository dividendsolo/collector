import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PYTHON = execFileSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();

const ENDED = Date.parse("2026-12-09T13:39:50Z") / 1000;

const times = (log: string | null, interval: number | null, running = false) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-launchd-"));
  const file = path.join(dir, "job.log");
  if (log !== null) {
    fs.writeFileSync(file, log);
    fs.utimesSync(file, ENDED, ENDED);
  }
  const code = [
    "import json, sys",
    `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
    "import collect",
    `print(json.dumps(collect.launchd_times([${JSON.stringify(file)}], ${interval ?? "None"}, ${running ? "True" : "False"})))`,
  ].join("\n");
  return JSON.parse(execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8" }));
};

describe("a launchd job's last and next run, read from the start line its log writes (the owner, 2026-12-09)", () => {
  const log = [
    "2026-12-09T11:47:08Z waiter run started",
    "Waiting: 1. Checked: 1. Left: 0.",
    "2026-12-09T12:49:12Z waiter run started",
    "I changed no card, label or file.",
    "",
  ].join("\n");

  it("takes the newest start line as the last run, and counts the next from the end of that run, as launchd does", () => {
    expect(times(log, 3600)).toEqual({
      last_run_at: "2026-12-09T12:49:12+00:00",
      next_run_at: "2026-12-09T14:39:50+00:00",
      failure_streak: null,
    });
  });

  it("gives a run that is going no next start", () => {
    expect(times(log, 3600, true)).toEqual({ last_run_at: "2026-12-09T12:49:12+00:00", failure_streak: null });
  });

  it("gives the last run alone to a job with no interval", () => {
    expect(times(log, null)).toEqual({ last_run_at: "2026-12-09T12:49:12+00:00", failure_streak: null });
  });

  it("gives nothing when the log has no start line or does not exist", () => {
    expect(times("no times here\n", 60)).toEqual({});
    expect(times(null, 60)).toEqual({});
  });
});

describe("a launchd job's failures in a row are not known, so its failure is never hidden (the owner, 2026-12-16)", () => {
  it("says the streak is not known for a job whose log has a run, so one exit code raises it", () => {
    const log = ["2026-12-16T20:53:04Z waiter run started", "KeyError: 'status'", ""].join("\n");
    expect(times(log, 3600)).toHaveProperty("failure_streak", null);
  });
});
