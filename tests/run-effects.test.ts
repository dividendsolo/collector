import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { ask, read } from "./ask";

const PROFILE = "/work/.hermes";

interface Effects {
  cards: { repo: string | null; card: number | null; action: string }[];
  emails: { subject: string; to: string }[];
  commits: { action: string; what: string }[];
  files: string[];
}

interface Run {
  at: string;
  finished: string | null;
  status: string;
  effects?: Effects;
}

interface Read {
  runs: Record<string, Run[]>;
}

const call = (name: string, args: Record<string, unknown>) => ({
  id: `call_${name}`,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

const calls = (...items: [string, Record<string, unknown>][]) =>
  items.map(([name, args]) => JSON.stringify([call(name, args)]));

const START = new Date(2026, 11, 1, 10, 0, 0);
const started = START.toISOString();

interface Case {
  sessions?: {
    id: string;
    source?: string;
    cwd?: string;
    started_at?: number;
    prompt?: string;
    tool_calls?: unknown[];
  }[];
  executions?: {
    job_id: string;
    claimed_at?: string;
    started_at?: string;
    finished_at?: string;
    status?: string;
    error?: string;
    delivery_outcome?: string;
  }[];
  prompts?: Record<string, string>;
}

const runsOf = (spec: Case): Read => {
  const user = mkdtempSync(path.join(os.tmpdir(), "run-effects-"));
  const home = path.join(user, ".hermes");
  mkdirSync(home);
  const shown = (value?: string) =>
    value === undefined ? null : value.replace("<home>", home).replace("<user>", user);
  const statePath = path.join(home, "state.db");
  const executionsPath = path.join(home, "executions.db");
  const state = new DatabaseSync(statePath);
  state.exec("create table sessions (id text primary key, source text, cwd text, started_at real)");
  state.exec(
    "create table messages (id integer primary key autoincrement, session_id text, role text, content text, " +
      "tool_call_id text, tool_calls text, tool_name text, timestamp real, active integer default 1)",
  );
  for (const session of spec.sessions ?? []) {
    state
      .prepare("insert into sessions values (?, ?, ?, ?)")
      .run(session.id, session.source ?? "cron", shown(session.cwd), session.started_at ?? 0);
    if (session.prompt !== undefined) {
      state
        .prepare("insert into messages (session_id, role, content, timestamp) values (?, 'user', ?, -1)")
        .run(session.id, shown(session.prompt));
    }
    for (const [i, toolCall] of (session.tool_calls ?? []).entries()) {
      state
        .prepare("insert into messages (session_id, role, tool_calls, timestamp) values (?, 'assistant', ?, ?)")
        .run(session.id, shown(JSON.stringify([toolCall])), i);
    }
  }
  state.close();
  const executions = new DatabaseSync(executionsPath);
  executions.exec(
    "create table executions (job_id text, claimed_at text, started_at text, finished_at text, status text, " +
      "error text, delivery_outcome text)",
  );
  for (const execution of spec.executions ?? []) {
    executions
      .prepare("insert into executions values (?, ?, ?, ?, ?, ?, ?)")
      .run(
        execution.job_id,
        execution.claimed_at ?? null,
        execution.started_at ?? null,
        execution.finished_at ?? null,
        execution.status ?? "completed",
        execution.error ?? "",
        execution.delivery_outcome ?? null,
      );
  }
  executions.close();
  return {
    runs: read("run_effects", {
      fn: "read_runs",
      args: [executionsPath],
      kwargs: { state_db: statePath, prompts: spec.prompts ?? {} },
    }) as Record<string, Run[]>,
  };
};

const caseSpec = {
  sessions: [
    {
      id: "cron_job1_20261201_100000",
      cwd: "/work/repo",
      started_at: START.getTime() / 1000,
      tool_calls: [
        call("terminal", { command: "status set example-project#584 ready-for-agent" }),
        call("terminal", { command: "inbox-send --source builder --to owner 'The brief is ready'" }),
        call("terminal", { command: "git commit -m 'Show a finished run its effects'" }),
        call("write_file", { path: "/work/outside/note.md", content: "outside" }),
        call("patch", { path: "/work/repo/src/inside.ts", old_string: "a", new_string: "b" }),
      ],
    },
    {
      id: "cron_job1_20261101_090000",
      cwd: "/work/empty",
      started_at: new Date(2026, 10, 1, 9, 0, 0).getTime() / 1000,
      tool_calls: [],
    },
  ],
  executions: [
    {
      job_id: "job1",
      claimed_at: started,
      started_at: started,
      finished_at: new Date(START.getTime() + 60_000).toISOString(),
      status: "completed",
    },
    {
      job_id: "job2",
      claimed_at: started,
      started_at: started,
      finished_at: new Date(START.getTime() + 60_000).toISOString(),
      status: "completed",
    },
  ],
};

const allRuns = runsOf(caseSpec);

describe("the run effects reader", () => {
  it("finds the card status change, the email and the commit, and the file outside the workspace", () => {
    const answered = ask("run_effects", {
      args: [
        calls(
          ["terminal", { command: "status set example-project#584 ready-for-agent" }],
          ["terminal", { command: "inbox-send --source builder --to owner 'The brief is ready'" }],
          ["terminal", { command: "git commit -m 'Show a finished run its effects'" }],
          ["write_file", { path: "/work/outside/note.md", content: "outside" }],
          ["patch", { path: "/work/repo/src/inside.ts", old_string: "a", new_string: "b" }],
        ),
        "/work/repo",
        PROFILE,
      ],
    });
    expect(answered.value).toEqual({
      cards: [{ repo: "example-project", card: 584, action: "set" }],
      emails: [{ subject: "The brief is ready", to: "owner" }],
      commits: [{ action: "commit", what: "Show a finished run its effects" }],
      files: ["/work/outside/note.md"],
    });
    expect(answered.reason).toBeNull();
  });

  it("gives four empty lists for a session with no tool calls", () => {
    expect(read("run_effects", { args: [[], "/work/empty", PROFILE] })).toEqual({
      cards: [],
      emails: [],
      commits: [],
      files: [],
    });
  });

  it("leaves out writes under the run's own profile home when the session has no cwd", () => {
    const out = read("run_effects", {
      args: [
        calls(
          ["write_file", { path: `${PROFILE}/cache/scratch/count.py`, content: "probe" }],
          ["patch", { path: `${PROFILE}/cache/scratch/st.py`, old_string: "a", new_string: "b" }],
          ["write_file", { path: `${PROFILE}/profiles/other/notes.md`, content: "another profile" }],
          ["write_file", { path: "/work/outside/report.md", content: "outside" }],
        ),
        "",
        PROFILE,
      ],
    }) as Effects;
    expect(out.files).toEqual([`${PROFILE}/profiles/other/notes.md`, "/work/outside/report.md"]);
  });

  it("counts a write under the user's home as outside when the session's cwd is that home", () => {
    const out = read("run_effects", {
      args: [
        calls(
          ["write_file", { path: `${os.homedir()}/code/x/report.md`, content: "report" }],
          ["write_file", { path: `${PROFILE}/cache/scratch/probe.py`, content: "probe" }],
        ),
        os.homedir(),
        PROFILE,
      ],
    }) as Effects;
    expect(out.files).toEqual([`${os.homedir()}/code/x/report.md`]);
  });

  it("does not count / as the run's workspace either", () => {
    const out = read("run_effects", {
      args: [calls(["write_file", { path: "/work/outside/report.md", content: "report" }]), "/", PROFILE],
    }) as Effects;
    expect(out.files).toEqual(["/work/outside/report.md"]);
  });

  it("reads a gh issue comment, a push, a PR and a Resend payload too", () => {
    const out = read("run_effects", {
      args: [
        calls(
          ["terminal", { command: "gh issue comment 42 -R example/project --body 'done'" }],
          ["terminal", { command: "git push origin agent/584" }],
          ["terminal", { command: "gh pr create --title 'Show run effects' --body x" }],
          [
            "terminal",
            {
              command:
                'curl -X POST https://api.resend.com/emails -d \'{"to":"owner@example.org","subject":"Run done"}\'',
            },
          ],
        ),
        "/work/repo",
        PROFILE,
      ],
    }) as Effects;
    expect(out.cards).toEqual([{ repo: "example/project", card: 42, action: "comment" }]);
    expect(out.commits).toEqual([
      { action: "push", what: "origin agent/584" },
      { action: "pr", what: "Show run effects" },
    ]);
    expect(out.emails).toEqual([{ subject: "Run done", to: "owner@example.org" }]);
  });

  it("names a gh issue's card only from a bare number or an /issues/ link, not any /<digits> in the command", () => {
    const out = read("run_effects", {
      args: [
        calls(
          ["terminal", { command: "gh issue comment --repo o/r --body-file /tmp/notes/3.md 5" }],
          ["terminal", { command: 'gh issue create -R o/r --title t --body "see https://github.com/o/r/pull/7"' }],
        ),
        "/work/repo",
        PROFILE,
      ],
    }) as Effects;
    expect(out.cards).toEqual([
      { repo: "o/r", card: 5, action: "comment" },
      { repo: "o/r", card: null, action: "create" },
    ]);
  });

  it("counts a repeated effect once and stops each list at the limit it is given", () => {
    const out = read("run_effects", {
      args: [
        calls(
          ["terminal", { command: "git commit -m 'First'" }],
          ["terminal", { command: "git commit -m 'Second'" }],
          ["terminal", { command: "git commit -m 'Third'" }],
          ["terminal", { command: "git commit -m 'First'" }],
        ),
        "/work/repo",
        PROFILE,
        2,
      ],
    }) as Effects;
    expect(out.commits).toEqual([
      { action: "commit", what: "First" },
      { action: "commit", what: "Second" },
    ]);
  });
});

describe("the recent runs read, which opens both databases itself", () => {
  it("attaches the effects to the matching finished run", () => {
    expect(allRuns.runs.job1[0].effects).toEqual({
      cards: [{ repo: "example-project", card: 584, action: "set" }],
      emails: [{ subject: "The brief is ready", to: "owner" }],
      commits: [{ action: "commit", what: "Show a finished run its effects" }],
      files: ["/work/outside/note.md"],
    });
  });

  it("leaves a run with no matching session without effects, so old runs do not break", () => {
    expect(allRuns.runs.job2[0]).not.toHaveProperty("effects");
  });

  it("matches a current local-<hash> cron session by its run's window, not another job's later session", () => {
    const at = (s: number) => new Date(START.getTime() + s * 1000);
    const out = runsOf({
      prompts: { jobA: "Check the example board", jobB: "Write the example digest" },
      sessions: [
        {
          id: "local-aaaa",
          cwd: "/work/a",
          started_at: at(1).getTime() / 1000,
          prompt: "[scheduled cron job]\n\nCheck the example board",
          tool_calls: [call("terminal", { command: "status close example-project#7" })],
        },
        {
          id: "local-bbbb",
          cwd: "/work/b",
          started_at: at(120).getTime() / 1000,
          prompt: "[scheduled cron job]\n\nWrite the example digest",
          tool_calls: [call("terminal", { command: "git commit -m 'Digest'" })],
        },
      ],
      executions: [
        { job_id: "jobA", started_at: at(0).toISOString(), finished_at: at(60).toISOString() },
        { job_id: "jobB", started_at: at(119).toISOString(), finished_at: at(180).toISOString() },
      ],
    });
    expect(out.runs.jobA[0].effects).toEqual({
      cards: [{ repo: "example-project", card: 7, action: "close" }],
      emails: [],
      commits: [],
      files: [],
    });
    expect(out.runs.jobB[0].effects?.commits).toEqual([{ action: "commit", what: "Digest" }]);
  });

  it("picks the session whose first user message holds the job's prompt when two start in one window", () => {
    const at = (s: number) => new Date(START.getTime() + s * 1000);
    const spec = (prompts: Record<string, string>) => ({
      prompts,
      sessions: [
        {
          id: "local-script",
          cwd: "/work/s",
          started_at: at(1).getTime() / 1000,
          prompt: "",
          tool_calls: [call("terminal", { command: "git push origin main" })],
        },
        {
          id: "local-agent",
          cwd: "/work/a",
          started_at: at(2).getTime() / 1000,
          prompt: "[scheduled cron job]\n\nCheck the example board",
          tool_calls: [call("terminal", { command: "status set example-project#9 ready-for-agent" })],
        },
      ],
      executions: [
        { job_id: "jobA", started_at: at(0).toISOString(), finished_at: at(60).toISOString() },
        { job_id: "jobS", started_at: at(0).toISOString(), finished_at: at(5).toISOString() },
      ],
    });
    const out = runsOf(spec({ jobA: "Check the example board" }));
    expect(out.runs.jobA[0].effects?.cards).toEqual([{ repo: "example-project", card: 9, action: "set" }]);
    expect(out.runs.jobS[0]).not.toHaveProperty("effects");
    const unsure = runsOf(spec({ jobA: "" }));
    expect(unsure.runs.jobA[0]).not.toHaveProperty("effects");
  });
});
