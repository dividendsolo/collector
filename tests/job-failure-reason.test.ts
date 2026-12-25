import path from "node:path";
import { describe, expect, it } from "vitest";
import { warnings } from "@/lib/server/warnings";
import { ask, folder } from "./ask";

interface Case {
  files?: Record<string, { content: string }>;
  job: Record<string, unknown>;
  script?: string;
}

interface Answer {
  log?: string;
  last_output?: string;
}

const told = (c: Case): { home: string; value: Answer; reason: string | null } => {
  const home = folder(c.files ?? {}, ".hermes");
  const answered = ask("job_log", { args: [home, c.job, c.script ?? ""] });
  return { home, value: answered.value as Answer, reason: answered.reason };
};

const RUN_DOC = (body: string) =>
  [
    "# Cron Job: collector-oss-release",
    "",
    "**Job ID:** 8f1c",
    "**Run Time:** 2026-12-14 09:30:12",
    "**Mode:** no_agent (script)",
    "**Status:** script failed",
    "",
    body,
    "",
  ].join("\n");

const WRAPPER = [
  'REPO="${OSS_RELEASE_REPO:-$HOME/code/collector}"',
  'LOG="${OSS_RELEASE_LOG:-$HOME/.hermes/logs/oss-release.log}"',
  'exec "$HOME/.bun/bin/bun" "$REPO/oss/release.ts" --publish >>"$LOG" 2>&1',
  "",
].join("\n");

const OSS_LOG = [
  "oss-release: 2026-12-14T09:30:03Z main -> .artifacts/oss-release-7f2",
  "  internal-names pass  0 hit(s)",
  "  gitleaks       pass  0 findings",
  "  trufflehog     pass  0 findings",
  "  images         FAIL  11 hit(s)",
  "    docs/551/inbox-1440x900.png: text names buildbox",
  "    docs/563/after-work.png: text names workmac",
  "oss-release: 1 check(s) failed. Nothing was pushed.",
  "Stopped: 11 screenshots show your machine names. Nothing was published.",
  "",
].join("\n");

const LOG_LINES = OSS_LOG.trimEnd()
  .split("\n")
  .map((line) => line.trim());

const RUN = (home: string) => path.join(home, "cron", "output", "8f1c", "2026-12-14_09-30-12.md");

describe("the job log reader", () => {
  it("reads the log a failed wrapper script writes, when its run output holds only the exit code", () => {
    const { home, value } = told({
      files: {
        "cron/output/8f1c/2026-12-14_09-30-12.md": { content: RUN_DOC("Script exited with code 1") },
        "logs/oss-release.log": { content: OSS_LOG },
      },
      job: { id: "8f1c", last_status: "error", last_error: "Script exited with code 1" },
      script: WRAPPER,
    });
    expect(value).toEqual({ log: path.join(home, "logs", "oss-release.log"), last_output: LOG_LINES.join("\n") });
  });

  it("reads the reason out of the run output Hermes saved, without its header and labels", () => {
    const { home, value } = told({
      files: {
        "cron/output/8f1c/2026-12-14_09-30-12.md": {
          content: RUN_DOC("Script exited with code 1\nstderr:\nimages FAIL 11 hit(s)\nNothing was pushed."),
        },
      },
      job: { id: "8f1c", last_status: "error", last_error: "Script exited with code 1" },
    });
    expect(value).toEqual({
      log: RUN(home),
      last_output: "images FAIL 11 hit(s)\nNothing was pushed.",
    });
  });

  it("keeps a script's own stop line as the reason it failed", () => {
    const { home, value } = told({
      files: {
        "cron/output/8f1c/2026-12-14_09-30-12.md": { content: RUN_DOC("Script timed out after 300s") },
      },
      job: { id: "8f1c", last_status: "error", last_error: "Script timed out after 300s" },
    });
    expect(value).toEqual({
      log: RUN(home),
      last_output: "Script timed out after 300s",
    });
  });

  it("reads only the newest run when a wrapper's log holds two that close the same way", () => {
    const twoRuns = [
      "oss-release: HEAD -> /tmp/a",
      "images         FAIL  2 hit(s)",
      "docs/551/inbox-1440x900.png: text names buildbox",
      "oss-release: 1 check(s) failed. Nothing was pushed.",
      "oss-release: HEAD -> /tmp/b",
      "internal-names pass  352 text file(s), no hit",
      "images         FAIL  11 hit(s)",
      "docs/551/inbox-1440x900.png: text names buildbox",
      "oss-release: 1 check(s) failed. Nothing was pushed.",
      "",
    ].join("\n");
    const { value } = told({
      files: { "logs/oss-release.log": { content: twoRuns } },
      job: { id: "8f1c", last_status: "error" },
      script: WRAPPER,
    });
    expect(value.last_output).toBe(
      [
        "oss-release: HEAD -> /tmp/b",
        "internal-names pass  352 text file(s), no hit",
        "images         FAIL  11 hit(s)",
        "docs/551/inbox-1440x900.png: text names buildbox",
        "oss-release: 1 check(s) failed. Nothing was pushed.",
      ].join("\n"),
    );
  });

  it("reads only the lines after the last run header when a log opens each run with one", () => {
    const headed = [
      "===== ui-day 2026-12-23 09:00:00 =====",
      "ui-day 2026-12-23: 8 runs, 0 failed, 0 held over to the next day",
      "===== ui-day 2026-12-24 09:00:00 =====",
      "ui-day 2026-12-24: 5 runs, 1 failed, 0 held over to the next day",
      "analytics browser: FAILED: no findings.json in run, 29s",
      "",
    ].join("\n");
    const { value } = told({
      files: { "logs/oss-release.log": { content: headed } },
      job: { id: "8f1c", last_status: "error" },
      script: WRAPPER,
    });
    expect(value.last_output).toBe(
      [
        "ui-day 2026-12-24: 5 runs, 1 failed, 0 held over to the next day",
        "analytics browser: FAILED: no findings.json in run, 29s",
      ].join("\n"),
    );
  });

  it("names no file when a failed job left no output and its script names no log", () => {
    const { value, reason } = told({ job: { id: "8f1c", last_status: "error" } });
    expect(value).toEqual({});
    expect(reason).toContain("no run output");
  });
});

