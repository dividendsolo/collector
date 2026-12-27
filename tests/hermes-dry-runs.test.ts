import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { folder, read } from "./ask";

const live = vi.hoisted(() => ({ state: null as any }));
vi.mock("@/components/data", () => ({
  useLive: () => ({ state: live.state }),
  useApi: () => ({ data: undefined }),
}));

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], {
  encoding: "utf8",
}).stdout.trim();

const JOB = {
  id: "job-weekly",
  name: "Weekly Web Analytics",
  schedule: { display: "0 9 * * 1" },
  state: "scheduled",
  enabled: true,
  script: "~/.hermes/scripts/cron-weekly-analytics.sh",
  no_agent: true,
  last_run_at: "2026-12-16T11:30:00+00:00",
  last_status: "ok",
  failure_streak: 0,
};

const REAL_RUN = {
  at: "2026-12-16T11:30:00+00:00",
  finished: "2026-12-16T11:30:12+00:00",
  status: "completed",
  error: "",
  delivery: null,
};

const COUNTED = { "job-weekly": [1, 1, 0] };
const RUNS = { "job-weekly": [REAL_RUN] };

const REPORT = {
  job: "cron-weekly-analytics.sh",
  dry_run: true,
  at: "2026-12-16T11:45:00Z",
  ok: true,
  effects: [
    { kind: "email", target: "owner@example.com", detail: "Weekly Web Analytics: 2026-12-09 to 2026-12-16" },
    { kind: "file", target: "~/.hermes/briefs/2026-12-16-weekly.md", detail: "write the brief" },
  ],
};

const report = (over: Record<string, unknown> = {}) => ({ ...REPORT, ...over });

const home = (reports: Record<string, unknown> = {}) =>
  folder(
    Object.fromEntries(
      Object.entries(reports).map(([name, body]) => [
        `dry-runs/${name}`,
        { content: typeof body === "string" ? body : JSON.stringify(body) },
      ]),
    ),
    ".hermes",
  );

const gathered = (at: string, script: string): string[] =>
  (read("hermes_jobs", { fn: "report_paths", args: [at, script], unpack: false }) as string[]).map((file) =>
    fs.readFileSync(file, "utf8"),
  );

const scriptFacts = (script: string) => ({
  script_path: `/scripts/${script.split("/").pop()}`,
  script_body: "#!/bin/sh\n",
  script_chars: 10,
  script_lines: 1,
});

interface Case {
  at: string;
  listed?: Record<string, unknown>[];
  counts?: Record<string, number[]>;
  runs?: Record<string, unknown[]>;
  details?: Record<string, unknown>;
}

const jobs = (c: Case) => {
  const listed = c.listed ?? [JOB];
  const details =
    c.details ??
    Object.fromEntries(
      listed.map((job) => [
        job.id,
        { script: scriptFacts(String(job.script ?? "")), reports: gathered(c.at, String(job.script ?? "")) },
      ]),
    );
  return read("hermes_jobs", {
    args: ["default", listed, c.counts ?? COUNTED, c.runs ?? RUNS, details],
  }) as any[];
};

