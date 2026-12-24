import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { failingJobs, status } from "@/lib/format";
import { debugPrompt } from "@/lib/server/debug-fix";
import { fixedJobsOrNone, markJobFixed, withFixedJobs } from "@/lib/server/fixed-jobs";
import { warnings } from "@/lib/server/warnings";

const RUN = "2026-11-02T13:21:52+00:00";
const base = { github: {}, cfg: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
const machines = (over: object = {}): any[] => [
  {
    name: "buildbox",
    ok: true,
    jobs: [
      {
        id: "abc",
        name: "Lead Watch",
        enabled: true,
        last_status: "error",
        last_error: "boom",
        last_run_at: RUN,
        ...over,
      },
    ],
  },
];
const rows = (list: any[]) => warnings({ ...base, machines: list }).filter((w) => w.group === "jobs");

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fixed-jobs-"));
  file = path.join(dir, "fixed-jobs.json");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const mark = { machine: "buildbox", id: "abc", run: RUN };
const seen = (list: any[]): any[] => withFixedJobs(list, fixedJobsOrNone(file));

describe("a failed job marked fixed", () => {
  it("leaves Priority tasks and the Cron Jobs count, and reads Fixed", () => {
    expect(rows(seen(machines()))).toHaveLength(1);
    expect(markJobFixed(machines(), mark, file)).toEqual({ ok: true });
    const list = seen(machines());
    expect(rows(list)).toEqual([]);
    expect(status(list[0].jobs[0])).toBe("Fixed");
    expect(failingJobs(list[0].jobs, [])).toEqual([]);
  });

  it("comes back when a later run fails", () => {
    markJobFixed(machines(), mark, file);
    const list = seen(machines({ last_run_at: "2026-11-03T13:21:52+00:00" }));
    expect(rows(list)).toHaveLength(1);
    expect(status(list[0].jobs[0])).toBe("Failed");
  });

  it("refuses a run that is not the job's last one, a run that passed and an unknown job", () => {
    expect(markJobFixed(machines({ last_run_at: "2026-11-03T13:21:52+00:00" }), mark, file).ok).toBe(false);
    expect(markJobFixed(machines({ last_status: "ok" }), mark, file).ok).toBe(false);
    expect(markJobFixed(machines(), { ...mark, id: "nope" }, file).ok).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it("keeps every row when the file is broken, and does not write over it", () => {
    fs.writeFileSync(file, "{");
    expect(rows(seen(machines()))).toHaveLength(1);
    expect(() => markJobFixed(machines(), mark, file)).toThrow(/does not parse/);
  });
});

describe("the Fix session's prompt", () => {
  const machine = { machine: "buildbox", ssh: "user@buildbox", local: false };

  it("gives the command that marks that one run fixed", () => {
    const prompt = debugPrompt(machine, { id: "abc", name: "Lead Watch", last_run_at: RUN }, {});
    expect(prompt).toContain("/api/job-fixed");
    expect(prompt).toContain(`-d '${JSON.stringify(mark)}'`);
  });

  it("gives none for a job with no recorded run", () => {
    expect(debugPrompt(machine, { id: "abc", name: "Lead Watch" }, {})).not.toContain("job-fixed");
  });
});
