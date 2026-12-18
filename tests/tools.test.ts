import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function drive<T>(probe: unknown): T {
  const out = execFileSync("python3", [path.join(ROOT, "tests", "tools.driver.py")], {
    cwd: ROOT,
    input: JSON.stringify(probe),
    encoding: "utf8",
  });
  return JSON.parse(out) as T;
}

const ps = (...lines: string[]) => lines.join("\n");
const proc = (pid: number, etime: string, command: string) => `${pid} ${etime} ${command}`;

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

function home(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-tools-"));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return dir;
}
const jsonl = (...rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;

describe("tool_rows", () => {
  it("shows a Claude Code session in a card worktree as one live agent run", () => {
    const cwd = "/home/me/code/collector/.worktrees/build-21";
    expect(
      drive<Run[]>({
        fn: "rows",
        ps: ps(proc(4242, "01:12", "/home/me/.local/bin/claude --print hi")),
        facts: { 4242: { cwd, branch: "agent/21", root: cwd } },
        models: [["claude", cwd, { model: "claude-opus-5-5" }]],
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
      drive<Run[]>({
        fn: "rows",
        ps: ps(
          proc(100, "00:30", "/usr/bin/node /usr/lib/node_modules/@openai/codex/bin/codex.js"),
          proc(101, "00:29", "/home/me/.codex/bin/codex-x86_64-unknown-linux-musl"),
        ),
        facts: {
          100: { cwd, branch: "main", root: cwd },
          101: { cwd, branch: "main", root: cwd },
        },
        models: [["codex", cwd, { model: "gpt-5-codex" }]],
      }),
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
      drive<Run[]>({
        fn: "rows",
        ps: ps(proc(7, "10:00", "claude")),
        facts: { 7: { cwd: "/home/me/code/collector/lib", branch: "agent/21", root: "/home/me/code/collector" } },
        models: [],
      }),
    ).toEqual([{ type: "agent", name: "Claude Code", kind: "session", repo: "collector", card: 21, seconds: 600 }]);
  });
  it("shows a session outside any repo as no repo, not as an error", () => {
    expect(
      drive<Run[]>({
        fn: "rows",
        ps: ps(proc(55, "00:05", "/home/me/.local/bin/claude")),
        facts: { 55: { cwd: "/home/me", branch: null, root: null } },
        models: [],
      }),
    ).toEqual([{ type: "agent", name: "Claude Code", kind: "session", repo: null, card: null, seconds: 5 }]);
  });
  it("leaves every other process alone", () => {
    expect(
      drive<Run[]>({
        fn: "rows",
        ps: ps(
          proc(9, "10:00", "/usr/bin/python3 /home/me/code/agent-stack/foreman/foreman.py"),
          proc(8, "00:10", "/bin/bash -lc claude"),
          proc(6, "00:01", "/home/me/.local/bin/claudette notes"),
          proc(5, "00:02", "codex-notes --watch"),
        ),
        facts: {},
        models: [],
      }),
    ).toEqual([]);
  });
  it("shows no row for Claude Code's own helper processes", () => {
    const rows = drive<Run[]>({
      fn: "rows",
      ps: ps(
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
      facts: {
        3101: { cwd: "/Users/me/code/collector", branch: "main", root: "/Users/me/code/collector" },
        3102: { cwd: "/Users/me/code/situation", branch: "main", root: "/Users/me/code/situation" },
        3103: { cwd: "/Users/me", branch: null, root: null },
      },
      models: [],
    });
    expect(rows).toHaveLength(3);
    expect(rows).toEqual([
      expect.objectContaining({ name: "Claude Code", repo: null, seconds: 40 }),
      expect.objectContaining({ name: "Claude Code", repo: "collector", seconds: 60 }),
      expect.objectContaining({ name: "Claude Code", repo: "situation", seconds: 50 }),
    ]);
  });
  it("shows every Claude Code session in one folder as its own row", () => {
    const home = { cwd: "/Users/me", branch: null, root: null };
    const rows = drive<Run[]>({
      fn: "rows",
      ps: ps(
        proc(98789, "1-10:01:43", "claude"),
        proc(
          3294,
          "03:57:18",
          "/opt/homebrew/Caskroom/claude-code/2.1.310/claude --session-id 6350761a --agent claude",
        ),
        proc(3295, "03:57:18", "/opt/homebrew/Caskroom/claude-code/2.1.310/claude --session-id b2d240e2 --resume x"),
        proc(3296, "03:57:18", "claude --bg-pty-host /tmp/claude/p.sock 190 46 -- /opt/homebrew/bin/claude"),
      ),
      facts: { 98789: home, 3294: home, 3295: home, 3296: home },
      models: [["claude", "/Users/me", { model: "claude-opus-5-5" }]],
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.seconds).sort((a, b) => a - b)).toEqual([14238, 14238, 122503]);
    expect(rows.every((r) => r.name === "Claude Code" && r.repo === null && r.model === "claude-opus-5-5")).toBe(true);
  });
  it("marks a session that runs inside tmux, the pane's shell and the server among its ancestors", () => {
    const cwd = "/home/me/code/collector/.worktrees/build-21";
    expect(
      drive<Run[]>({
        fn: "rows",
        ps: ps(
          proc(1000, "2-03:00:00", "tmux new-session -A -s Work"),
          proc(2000, "01:12", "/bin/bash -l"),
          proc(2001, "01:12", "/home/me/.local/bin/claude"),
        ),
        facts: { 2001: { cwd, branch: "agent/21", root: cwd } },
        models: [],
        parents: { 2001: "2000", 2000: "1000", 1000: "1" },
      }),
    ).toEqual([
      { type: "agent", name: "Claude Code", kind: "session", repo: "collector", card: 21, seconds: 72, tmux: true },
    ]);
  });
  it("leaves a session in a plain terminal unmarked, and one under a program only named after tmux", () => {
    const rows = drive<Run[]>({
      fn: "rows",
      ps: ps(
        proc(3000, "1-00:00:00", "/usr/sbin/sshd: me@pts/0"),
        proc(3001, "00:20", "/home/me/.local/bin/claude"),
        proc(3100, "00:30", "/home/me/bin/tmux-notes --watch"),
        proc(3101, "00:30", "claude"),
      ),
      facts: {
        3001: { cwd: "/Users/me", branch: null, root: null },
        3101: { cwd: "/Users/me", branch: null, root: null },
      },
      models: [],
      parents: { 3001: "3000", 3000: "1", 3101: "3100", 3100: "1" },
    });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.tmux === undefined)).toBe(true);
  });
});

describe("worktree_rows", () => {
  interface WorktreeRow {
    repo: string;
    kind: string;
    card: number;
    type: string;
    name: string;
    seconds: number;
    port?: number;
  }
  const worktree = "/home/me/code/collector/.worktrees/build-25";
  const bunStart = proc(
    9001,
    "01:20:30",
    `/bin/bash -lc cd ${worktree} && COLLECTOR_CONFIG=/tmp/collector-fixture.json COLLECTOR_PORT=4123 /home/me/.bun/bin/bun start`,
  );

  it("shows a process left in a card worktree as a leftover, named after the program it runs", () => {
    expect(drive<WorktreeRow[]>({ fn: "worktrees", ps: ps(bunStart), ports: { 9001: [4123] } })).toEqual([
      { repo: "collector", kind: "leftover", card: 25, type: "leftover", name: "bun start", seconds: 4830, port: 4123 },
    ]);
  });
  it("never names a leftover after the work script, and names the program under an interpreter", () => {
    const rows = drive<WorktreeRow[]>({
      fn: "worktrees",
      ps: ps(
        proc(9002, "10:00", `/usr/bin/node ${worktree}/node_modules/next/dist/server/next-server`),
        proc(9005, "09:59", "/home/me/code/collector/.worktrees/build-26/next-server"),
      ),
    });
    expect(rows.map((r) => [r.name, r.type, r.card])).toEqual([
      ["node next-server", "leftover", 25],
      ["next-server", "leftover", 26],
    ]);
    expect(rows.map((r) => r.type)).not.toContain("script");
  });
  it("names the row after the oldest process of the worktree, with the port the child under it listens on", () => {
    const rows = drive<WorktreeRow[]>({
      fn: "worktrees",
      ps: ps(bunStart, proc(9003, "01:20:29", "next-server (v16.4.2)")),
      ports: { 9003: [4123] },
      children: { 9001: ["9003"] },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "bun start", seconds: 4830, port: 4123 });
  });
  it("reads the program out of the wrapper a builder's shell leaves behind", () => {
    const rows = drive<WorktreeRow[]>({
      fn: "worktrees",
      ps: ps(
        proc(9006, "03:54:44", `script -a -q -e -c cd ${worktree} && COLLECTOR_PORT=4123 /home/me/.bun/bin/bun start`),
      ),
    });
    expect(rows[0]).toMatchObject({ name: "bun start", repo: "collector", card: 25, seconds: 14084 });
  });
  it("shows no port for a leftover the machine shows no listener for", () => {
    const rows = drive<WorktreeRow[]>({ fn: "worktrees", ps: ps(bunStart) });
    expect(rows[0]).not.toHaveProperty("port");
  });
  it("leaves the worktree the work script says it is on now to the script's own step row", () => {
    expect(
      drive<WorktreeRow[]>({
        fn: "worktrees",
        ps: ps(bunStart),
        steps: [{ repo: "collector", card: 25, step: "verifying", since: 1792955413, pid: 68439 }],
      }),
    ).toEqual([]);
  });
  it("leaves the worktree a verify run is on to the verify row", () => {
    expect(
      drive<WorktreeRow[]>({
        fn: "worktrees",
        ps: ps(bunStart),
        verifying: [["collector", "build", 25]],
      }),
    ).toEqual([]);
  });
  it("is the agent's own row while a Hermes agent works in the worktree", () => {
    expect(
      drive<WorktreeRow[]>({
        fn: "worktrees",
        ps: ps(
          proc(
            9004,
            "00:12",
            `script -a -q -e -c /home/me/.local/bin/hermes -p collector-builder chat -Q --yolo -q 'work only in ${worktree}'`,
          ),
        ),
      }),
    ).toEqual([{ repo: "collector", kind: "build", card: 25, type: "agent", name: "collector-builder", seconds: 12 }]);
  });
  it("leaves a process outside any card worktree alone", () => {
    expect(
      drive<WorktreeRow[]>({
        fn: "worktrees",
        ps: ps(
          proc(9, "10:00", "/usr/bin/python3 /home/me/code/agent-stack/foreman/foreman.py"),
          proc(8, "00:10", "/home/me/.bun/bin/bun start"),
        ),
      }),
    ).toEqual([]);
  });
});

describe("crew slot kinds", () => {
  it("leaves session and leftover out of crew slot kinds", () => {
    expect(drive<string[]>({ fn: "crew_kinds" })).toEqual(["leftover", "session"]);
  });
});

describe("tool_sessions", () => {
  it("skips the pids another reader already shows, so one run is not two rows", () => {
    const line = proc(987654, "07:30", "claude -p 'day 1 of 14'");
    expect(drive<Run[]>({ fn: "sessions", ps: ps(line) })).toEqual([
      { repo: null, kind: "session", card: null, seconds: 450, type: "agent", name: "Claude Code" },
    ]);
    expect(drive<Run[]>({ fn: "sessions", ps: ps(line), skip: ["987654"] })).toEqual([]);
  });
  it("carries the tmux marker through, so the reader the page reads says it too", () => {
    expect(
      drive<Run[]>({
        fn: "sessions",
        ps: ps(proc(1000, "2-03:00:00", "tmux new-session -A -s Work"), proc(987654, "07:30", "claude")),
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
    expect(drive({ fn: "cwd_lsof", pid: 4242, lsof })).toBe("/home/me/code/collector/.worktrees/build-21");
  });
  it("leaves the folder unknown when lsof says nothing, and when a machine has no lsof", () => {
    expect(drive({ fn: "cwd_lsof", pid: 4242, lsof: "" })).toBe(null);
    expect(drive({ fn: "cwd_lsof", pid: 4242, lsof_error: "lsof: command not found" })).toBe(null);
  });
});

describe("session_place", () => {
  it("reads the repo and the card from a card worktree's path, however deep the session sits", () => {
    expect(
      drive({
        fn: "place",
        cwd: "/home/me/code/collector/.worktrees/build-21/components",
        branch: "agent/21",
        root: "/home/me/code/collector/.worktrees/build-21",
      }),
    ).toEqual(["collector", 21]);
  });
  it("names the repo of a plain checkout, with no card on a normal branch", () => {
    expect(
      drive({ fn: "place", cwd: "/home/me/code/situation", branch: "main", root: "/home/me/code/situation" }),
    ).toEqual(["situation", null]);
  });
  it("is no repo outside one", () => {
    expect(drive({ fn: "place", cwd: "/Users/me", branch: null, root: null })).toEqual([null, null]);
  });
});

describe("claude_model", () => {
  const cwd = "/home/me/code/collector";
  const transcript = path.join(".claude", "projects", "-home-me-code-collector", "s1.jsonl");

  it("reads the model the folder's transcript recorded", () => {
    const dir = home({
      [transcript]: jsonl({ message: { model: "claude-sonnet-4-5" } }, { message: { model: "claude-opus-5-5" } }),
    });
    expect(drive({ fn: "claude_model", home: dir, cwd })).toEqual({ model: "claude-opus-5-5" });
  });
  it("skips Claude Code's own <synthetic> placeholder and keeps the model that ran", () => {
    const dir = home({
      [transcript]: jsonl({ message: { model: "claude-opus-5-5" } }, { message: { model: "<synthetic>" } }),
    });
    expect(drive({ fn: "claude_model", home: dir, cwd })).toEqual({ model: "claude-opus-5-5" });
  });
  it("reads the newest transcript when the folder holds several", () => {
    const dir = home({ [transcript]: jsonl({ message: { model: "claude-sonnet-4-5" } }) });
    fs.utimesSync(path.join(dir, transcript), new Date(1000), new Date(1000));
    fs.writeFileSync(
      path.join(path.dirname(path.join(dir, transcript)), "s2.jsonl"),
      jsonl({ message: { model: "claude-opus-5-5" } }),
    );
    expect(drive({ fn: "claude_model", home: dir, cwd })).toEqual({ model: "claude-opus-5-5" });
  });
  it("is blank for a folder Claude Code wrote no transcript for", () => {
    expect(drive({ fn: "claude_model", home: home({}), cwd: "/home/me/nowhere" })).toEqual({});
  });
});

describe("codex_model", () => {
  const cwd = "/home/me/code/situation";
  const rollout = path.join(".codex", "sessions", "2026", "10", "23", "rollout-2026-10-23T10-00-00-abc.jsonl");

  it("reads the model the rollout for that folder recorded", () => {
    const dir = home({
      [rollout]: jsonl(
        { type: "session_meta", payload: { id: "abc", cwd, git: { branch: "main" } } },
        { type: "turn_context", payload: { model: "gpt-5-codex", cwd } },
      ),
    });
    expect(drive({ fn: "codex_model", home: dir, cwd })).toEqual({ model: "gpt-5-codex" });
  });
  it("is blank for another folder's rollout, so a session is never shown another session's model", () => {
    const dir = home({
      [rollout]: jsonl(
        { type: "session_meta", payload: { cwd: "/home/me/elsewhere" } },
        { type: "turn_context", payload: { model: "gpt-5-codex" } },
      ),
    });
    expect(drive({ fn: "codex_model", home: dir, cwd })).toEqual({});
  });
});

describe("pi sessions", () => {
  it("shows a Pi session as one Pi row, and not the claude -p it starts under itself for the Claude subscription", () => {
    expect(
      drive<Run[]>({
        fn: "sessions",
        ps: ps(
          proc(500, "11:42", "pi"),
          proc(501, "04:18", "/opt/homebrew/bin/claude -p --model default --input-format stream-json"),
          proc(502, "01:14", "/opt/homebrew/bin/claude -p --model default --input-format stream-json"),
        ),
        parents: { 501: "500", 502: "500" },
      }),
    ).toEqual([{ repo: null, kind: "session", card: null, seconds: 702, type: "agent", name: "Pi" }]);
  });
  it("carries the tmux pane of a Collector card session, so its card link attaches to the row", () => {
    const command =
      "pi --provider claude-code --model claude-opus-5-5 --session-dir /Users/me/.pi/agent/sessions/collector/pane-12 'Work on card acme/app#7'";
    expect(drive<Run[]>({ fn: "sessions", ps: ps(proc(500, "00:30", command)), parents: { 500: "1" } })).toContainEqual(
      {
        repo: null,
        kind: "session",
        card: null,
        seconds: 30,
        type: "agent",
        name: "Pi",
        pane: "%12",
      },
    );
  });
  it("shows no row for a Claude Code session the Claude desktop app keeps open", () => {
    expect(
      drive<Run[]>({
        fn: "sessions",
        ps: ps(
          proc(
            700,
            "03:07:01",
            "/Users/me/Library/Application Support/Claude/claude-code/2.1.335/b86f1352acdc/claude.app/Contents/MacOS/claude --output-format stream-json --verbose --input-format stream-json --model=claude-opus-5-5",
          ),
        ),
        parents: { 700: "699" },
      }),
    ).toEqual([]);
  });
  it("shows no row for the headless Claude runs a tool starts through the Claude Agent SDK", () => {
    expect(
      drive<Run[]>({
        fn: "sessions",
        ps: ps(
          proc(
            86166,
            "02:52",
            "/Users/me/.hermes/foreman/deepsec-639-wt/beacon/.deepsec/node_modules/.pnpm/@anthropic-ai+claude-agent-sdk-darwin-arm64@0.3.336/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude --output-format stream-json --verbose --input-format stream-json",
          ),
        ),
        parents: { 86166: "71061" },
      }),
    ).toEqual([]);
  });
  it("shows no row for a coding tool with no terminal, since only a person at a terminal runs an interactive session", () => {
    expect(
      drive<Run[]>({
        fn: "sessions",
        ps: ps(
          proc(800, "02:52", "/opt/some-tool/bin/claude --output-format stream-json"),
          proc(801, "02:52", "codex exec scan"),
          proc(802, "11:42", "pi"),
        ),
        ttys: { 800: "??", 801: "?", 802: "ttys003" },
        parents: { 800: "1", 801: "1", 802: "1" },
      }),
    ).toEqual([{ repo: null, kind: "session", card: null, seconds: 702, type: "agent", name: "Pi" }]);
  });
  it("still shows a claude -p that no Pi session started", () => {
    expect(drive<Run[]>({ fn: "sessions", ps: ps(proc(600, "00:10", "claude -p hi")), parents: { 600: "1" } })).toEqual(
      [{ repo: null, kind: "session", card: null, seconds: 10, type: "agent", name: "Claude Code" }],
    );
  });
});

describe("pi_model", () => {
  const cwd = "/home/me";
  const file = path.join(".pi", "agent", "sessions", "--home-me--", "s1.jsonl");

  it("reads the model the provider reported, over Pi's own `default`, and names the Claude subscription", () => {
    const dir = home({
      [file]: jsonl(
        { type: "model_change", provider: "claude-code", modelId: "default" },
        { type: "message", message: { role: "assistant", model: "default", provider: "claude-code" } },
        { details: { message: { model: "claude-opus-5-5" } } },
      ),
    });
    expect(drive({ fn: "pi_model", home: dir, cwd })).toEqual({
      model: "claude-opus-5-5",
      provider: "Claude subscription",
    });
  });
  it("is blank for a folder Pi wrote no session for", () => {
    expect(drive({ fn: "pi_model", home: home({}), cwd: "/home/me/nowhere" })).toEqual({});
  });
});

describe("profile_fallbacks", () => {
  it("reads every fallback provider from a Hermes config.yaml, in order", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fallbacks-"));
    const file = path.join(dir, "config.yaml");
    fs.writeFileSync(
      file,
      [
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
    );
    expect(drive<string[]>({ fn: "profile_fallbacks", path: file })).toEqual(["kimi-coding", "minimax"]);
    fs.writeFileSync(file, "model:\n  provider: nous\nfallback_providers: []\n");
    expect(drive<string[]>({ fn: "profile_fallbacks", path: file })).toEqual([]);
  });
});

type StepRow = Record<string, unknown>;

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
    expect(drive<StepRow[]>({ fn: "steps", steps: [step({ wait })], now: NOW })).toEqual([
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
      drive<StepRow[]>({
        fn: "steps",
        found: [{ key: ["collector", "build", 220], row: agent }],
        steps: [step({ wait })],
        now: NOW,
      }),
    ).toEqual([{ ...agent, wait }]);
  });
  it("drops a wait whose retry time has passed, or one that names nothing", () => {
    for (const w of [{ ...wait, until: NOW - 1 }, { until: NOW + 60 }, "GitHub"])
      expect(drive<StepRow[]>({ fn: "steps", steps: [step({ wait: w })], now: NOW })[0]).not.toHaveProperty("wait");
  });
});