describe("the Hermes jobs reader", () => {
  it("reads a job's report under its dry_runs, apart from its runs and counts", () => {
    const at = home({ "cron-weekly-analytics.sh/2026-12-16T11-45-00Z.json": REPORT });
    const [job] = jobs({ at });
    expect(job.dry_runs).toEqual([REPORT]);
    expect(job.runs).toEqual([REAL_RUN]);
    expect(job.runs_1h).toBe(1);
    expect(job.runs_24h).toBe(1);
    expect(job.fails_24h).toBe(0);
    expect(job.last_run_at).toBe(JOB.last_run_at);
    expect(job.last_status).toBe(JOB.last_status);
    expect(job.failure_streak).toBe(0);
    expect(job.script_path).toBe("/scripts/cron-weekly-analytics.sh");
    expect(job.scheduler).toBe("Hermes");
  });

  it("names the default profile's scheduler, and names a profile's own beside it", () => {
    const [row] = read("hermes_jobs", { args: ["builder", [JOB], COUNTED, RUNS, {}] }) as any[];
    expect(row.scheduler).toBe("Hermes (builder)");
    expect(row.dry_runs).toEqual([]);
  });

  it("shows the Dry run badge and its effect rows on the job page", async () => {
    const at = home({ "cron-weekly-analytics.sh/2026-12-16T11-45-00Z.json": REPORT });
    const rows = jobs({ at });
    live.state = { at: 0, machines: [{ name: "workmac", tz: "America/New_York", jobs: rows }] };
    const { JobPage } = await import("@/components/cron");
    const html = renderToStaticMarkup(createElement(JobPage, { machine: "workmac", id: JOB.id }));
    expect(html).toContain("Dry runs");
    expect(html).toContain('class="pill cron-pill card-tip-pill journey-pill network-pill pages-pill projects-pill running-pill waiting-pill dry">Dry run</span>');
    expect(html).toContain("owner@example.com");
    expect(html).toContain("Weekly Web Analytics: 2026-12-09 to 2026-12-16");
    expect(html).toContain("~/.hermes/briefs/2026-12-16-weekly.md");
    expect(html).toContain("write the brief");
  });

  it("keeps the newest ten reports per job, newest first", () => {
    const files: Record<string, unknown> = {};
    for (let hour = 0; hour < 12; hour++) {
      const stamp = String(hour).padStart(2, "0");
      files[`cron-weekly-analytics.sh/2026-12-16T${stamp}-00-00Z.json`] = report({ at: `2026-12-16T${stamp}:00:00Z` });
    }
    const [job] = jobs({ at: home(files) });
    expect(job.dry_runs).toHaveLength(10);
    expect(job.dry_runs.map((d: any) => d.at)).toEqual(
      Array.from({ length: 10 }, (_, i) => `2026-12-16T${String(11 - i).padStart(2, "0")}:00:00Z`),
    );
  });

  it("attaches reports only to the job whose script matches, and skips bad files", () => {
    const other = { ...JOB, id: "job-other", name: "Other", script: "~/.hermes/scripts/other.sh" };
    const at = home({
      "cron-weekly-analytics.sh/ok.json": REPORT,
      "cron-weekly-analytics.sh/broken.json": "{",
      "cron-weekly-analytics.sh/wrong-job.json": report({ job: "other.sh" }),
      "cron-weekly-analytics.sh/no-at.json": report({ at: 123 }),
      "cron-weekly-analytics.sh/not-a-dry-run.json": report({ dry_run: false }),
      "cron-weekly-analytics.sh/.hidden.json": REPORT,
      "cron-weekly-analytics.sh/notes.txt": "not a report",
      "other.sh/.hidden.json": REPORT,
    });
    const rows = jobs({ at, listed: [JOB, other] });
    expect(rows[0].dry_runs).toEqual([REPORT]);
    expect(rows[1].dry_runs).toEqual([]);
  });

  it("carries the log a failed run left, and leaves a passing job's row without one", () => {
    const other = {
      ...JOB,
      id: "job-other",
      name: "Other",
      script: "~/.hermes/scripts/other.sh",
      last_status: "failed",
    };
    const details = {
      "job-weekly": { log: { log_path: "~/.hermes/cron/output/job-weekly/x.md", last_output: "read ok" } },
      "job-other": { log: { log_path: "~/.hermes/cron/output/job-other/y.md", last_output: "boom" } },
    };
    const rows = jobs({ at: home(), listed: [JOB, other], details, counts: {}, runs: {} });
    expect(rows[0].log_path).toBeUndefined();
    expect(rows[0].last_output).toBeUndefined();
    expect(rows[1].log_path).toBe("~/.hermes/cron/output/job-other/y.md");
    expect(rows[1].last_output).toBe("boom");
  });
});

const machine = (listed: string | null) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-jobs-")));
  const bin = path.join(base, "bin");
  const cron = path.join(base, "home", ".hermes", "cron");
  fs.mkdirSync(bin);
  fs.mkdirSync(cron, { recursive: true });
  fs.symlinkSync(PYTHON, path.join(bin, "python3"));
  if (listed === null) fs.mkdirSync(path.join(cron, "jobs.json"));
  else fs.writeFileSync(path.join(cron, "jobs.json"), listed);
  return spawnSync(PYTHON, ["-S", path.join(ROOT, "collect.py")], {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: bin, HOME: path.join(base, "home"), NODE_ENV: "test" },
  });
};

describe("collect.py's read of a profile's jobs.json", () => {
  it("fails the machine read on a jobs.json that is not JSON, as before the readers split", () => {
    const run = machine('{"jobs": [');
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("jobs.json is not JSON");
  });

  it("fails the machine read on a jobs.json it cannot read", () => {
    const run = machine(null);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("jobs.json");
  });

  it("reads a jobs.json with an empty job list as no jobs and no error", () => {
    const run = machine('{"jobs": []}');
    expect(run.stderr).toBe("");
    expect(JSON.parse(run.stdout).jobs).toEqual([]);
  });
});
