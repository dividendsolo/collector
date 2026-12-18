import { execFileSync } from "node:child_process";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const live = vi.hoisted(() => ({ state: null as any }));
vi.mock("@/components/data", () => ({
  useLive: () => ({ state: live.state }),
  useApi: () => ({ data: undefined }),
}));

const ROOT = process.cwd();
const NOW = "2026-12-16T12:00:00+00:00";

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

const REAL_RUN = [
  "job-weekly",
  "2026-12-16T11:30:00+00:00",
  "2026-12-16T11:30:00+00:00",
  "2026-12-16T11:30:12+00:00",
  "completed",
  null,
  null,
];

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

const read = (spec: Record<string, unknown>) =>
  JSON.parse(
    execFileSync("python3", [path.join(ROOT, "tests", "dry-runs.driver.py")], {
      cwd: ROOT,
      input: JSON.stringify(spec),
      encoding: "utf8",
    }),
  ) as any[];

describe("collect.py's dry-run reports", () => {
  it("reads one dry run under the job's dry_runs, apart from runs and counts", () => {
    const jobs = read({
      now: NOW,
      jobs: { jobs: [JOB] },
      executions: [REAL_RUN],
      dry_runs: { "cron-weekly-analytics.sh/2026-12-16T11-45-00Z.json": REPORT },
    });
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.dry_runs).toEqual([REPORT]);
    expect(job.runs).toEqual([
      {
        at: "2026-12-16T11:30:00+00:00",
        finished: "2026-12-16T11:30:12+00:00",
        status: "completed",
        error: "",
        delivery: null,
      },
    ]);
    expect(job.runs_1h).toBe(1);
    expect(job.runs_24h).toBe(1);
    expect(job.fails_24h).toBe(0);
    expect(job.last_run_at).toBe(JOB.last_run_at);
    expect(job.last_status).toBe("ok");
    expect(job.failure_streak).toBe(0);
  });

  it("shows the Dry run badge and its effect rows on the job page", async () => {
    const jobs = read({
      now: NOW,
      jobs: { jobs: [JOB] },
      executions: [REAL_RUN],
      dry_runs: { "cron-weekly-analytics.sh/2026-12-16T11-45-00Z.json": REPORT },
    });
    live.state = { at: 0, machines: [{ name: "workmac", tz: "America/New_York", jobs }] };
    const { JobPage } = await import("@/components/cron");
    const html = renderToStaticMarkup(createElement(JobPage, { machine: "workmac", id: JOB.id }));
    expect(html).toContain("Dry runs");
    expect(html).toContain('class="pill dry">Dry run</span>');
    expect(html).toContain("owner@example.com");
    expect(html).toContain("Weekly Web Analytics: 2026-12-09 to 2026-12-16");
    expect(html).toContain("~/.hermes/briefs/2026-12-16-weekly.md");
    expect(html).toContain("write the brief");
  });

  it("keeps the newest ten reports per job, newest first", () => {
    const files: Record<string, unknown> = {};
    for (let hour = 0; hour < 12; hour++)
      files[`cron-weekly-analytics.sh/2026-12-16T${String(hour).padStart(2, "0")}-00-00Z.json`] = report({
        at: `2026-12-16T${String(hour).padStart(2, "0")}:00:00Z`,
      });
    const jobs = read({ now: NOW, jobs: { jobs: [JOB] }, dry_runs: files });
    expect(jobs[0].dry_runs).toHaveLength(10);
    expect(jobs[0].dry_runs.map((d: any) => d.at)).toEqual(
      Array.from({ length: 10 }, (_, i) => `2026-12-16T${String(11 - i).padStart(2, "0")}:00:00Z`),
    );
  });

  it("attaches reports only to the job whose script matches, and skips bad files", () => {
    const other = { ...JOB, id: "job-other", name: "Other", script: "~/.hermes/scripts/other.sh" };
    const jobs = read({
      now: NOW,
      jobs: { jobs: [JOB, other] },
      dry_runs: {
        "cron-weekly-analytics.sh/ok.json": REPORT,
        "cron-weekly-analytics.sh/broken.json": "{",
        "cron-weekly-analytics.sh/wrong-job.json": report({ job: "other.sh" }),
        "cron-weekly-analytics.sh/no-at.json": report({ at: 123 }),
        "cron-weekly-analytics.sh/symlink.json": { ...REPORT, dry_run: false },
        "other.sh/.hidden.json": REPORT,
      },
    });
    expect(jobs[0].dry_runs).toEqual([REPORT]);
    expect(jobs[1].dry_runs).toEqual([]);
  });
});

const fails = (spec: Record<string, unknown>) => {
  try {
    read(spec);
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
  return null;
};

describe("collect.py's read of a profile's jobs.json", () => {
  it("fails the machine read on a jobs.json that is not JSON, as before the readers split", () => {
    expect(fails({ now: NOW, jobs_text: '{"jobs": [' })).toContain("jobs.json is not JSON");
  });

  it("fails the machine read on a jobs.json it cannot read", () => {
    expect(fails({ now: NOW, jobs_unreadable: true })).toContain("jobs.json");
  });

  it("reads a jobs.json with an empty job list as no jobs and no error", () => {
    expect(read({ now: NOW, jobs_text: '{"jobs": []}' })).toEqual([]);
  });
});