const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;

const job = {
  name: "collector-oss-release",
  id: "8f1c",
  enabled: true,
  script: "cron-oss-release.sh",
  last_status: "error",
  last_error: "Script exited with code 1",
  last_run_at: "2026-12-14T09:30:12+00:00",
  failure_streak: 3,
  log_path: "~/.hermes/logs/oss-release.log",
  last_output: LOG_LINES.join("\n"),
};

const row = (j: Record<string, unknown>, cfg: Record<string, unknown> = {}) =>
  warnings({ ...base, cfg, machines: [{ name: "buildbox", jobs: [{ ...j }] }] })[0];

describe("a failed job's row (collector#621)", () => {
  it("says which job, where, and the script's own reason", () => {
    expect(row(job).text).toBe(
      "Collector oss release failed on buildbox: 11 screenshots show your machine names. Nothing was published",
    );
  });

  it("puts what the job does, the error and its times in the hover", () => {
    const said = row(job, { jobs: { "collector-oss-release": "Weekly public release of Collector" } });
    expect(said.tip?.title).toBe(said.text);
    expect(said.tip?.text).toBe("11 screenshots show your machine names. Nothing was published.");
    expect(said.tip?.facts[0]).toEqual(["What it does", "Weekly public release of Collector"]);
    expect(said.tip?.facts.map(([label]) => label)).toEqual(["What it does", "Failed"]);
  });

  it("keeps raw output lines out of the row and shows the ones that name a failure in the hover", () => {
    const older = row({ ...job, last_output: LOG_LINES.slice(0, -1).join("\n") });
    expect(older.text).toBe("Collector oss release failed on buildbox: hover for the error");
    expect(older.tip?.text).toBe("images FAIL 11 hit(s); oss-release: 1 check(s) failed. Nothing was pushed");
  });

  it("says the job gave no reason when no line names a failure, with its last lines in the hover", () => {
    const quiet = row({ ...job, last_output: "building the tree\nchecking every file" });
    expect(quiet.text).toBe("Collector oss release failed on buildbox: it didn't say why");
    expect(quiet.tip?.text).toBe("building the tree; checking every file");
  });

  it("says the job gave no reason when it left nothing to read, and what the wrench does", () => {
    const silent = row({ ...job, last_output: "" });
    expect(silent.text).toBe("Collector oss release failed on buildbox: it didn't say why");
    expect(silent.tip?.text).toBe("Nothing in its output says why. The wrench opens a session that finds out.");
  });

  it("gives the row the reason from the failed step line, without its time or the run totals", () => {
    const said = row({
      ...job,
      name: "ui-day",
      last_error: "",
      last_output: [
        "ui-day 2026-12-23: 8 runs, 0 failed, 0 held over to the next day",
        "analytics browser: FAILED: no findings.json in run, 29s",
        "ui-day 2026-12-24: 5 runs, 1 failed, 0 held over to the next day",
      ].join("\n"),
    });
    expect(said.text).toBe("UI day failed on buildbox: no findings.json in run");
    expect(said.tip?.text).toBe("no findings.json in run");
  });

  it("keeps a specific failed-step reason as it is", () => {
    const said = row({
      ...job,
      name: "ui-day",
      last_error: "",
      last_output: "analytics browser: FAILED: Chromium isn't installed, 12s",
    });
    expect(said.text).toBe("UI day failed on buildbox: chromium isn't installed");
  });

  it("does not read 0 failed or a totals line as a failure", () => {
    const totals = row({
      ...job,
      last_output: "ui-day 2026-12-24: 5 runs, 0 failed, 0 held over to the next day",
    });
    expect(totals.text).toBe("Collector oss release failed on buildbox: it didn't say why");
    const zero = row({ ...job, last_output: "0 failed" });
    expect(zero.text).toBe("Collector oss release failed on buildbox: it didn't say why");
  });

  it.each([
    ["cannot reach github.com", "cannot reach github.com"],
    ["Script timed out after 300s", "it timed out"],
    ["interrupted", "it was interrupted partway"],
  ])("gives the reason in %j in plain words", (last_error, why) => {
    expect(row({ ...job, last_output: "", last_error }).text).toBe(`Collector oss release failed on buildbox: ${why}`);
  });
});

describe("a launchd job that fails is raised (the owner, 2026-12-16)", () => {
  it("raises a failed launchd job whose streak is not known, so a crash every hour is never hidden", () => {
    const launchd = { ...job, scheduler: "launchd", last_status: "exit 1", failure_streak: null };
    expect(row(launchd)?.group).toBe("jobs");
  });

  it("raises the first failure of a job that counts its streak", () => {
    expect(row({ ...job, failure_streak: 1 })?.group).toBe("jobs");
  });
});
