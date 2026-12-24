import path from "node:path";
import { describe, expect, it } from "vitest";
import { ask, folder } from "./ask";

const ps = (...lines: string[]) => lines.join("\n");
const proc = (pid: number, etime: string, command: string) => `${pid} ${etime} ${command}`;

const rows = (out: string, kwargs: Record<string, unknown> = {}) =>
  ask("tools", { fn: "rows", args: [out], kwargs }).value as Run[];
const worktrees = (out: string, kwargs: Record<string, unknown> = {}) =>
  ask("tools", { fn: "worktrees", args: [out], kwargs }).value as WorktreeRow[];
const sessions = (out: string, kwargs: Record<string, unknown> = {}) =>
  ask("tools", { fn: "sessions", args: [out], kwargs }).value as Run[];
const steps = (probe: Record<string, unknown>) => ask("tools", { fn: "steps", ...probe }).value as StepRow[];

interface Run {
  type: string;
  name: string;
  kind: string;
  repo: string | null;
  card: number | null;
  seconds: number;
  model?: string;
  tmux?: boolean;
}

interface WorktreeRow {
  repo: string;
  kind: string;
  card: number;
  type: string;
  name: string;
  seconds: number;
  port?: number;
}

type StepRow = Record<string, unknown>;

const jsonl = (...rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;

describe("tool_rows", () => {
  it("shows a Claude Code session in a card worktree as one live agent run", () => {
    const cwd = "/home/me/code/collector/.worktrees/build-21";
    expect(
      rows(ps(proc(4242, "01:12", "/home/me/.local/bin/claude --print hi")), {
        facts: { 4242: [cwd, "agent/21", cwd] },
        models: [[["claude", cwd], { model: "claude-opus-5-5" }]],
      }),
    ).toEqual([
      {
        type: "agent",
        name: "Claude Code",
        kind: "session",
        repo: "collector",
        card: 21,
        seconds: 72,
        model: "claude-opus-5-5",
      },
    ]);
  });
  it("counts the Codex shim and the binary under it as one session, its own model on the row", () => {
    const cwd = "/home/me/code/situation";
    expect(
      rows(
        ps(
          proc(100, "00:30", "/usr/bin/node /usr/lib/node_modules/@openai/codex/bin/codex.js"),
          proc(101, "00:29", "/home/me/.codex/bin/codex-x86_64-unknown-linux-musl"),
        ),
        {
          facts: { 100: [cwd, "main", cwd], 101: [cwd, "main", cwd] },
          models: [[["codex", cwd], { model: "gpt-5-codex" }]],
        },
      ),
    ).toEqual([
      {
        type: "agent",
        name: "Codex",
        kind: "session",
        repo: "situation",
        card: null,
        seconds: 30,
        model: "gpt-5-codex",
      },
    ]);
  });
  it("cards a session on an agent/<n> branch, and leaves the model blank when none was recorded", () => {
    expect(
      rows(ps(proc(7, "10:00", "claude")), {
        facts: { 7: ["/home/me/code/collector/lib", "agent/21", "/home/me/code/collector"] },
        models: [],
      }),
    ).toEqual([{ type: "agent", name: "Claude Code", kind: "session", repo: "collector", card: 21, seconds: 600 }]);
  });
  it("shows a session outside any repo as no repo, not as an error", () => {
    expect(
      rows(ps(proc(55, "00:05", "/home/me/.local/bin/claude")), {
        facts: { 55: ["/home/me", null, null] },
        models: [],
      }),
    ).toEqual([{ type: "agent", name: "Claude Code", kind: "session", repo: null, card: null, seconds: 5 }]);
  });
  it("leaves every other process alone", () => {
    expect(
      rows(
        ps(
          proc(9, "10:00", "/usr/bin/python3 /home/me/code/agent-stack/foreman/foreman.py"),
          proc(8, "00:10", "/bin/bash -lc claude"),
          proc(6, "00:01", "/home/me/.local/bin/claudette notes"),
          proc(5, "00:02", "codex-notes --watch"),
        ),
        { facts: {}, models: [] },
      ),
    ).toEqual([]);
  });
  it("shows no row for Claude Code's own helper processes", () => {
    const found = rows(
      ps(
        proc(
          3001,
          "3-04:00:00",
          "/Users/me/.local/bin/claude daemon run --json-path /tmp/claude/d.json --origin service",
        ),
        proc(3002, "3-04:00:00", "claude daemon run --json-path /tmp/claude/d.json"),
        proc(
          3003,
          "00:31",
          "claude bg-pty-host --bg-pty-host /tmp/claude/p1.sock 200 50 -- /Users/me/.local/bin/claude",
        ),
        proc(
          3004,
          "00:31",
          "/Users/me/.local/bin/claude --bg-pty-host /tmp/claude/p2.sock 200 50 -- /Users/me/.local/bin/claude",
        ),
        proc(3005, "00:12", "claude bg-spare --bg-spare /tmp/claude/s1.sock"),
        proc(3006, "00:12", "/Users/me/.local/bin/claude --bg-spare /tmp/claude/s2.sock"),
        proc(3007, "00:11", "claude bg-spare"),
        proc(3008, "00:10", "/Users/me/.local/bin/claude daemon run --daemon-worker"),
        proc(3101, "01:00", "/Users/me/.local/bin/claude"),
        proc(3102, "00:50", "/Users/me/.local/bin/claude --session-id 9e2b7c"),
        proc(3103, "00:40", "/Users/me/.local/bin/claude -p restart the daemon"),
      ),
      {
        facts: {
          3101: ["/Users/me/code/collector", "main", "/Users/me/code/collector"],
          3102: ["/Users/me/code/situation", "main", "/Users/me/code/situation"],
          3103: ["/Users/me", null, null],
        },
        models: [],
      },
    );
    expect(found).toHaveLength(3);
    expect(found).toEqual([
      expect.objectContaining({ name: "Claude Code", repo: null, seconds: 40 }),
      expect.objectContaining({ name: "Claude Code", repo: "collector", seconds: 60 }),
      expect.objectContaining({ name: "Claude Code", repo: "situation", seconds: 50 }),
    ]);
  });
  it("shows every Claude Code session in one folder as its own row", () => {
    const home = ["/Users/me", null, null];
    const found = rows(
      ps(
        proc(98789, "1-10:01:43", "claude"),
        proc(
          3294,
          "03:57:18",
          "/opt/homebrew/Caskroom/claude-code/2.1.310/claude --session-id 6350761a --agent claude",
        ),
        proc(3295, "03:57:18", "/opt/homebrew/Caskroom/claude-code/2.1.310/claude --session-id b2d240e2 --resume x"),
        proc(3296, "03:57:18", "claude --bg-pty-host /tmp/claude/p.sock 190 46 -- /opt/homebrew/bin/claude"),
      ),
      {
        facts: { 98789: home, 3294: home, 3295: home, 3296: home },
        models: [[["claude", "/Users/me"], { model: "claude-opus-5-5" }]],
      },
    );
    expect(found).toHaveLength(3);
    expect(found.map((r) => r.seconds).sort((a, b) => a - b)).toEqual([14238, 14238, 122503]);
    expect(found.every((r) => r.name === "Claude Code" && r.repo === null && r.model === "claude-opus-5-5")).toBe(true);
  });
  it("marks a session that runs inside tmux, the pane's shell and the server among its ancestors", () => {
    const cwd = "/home/me/code/collector/.worktrees/build-21";
    expect(
      rows(
        ps(
          proc(1000, "2-03:00:00", "tmux new-session -A -s Work"),
          proc(2000, "01:12", "/bin/bash -l"),
          proc(2001, "01:12", "/home/me/.local/bin/claude"),
        ),
        {
          facts: { 2001: [cwd, "agent/21", cwd] },
          models: [],
          parents: { 2001: "2000", 2000: "1000", 1000: "1" },
        },
      ),
    ).toEqual([
      { type: "agent", name: "Claude Code", kind: "session", repo: "collector", card: 21, seconds: 72, tmux: true },
    ]);
  });
  it("leaves a session in a plain terminal unmarked, and one under a program only named after tmux", () => {
    const found = rows(
      ps(
        proc(3000, "1-00:00:00", "/usr/sbin/sshd: me@pts/0"),
        proc(3001, "00:20", "/home/me/.local/bin/claude"),
        proc(3100, "00:30", "/home/me/bin/tmux-notes --watch"),
        proc(3101, "00:30", "claude"),
      ),
      {
        facts: { 3001: ["/Users/me", null, null], 3101: ["/Users/me", null, null] },
        models: [],
        parents: { 3001: "3000", 3000: "1", 3101: "3100", 3100: "1" },
      },
    );
    expect(found).toHaveLength(2);
    expect(found.every((r) => r.tmux === undefined)).toBe(true);
  });
});

describe("worktree_rows", () => {
  const worktree = "/home/me/code/collector/.worktrees/build-25";
  const bunStart = proc(
    9001,
    "01:20:30",
    `/bin/bash -lc cd ${worktree} && COLLECTOR_CONFIG=/tmp/collector-fixture.json COLLECTOR_PORT=4123 /home/me/.bun/bin/bun start`,
  );

  it("shows a process left in a card worktree as a leftover, named after the program it runs", () => {
    expect(worktrees(ps(bunStart), { ports: { 9001: [4123] } })).toEqual([
      { repo: "collector", kind: "leftover", card: 25, type: "leftover", name: "bun start", seconds: 4830, port: 4123 },
    ]);
  });
  it("never names a leftover after the work script, and names the program under an interpreter", () => {
    const found = worktrees(
      ps(
        proc(9002, "10:00", `/usr/bin/node ${worktree}/node_modules/next/dist/server/next-server`),
        proc(9005, "09:59", "/home/me/code/collector/.worktrees/build-26/next-server"),
      ),
    );
    expect(found.map((r) => [r.name, r.type, r.card])).toEqual([
      ["node next-server", "leftover", 25],
      ["next-server", "leftover", 26],
    ]);
    expect(found.map((r) => r.type)).not.toContain("script");
  });
  it("names the row after the oldest process of the worktree, with the port the child under it listens on", () => {
    const found = worktrees(ps(bunStart, proc(9003, "01:20:29", "next-server (v16.4.2)")), {
      ports: { 9003: [4123] },
      children: { 9001: ["9003"] },
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "bun start", seconds: 4830, port: 4123 });
  });
  it("reads the program out of the wrapper a builder's shell leaves behind", () => {
    const found = worktrees(
      ps(
        proc(9006, "03:54:44", `script -a -q -e -c cd ${worktree} && COLLECTOR_PORT=4123 /home/me/.bun/bin/bun start`),
      ),
    );
    expect(found[0]).toMatchObject({ name: "bun start", repo: "collector", card: 25, seconds: 14084 });
  });
  it("shows no port for a leftover the machine shows no listener for", () => {
    const found = worktrees(ps(bunStart));
    expect(found[0]).not.toHaveProperty("port");
  });
  it("leaves the worktree the work script says it is on now to the script's own step row", () => {
    expect(
      worktrees(ps(bunStart), {
        steps: [{ repo: "collector", card: 25, step: "verifying", since: 1792955413, pid: 68439 }],
      }),
    ).toEqual([]);
  });
  it("leaves the worktree a verify run is on to the verify row", () => {
    expect(worktrees(ps(bunStart), { verifying: [["collector", "build", 25]] })).toEqual([]);
  });
  it("is the agent's own row while a Hermes agent works in the worktree", () => {
    expect(
      worktrees(
        ps(
          proc(
            9004,
            "00:12",
            `script -a -q -e -c /home/me/.local/bin/hermes -p collector-builder chat -Q --yolo -q 'work only in ${worktree}'`,
          ),
        ),
      ),
    ).toEqual([{ repo: "collector", kind: "build", card: 25, type: "agent", name: "collector-builder", seconds: 12 }]);
  });
  it("leaves a process outside any card worktree alone", () => {
    expect(
      worktrees(
        ps(
          proc(9, "10:00", "/usr/bin/python3 /home/me/code/agent-stack/foreman/foreman.py"),
          proc(8, "00:10", "/home/me/.bun/bin/bun start"),
        ),
      ),
    ).toEqual([]);
  });
});

describe("crew slot kinds", () => {
  it("leaves session and leftover out of crew slot kinds", () => {
    expect(ask("tools", { fn: "crew_kinds", args: [] }).value).toEqual(["leftover", "session"]);
  });
});

describe("tool_sessions", () => {
  it("skips the pids another reader already shows, so one run is not two rows", () => {
    const line = proc(987654, "07:30", "claude -p 'day 1 of 14'");
    expect(sessions(ps(line))).toEqual([
      { repo: null, kind: "session", card: null, seconds: 450, type: "agent", name: "Claude Code" },
    ]);
    expect(sessions(ps(line), { skip: ["987654"] })).toEqual([]);
  });
  it("carries the tmux marker through, so the reader the page reads says it too", () => {
    expect(
      sessions(ps(proc(1000, "2-03:00:00", "tmux new-session -A -s Work"), proc(987654, "07:30", "claude")), {
        parents: { 987654: "1000", 1000: "1" },
      }),
    ).toEqual([
      { repo: null, kind: "session", card: null, seconds: 450, type: "agent", name: "Claude Code", tmux: true },
    ]);
  });
});

describe("process_cwd", () => {
  const lsof = "p4242\nn/home/me/code/collector/.worktrees/build-21\n";

  it("reads the folder out of lsof where there is no /proc", () => {
    expect(ask("tools", { fn: "cwd_lsof", args: [lsof] }).value).toBe("/home/me/code/collector/.worktrees/build-21");
  });
  it("leaves the folder unknown when lsof says nothing, and when a machine has no lsof", () => {
    expect(ask("tools", { fn: "cwd_lsof", args: [""] }).value).toBe(null);
    expect(ask("tools", { fn: "cwd_lsof", args: ["", "lsof: command not found"] }).value).toBe(null);
  });
});

describe("session_place", () => {
  it("reads the repo and the card from a card worktree's path, however deep the session sits", () => {
    expect(
      ask("tools", {
        fn: "place",
        args: [
          "/home/me/code/collector/.worktrees/build-21/components",
          "agent/21",
          "/home/me/code/collector/.worktrees/build-21",
        ],
      }).value,
    ).toEqual(["collector", 21]);
  });
  it("names the repo of a plain checkout, with no card on a normal branch", () => {
    expect(
      ask("tools", { fn: "place", args: ["/home/me/code/situation", "main", "/home/me/code/situation"] }).value,
    ).toEqual(["situation", null]);
  });
  it("is no repo outside one", () => {
    expect(ask("tools", { fn: "place", args: ["/Users/me", null, null] }).value).toEqual([null, null]);
  });
});

describe("claude_model", () => {
  const cwd = "/home/me/code/collector";
  const transcript = path.join(".claude", "projects", "-home-me-code-collector", "s1.jsonl");
  const model = (cwd: string, home: string) => ask("tools", { fn: "claude_model", args: [cwd, home] }).value;

  it("reads the model the folder's transcript recorded", () => {
    const dir = folder({
      [transcript]: {
        content: jsonl({ message: { model: "claude-sonnet-4-5" } }, { message: { model: "claude-opus-5-5" } }),
      },
    });
    expect(model(cwd, dir)).toEqual({ model: "claude-opus-5-5" });
  });
  it("skips Claude Code's own <synthetic> placeholder and keeps the model that ran", () => {
    const dir = folder({
      [transcript]: {
        content: jsonl({ message: { model: "claude-opus-5-5" } }, { message: { model: "<synthetic>" } }),
      },
    });
    expect(model(cwd, dir)).toEqual({ model: "claude-opus-5-5" });
  });
  it("reads the newest transcript when the folder holds several", () => {
    const dir = folder({
      [transcript]: { content: jsonl({ message: { model: "claude-sonnet-4-5" } }), mtime: 1000 },
      [path.join(path.dirname(transcript), "s2.jsonl")]: {
        content: jsonl({ message: { model: "claude-opus-5-5" } }),
      },
    });
    expect(model(cwd, dir)).toEqual({ model: "claude-opus-5-5" });
  });
  it("is blank for a folder Claude Code wrote no transcript for", () => {
    expect(model("/home/me/nowhere", folder({}))).toEqual({});
  });
});

describe("codex_model", () => {
  const cwd = "/home/me/code/situation";
  const rollout = path.join(".codex", "sessions", "2026", "10", "23", "rollout-2026-10-23T10-00-00-abc.jsonl");
  const model = (cwd: string, home: string) => ask("tools", { fn: "codex_model", args: [cwd, home] }).value;

  it("reads the model the rollout for that folder recorded", () => {
    const dir = folder({
      [rollout]: {
        content: jsonl(
          { type: "session_meta", payload: { id: "abc", cwd, git: { branch: "main" } } },
          { type: "turn_context", payload: { model: "gpt-5-codex", cwd } },
        ),
      },
    });
    expect(model(cwd, dir)).toEqual({ model: "gpt-5-codex" });
  });
  it("is blank for another folder's rollout, so a session is never shown another session's model", () => {
    const dir = folder({
      [rollout]: {
        content: jsonl(
          { type: "session_meta", payload: { cwd: "/home/me/elsewhere" } },
          { type: "turn_context", payload: { model: "gpt-5-codex" } },
        ),
      },
    });
    expect(model(cwd, dir)).toEqual({});
  });
});

describe("pi sessions", () => {
  it("shows a Pi session as one Pi row, and not the claude -p it starts under itself for the Claude subscription", () => {
    expect(
      sessions(
        ps(
          proc(500, "11:42", "pi"),
          proc(501, "04:18", "/opt/homebrew/bin/claude -p --model default --input-format stream-json"),
          proc(502, "01:14", "/opt/homebrew/bin/claude -p --model default --input-format stream-json"),
        ),
        { parents: { 501: "500", 502: "500" } },
      ),
    ).toEqual([{ repo: null, kind: "session", card: null, seconds: 702, type: "agent", name: "Pi" }]);
  });
  it("carries the tmux pane of a Collector card session, so its card link attaches to the row", () => {
    const command =
      "pi --provider claude-code --model claude-opus-5-5 --session-dir /Users/me/.pi/agent/sessions/collector/pane-12 'Work on card acme/app#7'";
    expect(sessions(ps(proc(500, "00:30", command)), { parents: { 500: "1" } })).toContainEqual({
      repo: null,
      kind: "session",
      card: null,
      seconds: 30,
      type: "agent",
      name: "Pi",
      pane: "%12",
    });
  });
  it("shows no row for a Claude Code session the Claude desktop app keeps open", () => {
    expect(
      sessions(
        ps(
          proc(
            700,
            "03:07:01",
            "/Users/me/Library/Application Support/Claude/claude-code/2.1.335/b86f1352acdc/claude.app/Contents/MacOS/claude --output-format stream-json --verbose --input-format stream-json --model=claude-opus-5-5",
          ),
        ),
        { parents: { 700: "699" } },
      ),
    ).toEqual([]);
  });
  it("shows no row for the headless Claude runs a tool starts through the Claude Agent SDK", () => {
    expect(
      sessions(
        ps(
          proc(
            86166,
            "02:52",
            "/Users/me/.hermes/foreman/deepsec-639-wt/beacon/.deepsec/node_modules/.pnpm/@anthropic-ai+claude-agent-sdk-darwin-arm64@0.3.336/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude --output-format stream-json --verbose --input-format stream-json",
          ),
        ),
        { parents: { 86166: "71061" } },
      ),
    ).toEqual([]);
  });
  it("shows no row for a coding tool with no terminal, since only a person at a terminal runs an interactive session", () => {
    expect(
      sessions(
        ps(
          proc(800, "02:52", "/opt/some-tool/bin/claude --output-format stream-json"),
          proc(801, "02:52", "codex exec scan"),
          proc(802, "11:42", "pi"),
        ),
        { ttys: { 800: "??", 801: "?", 802: "ttys003" }, parents: { 800: "1", 801: "1", 802: "1" } },
      ),
    ).toEqual([{ repo: null, kind: "session", card: null, seconds: 702, type: "agent", name: "Pi" }]);
  });
  it("keeps a session when the tty read has no line for its pid, and drops only one ps reports with no terminal", () => {
    expect(
      sessions(ps(proc(810, "02:52", "claude --resume"), proc(811, "02:52", "codex")), {
        ttys: { 811: "??" },
        parents: { 810: "1", 811: "1" },
      }),
    ).toEqual([{ repo: null, kind: "session", card: null, seconds: 172, type: "agent", name: "Claude Code" }]);
  });
  it("still shows a claude -p that no Pi session started", () => {
    expect(sessions(ps(proc(600, "00:10", "claude -p hi")), { parents: { 600: "1" } })).toEqual([
      { repo: null, kind: "session", card: null, seconds: 10, type: "agent", name: "Claude Code" },
    ]);
  });
});

describe("pi_model", () => {
  const cwd = "/home/me";
  const file = path.join(".pi", "agent", "sessions", "--home-me--", "s1.jsonl");

  it("reads the model the provider reported, over Pi's own `default`, and names the Claude subscription", () => {
    const dir = folder({
      [file]: {
        content: jsonl(
          { type: "model_change", provider: "claude-code", modelId: "default" },
          { type: "message", message: { role: "assistant", model: "default", provider: "claude-code" } },
          { details: { message: { model: "claude-opus-5-5" } } },
        ),
      },
    });
    expect(ask("tools", { fn: "pi_model", args: [cwd, dir] }).value).toEqual({
      model: "claude-opus-5-5",
      provider: "Claude subscription",
    });
  });
  it("is blank for a folder Pi wrote no session for", () => {
    expect(ask("tools", { fn: "pi_model", args: ["/home/me/nowhere", folder({})] }).value).toEqual({});
  });
});

describe("profile_fallbacks", () => {
  it("reads every fallback provider from a Hermes config.yaml, in order", () => {
    const dir = folder({
      "config.yaml": {
        content: [
          "model:",
          "  default: deepseek/deepseek-v4.1-flash",
          "  provider: nous",
          "fallback_providers:",
          "  - provider: kimi-coding",
          "    model: kimi-k3",
          "  - provider: minimax",
          "    model: MiniMax-M3",
          "toolsets:",
          "  - hermes-cli",
          "",
        ].join("\n"),
      },
    });
    expect(ask("tools", { fn: "profile_fallbacks", args: [path.join(dir, "config.yaml")] }).value).toEqual([
      "kimi-coding",
      "minimax",
    ]);
    expect(ask("tools", { fn: "profile_fallbacks", args: [path.join(folder({}), "config.yaml")] }).value).toEqual([]);
  });
});

describe("a foreman run waiting on GitHub (collector#220)", () => {
  const NOW = 1794933000;
  const wait = { on: "GitHub", why: "rate limit", until: NOW + 480 };
  const step = (extra: object = {}) => ({
    repo: "collector",
    card: 220,
    step: "opening the PR",
    since: NOW - 600,
    pid: 1,
    ...extra,
  });
  it("puts the step file's wait on the script's own row", () => {
    expect(steps({ args: [[], [step({ wait })], NOW] })).toEqual([
      {
        repo: "collector",
        kind: "opening the PR",
        card: 220,
        type: "script",
        name: "work script",
        seconds: 600,
        stepSeconds: 600,
        wait,
      },
    ]);
  });
  it("puts it on the agent's row when an agent works the card", () => {
    const agent = {
      repo: "collector",
      kind: "build",
      card: 220,
      type: "agent",
      name: "collector-builder",
      seconds: 90,
    };
    expect(
      steps({
        args: [[agent], [step({ wait })], NOW],
      }),
    ).toEqual([{ ...agent, wait }]);
  });
  it("drops a wait whose retry time has passed, or one that names nothing", () => {
    for (const w of [{ ...wait, until: NOW - 1 }, { until: NOW + 60 }, "GitHub"])
      expect(steps({ args: [[], [step({ wait: w })], NOW] })[0]).not.toHaveProperty("wait");
  });
});
