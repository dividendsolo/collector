import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type PrioritySourceRow, p0Rows, triageRow } from "@/lib/priority";
import { readAgentSetting } from "@/lib/server/agents";
import {
  closeFixPane,
  debugPrompt,
  openDebugSession,
  openFixes,
  parseFixes,
  tmuxArgs,
  triageKey,
  triagePrompt,
  unblockKey,
  unblockPrompt,
} from "@/lib/server/debug-fix";

import { warnings } from "@/lib/server/warnings";

const actDebug = (row: PrioritySourceRow | null | undefined) =>
  row?.act?.kind === "debug" ? row.act.debug : undefined;
const unblockOf = (row: PrioritySourceRow) => {
  const debug = actDebug(row);
  return debug && "unblock" in debug ? debug.unblock : undefined;
};

const job = {
  id: "b07ecfc6da04",
  name: "cve-watch",
  last_status: "error",
  last_error: "Script exited with code 1",
  last_run_at: "2026-11-11T13:16:03.189403+00:00",
  script_path: "/home/user/.hermes/scripts/cron-cve-watch.sh",
  profile: "default",
};

describe("debugPrompt", () => {
  const p = debugPrompt({ machine: "buildbox", ssh: "user@buildbox", local: false }, job, {
    diagnosing: "diagnosing-bugs",
  });

  it("is one line: the diagnosing-bugs skill's own command and the job's facts", () => {
    expect(p.split("\n")).toHaveLength(1);
    expect(p.startsWith("/skill:diagnosing-bugs ")).toBe(true);
  });

  it("names the job, the machine, the run and its error", () => {
    expect(p).toContain("cve-watch");
    expect(p).toContain("b07ecfc6da04");
    expect(p).toContain("buildbox");
    expect(p).toContain("2026-11-11T13:16:03");
    expect(p).toContain("Script exited with code 1");
    expect(p).toContain("/home/user/.hermes/scripts/cron-cve-watch.sh");
  });

  it("gives no steps of its own: the skill holds the steps", () => {
    expect(p).not.toMatch(/failing test|shipit|tmux|^\s*1\.|Do this/im);
  });
});

describe("tmuxArgs", () => {
  it("splits the pane the owner is looking at, running pi with the prompt as its first message", () => {
    const a = tmuxArgs("/Users/me", "fix it");
    expect(a[0]).toBe("split-window");
    expect(a).toContain("-h");
    expect(a).not.toContain("-d");
    expect(a).not.toContain("-t");
    expect(a[a.indexOf("-c") + 1]).toBe("/Users/me");
    expect(a.at(-1)).toBe("fix it");
  });
});

describe("the saved agent setting", () => {
  const isolated = process.env.COLLECTOR_AGENT_SETTING;
  afterEach(() => {
    process.env.COLLECTOR_AGENT_SETTING = isolated;
  });

  it("is never the owner's real one in a test, so no test opens a real agent", () => {
    expect(isolated?.startsWith(os.tmpdir())).toBe(true);
    expect(readAgentSetting()).toEqual({ agent: "", where: "" });
  });

  it("is read from the path the environment names", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-agent-"));
    const file = path.join(dir, "agents.json");
    fs.writeFileSync(file, JSON.stringify({ agent: "claude", where: "app:t3" }));
    process.env.COLLECTOR_AGENT_SETTING = file;
    expect(readAgentSetting()).toEqual({ agent: "claude", where: "app:t3" });
    fs.rmSync(dir, { recursive: true });
  });
});

describe("the failed cron row", () => {
  it("carries the job for the Debug and fix button", () => {
    const w = warnings({
      machines: [{ name: "buildbox", jobs: [{ ...job, enabled: true }] }],
      github: {},
      cfg: {},
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    } as any);
    expect(w[0].act).toEqual({ kind: "debug", debug: { machine: "buildbox", id: "b07ecfc6da04" } });
  });
});

describe("openDebugSession", () => {
  it("splits the pane, then tags the new pane with the job", async () => {
    const calls: string[][] = [];
    const r = await openDebugSession({ machine: "buildbox", ssh: "user@buildbox", local: false }, job, async (cmd) => {
      calls.push(cmd);
      return { ok: true, stdout: "%7\n", error: null };
    });
    expect(r).toEqual({ ok: true, pane: "%7" });
    expect(calls[0].slice(0, 3)).toEqual(["tmux", "split-window", "-h"]);
    expect(calls[1]).toEqual(["tmux", "set", "-p", "-t", "%7", "@collector_fix", "buildbox/b07ecfc6da04"]);
    expect(calls.flat()).not.toContain("@collector_step");
  });

  it("names the pane in its top border, with the job and the machine", async () => {
    const calls: string[][] = [];
    await openDebugSession({ machine: "buildbox", ssh: "user@buildbox", local: false }, job, async (cmd) => {
      calls.push(cmd);
      return { ok: true, stdout: "%7\n", error: null };
    });
    const sets = calls.slice(1).map((c) => c.slice(5));
    expect(sets).toContainEqual(["@collector_name", "cve-watch · buildbox"]);
    expect(calls).toContainEqual(["tmux", "set", "-w", "-t", "%7", "pane-border-status", "top"]);
    const format = calls.find((c) => c[2] === "-p" && c[5] === "pane-border-format")?.[6] ?? "";
    expect(format).toContain("#{@collector_name}");
    expect(format).not.toContain("@collector_step");
  });

  it("says when no tmux server runs", async () => {
    const r = await openDebugSession({ machine: "buildbox", ssh: null, local: true }, job, async () => ({
      ok: false,
      stdout: "",
      error: "no server running on /private/tmp/tmux-501/default",
    }));
    expect(r).toEqual({ ok: false, why: "No tmux session is open: start tmux, then click again." });
  });
});

describe("the open sessions", () => {
  it("reads each open pane's key, and skips every other pane", () => {
    expect(parseFixes("%0|\n%7|buildbox/b07ecfc6da04|cve-watch · buildbox\n%8|buildbox/abc|\n")).toEqual({
      "buildbox/b07ecfc6da04": { pane: "%7" },
      "buildbox/abc": { pane: "%8" },
    });
  });

  it("reads the open pane when tmux runs with no locale", async () => {
    const tmuxNoLocale = async (cmd: string[]) => {
      const format = cmd[cmd.indexOf("-F") + 1].replaceAll("\t", "_");
      const line = (fix: string) => format.replace("#{pane_id}", "%2").replace(/#\{@collector_fix\}/, fix);
      return { ok: true, stdout: `${line("")}\n${line("buildbox/671cc7c4cc4a")}\n`, error: null };
    };
    expect(await openFixes(tmuxNoLocale)).toEqual({ "buildbox/671cc7c4cc4a": { pane: "%2" } });
  });

  it("reads no tmux as no session open", async () => {
    expect(await openFixes(async () => ({ ok: false, stdout: "", error: "no server running" }))).toEqual({});
  });
});

describe("the pane's pi", () => {
  it("starts in a login shell, always on Claude Opus 5.5", () => {
    const a = tmuxArgs("/Users/me", "fix it");
    const cmd = a.slice(a.indexOf("-F") + 2);
    expect(cmd.slice(0, 2)).toEqual(["/bin/zsh", "-lc"]);
    expect(cmd[2]).toContain("exec pi --provider claude-code --model claude-opus-5-5 --session-dir ");
    expect(cmd[2]).toContain(".pi/agent/sessions/collector/pane-");
    expect(cmd.at(-1)).toBe("fix it");
  });

  it("finds pi from launchd's bare environment", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { spawnSync } = await import("node:child_process");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"));
    fs.mkdirSync(path.join(home, ".local/bin"), { recursive: true });
    fs.writeFileSync(path.join(home, ".local/bin/pi"), '#!/bin/sh\necho "pi ran: $*"\n', { mode: 0o755 });
    const a = tmuxArgs("/tmp", "x");
    const cmd = a.slice(a.indexOf("-F") + 2);
    const r = spawnSync("/bin/sh", ["-c", cmd[2], "the prompt"], {
      env: { HOME: home, PATH: "/usr/bin:/bin", TMUX_PANE: "%12" } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    expect(r.stdout.trim()).toBe(
      `pi ran: --provider claude-code --model claude-opus-5-5 --session-dir ${home}/.pi/agent/sessions/collector/pane-12 the prompt`,
    );
  });
});

describe("which rows get which button", () => {
  const base = {
    github: {},
    cfg: { work_script: { label: "Foreman", name: "foreman.py" } },
    services: [],
    domains: [],
    ticketsError: null,
    x: null,
    ai: [],
  } as any;

  it("gives a failed cron run Debug and fix and no Acknowledge", () => {
    const w = warnings({ ...base, machines: [{ name: "buildbox", jobs: [{ ...job, enabled: true }] }] });
    expect(w[0].act).toEqual({ kind: "debug", debug: { machine: "buildbox", id: "b07ecfc6da04" } });
    expect(w[0].ack).toBeUndefined();
  });

  it("gives a vendor incident Acknowledge, keyed to its incidents, and no Debug and fix", () => {
    const w = warnings({
      ...base,
      machines: [],
      cfg: { ...base.cfg, vendors: [{ name: "Supabase", attention: true }] },
      vendors: [
        {
          name: "Supabase",
          state: "minor",
          url: "https://status.supabase.com",
          incidents: [{ name: "Auth delays", impact: "minor", url: "u" }],
        },
      ],
    });
    const v = w.find((x) => x.text.startsWith("Supabase incident"));
    expect(v?.ack).toEqual({ key: "vendor|Supabase|Auth delays", next: null });
    expect(v?.act).toBeUndefined();
  });
});

describe("the Triage button", () => {
  it("rides on the one-card triage row only", () => {
    const mark = ["crew-checked"];
    expect(
      actDebug(triageRow([{ lane: "needs-triage", repo: "example-org/omarchy4mac", number: 45, labels: mark }])),
    ).toEqual({
      triage: {
        repo: "example-org/omarchy4mac",
        number: 45,
      },
    });
    const two = triageRow([
      { lane: "needs-triage", repo: "o/a", number: 1, labels: mark },
      { lane: "needs-triage", repo: "o/b", number: 2, labels: mark },
    ]);
    expect(actDebug(two)).toBeUndefined();
  });

  it("is one line: the configured triage skill's own command and the card", () => {
    expect(triagePrompt({ repo: "example-org/omarchy4mac", number: 45 }, { triage: "triage" })).toBe(
      "/skill:triage example-org/omarchy4mac#45",
    );
  });

  it("is plain text with no skill when the fix_skills key leaves triage out (collector#668)", () => {
    expect(triagePrompt({ repo: "example-org/omarchy4mac", number: 45 }, {})).toBe("Triage example-org/omarchy4mac#45");
  });

  it("carries its card on the open session", () => {
    expect(parseFixes(`%9|${triageKey({ repo: "o/a", number: 1 })}|triage o/a#1\n`)).toEqual({
      [triageKey({ repo: "o/a", number: 1 })]: { pane: "%9", card: { repo: "o/a", number: 1 } },
    });
  });

  it("keys an open session to its own card, so another card's row shows no spinner", () => {
    const open = parseFixes(
      `%9|${triageKey({ repo: "example-org/darndest", number: 216 })}|triage example-org/darndest#216\n`,
    );
    expect(open[triageKey({ repo: "example-org/darndest", number: 216 })]).toBeDefined();
    expect(open[triageKey({ repo: "example-org/agent-stack", number: 626 })]).toBeUndefined();
  });

  it("refuses a repo or number that is not a card's", () => {
    expect(() => triagePrompt({ repo: "o/a; rm -rf ~", number: 1 }, { triage: "triage" })).toThrow();
    expect(() => triagePrompt({ repo: "o/a", number: 0 }, { triage: "triage" })).toThrow();
  });
});

describe("the Unblock button", () => {
  const p0 = { lane: "needs-info", priority: "P0", repo: "example-org/northwind", number: 497, title: "t", url: "u" };
  it("rides on every P0 row", () => {
    expect(unblockOf(p0Rows([p0])[0])).toEqual({ repo: "example-org/northwind", number: 497 });
  });

  it("is one line: the configured waiting skill's own command and the card", () => {
    expect(unblockPrompt({ repo: "example-org/northwind", number: 497 }, { waiting: "waiting" })).toBe(
      "/skill:waiting example-org/northwind#497",
    );
  });

  it("is plain text with no skill when the fix_skills key leaves waiting out (collector#668)", () => {
    expect(unblockPrompt({ repo: "example-org/northwind", number: 497 }, {})).toBe("Unblock example-org/northwind#497");
  });

  it("keys its pane by card", () => {
    expect(unblockKey({ repo: "example-org/northwind", number: 497 })).toBe("unblock/example-org/northwind#497");
    expect(parseFixes("%3|unblock/example-org/northwind#497|unblock example-org/northwind#497\n")).toEqual({
      "unblock/example-org/northwind#497": { pane: "%3" },
    });
  });

  it("takes owner/repo from the card's URL, the way the board gives it", () => {
    const board = {
      lane: "needs-info",
      priority: "P0",
      repo: "northwind",
      number: 497,
      title: "t",
      url: "https://github.com/example-org/northwind/issues/497",
    };
    const card = unblockOf(p0Rows([board])[0]);
    expect(card).toEqual({ repo: "example-org/northwind", number: 497 });
    expect(() => unblockPrompt(card as any, { waiting: "waiting" })).not.toThrow();
    const one = triageRow([{ ...board, lane: "needs-triage", priority: "P1", labels: ["crew-checked"] }]);
    expect(actDebug(one)).toEqual({ triage: { repo: "example-org/northwind", number: 497 } });
  });

  it("refuses a repo or number that is not a card's", () => {
    expect(() => unblockPrompt({ repo: "o/a; rm -rf ~", number: 1 }, { waiting: "waiting" })).toThrow();
    expect(() => unblockPrompt({ repo: "o/a", number: 0 }, { waiting: "waiting" })).toThrow();
  });
});

describe("Close acts on the row it sits on (collector#305)", () => {
  const rows = [
    { lane: "needs-info", priority: "P0", repo: "example-org/agent-stack", number: 585, title: "docker", url: "u1" },
    { lane: "ready-for-human", priority: "P0", repo: "example-org/beacon", number: 506, title: "key", url: "u2" },
  ];

  it("keys each open pane by its own card, so two open sessions never share a key", () => {
    const keys = p0Rows(rows).map((r) => unblockKey(unblockOf(r) as any));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(["unblock/example-org/agent-stack#585", "unblock/example-org/beacon#506"]);
  });

  it("closes the pane of the key it was given, not another open one", async () => {
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const panes =
      "%3|unblock/example-org/agent-stack#585|unblock example-org/agent-stack#585\n" +
      "%5|unblock/example-org/beacon#506|unblock example-org/beacon#506\n";
    const killed: string[] = [];
    const run = async (cmd: string[]) => {
      if (cmd[1] === "kill-pane") killed.push(String(cmd[3]));
      return { ok: true, stdout: cmd[1] === "list-panes" ? panes : "", error: null };
    };
    await closeFixPane("unblock/example-org/beacon#506", run as any);
    expect(killed).toEqual(["%5"]);
  });

  it("gives a P0 card with no repo or number no Unblock button, so its row cannot carry another card's key", () => {
    const noRef = { lane: "needs-info", priority: "P0", title: "t", url: "u" };
    expect(unblockOf(p0Rows([noRef])[0])).toBeUndefined();
  });

  it("names every P0 row's own card, so two P0 rows are never read as one", () => {
    const refs = p0Rows(rows).map((r) => `${r.cardRef?.repo}#${r.cardRef?.number}`);
    expect(refs).toEqual(["agent-stack#585", "beacon#506"]);
  });

  it("drops a row whose card stopped waiting, so the row under the cursor becomes another card", () => {
    const before = p0Rows(rows).map((r) => unblockKey(unblockOf(r) as any));
    expect(before[0]).toBe("unblock/example-org/agent-stack#585");
    const moved = [rows[1]];
    const after = p0Rows(moved).map((r) => unblockKey(unblockOf(r) as any));
    expect(after[0]).toBe("unblock/example-org/beacon#506");
  });

  it("keys each priority row by its own card, never by its place in the list", () => {
    const src = (require("node:fs") as typeof import("node:fs")).readFileSync("components/priority-tasks.tsx", "utf8");
    const list = src.slice(src.indexOf("rows.map("), src.indexOf("acked-rule"));
    expect(list).not.toMatch(/key=\{i\}/);
  });

  it("closes the card itself when the owner closes an Unblock session, so the P0 row leaves the list", async () => {
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const panes = "%5|unblock/example-org/agent-stack#666|done|unblock example-org/agent-stack#666|1 done\n";
    const ran: string[][] = [];
    const run = async (cmd: string[]) => {
      ran.push(cmd);
      return { ok: true, stdout: cmd[1] === "list-panes" ? panes : "", error: null };
    };
    const r = await closeFixPane("unblock/example-org/agent-stack#666", run as any, "%5");
    expect(r.ok).toBe(true);
    const close = ran.find((c) => c[0].endsWith("/.local/bin/status"));
    expect(close?.slice(1)).toEqual(["close", "example-org/agent-stack#666"]);
  });

  it("leaves the card open when the owner closes a Debug and fix session", async () => {
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const panes = "%7|workmac/b07ecfc6da04|done|job|1 done\n";
    const ran: string[][] = [];
    const run = async (cmd: string[]) => {
      ran.push(cmd);
      return { ok: true, stdout: cmd[1] === "list-panes" ? panes : "", error: null };
    };
    await closeFixPane("workmac/b07ecfc6da04", run as any);
    expect(ran.some((c) => c[0].endsWith("/.local/bin/status"))).toBe(false);
  });

  it("refuses to close a pane that no longer carries the key the screen showed", async () => {
    const { closeFixPane } = await import("@/lib/server/debug-fix");
    const panes =
      "%3|unblock/example-org/agent-stack#585|unblock example-org/agent-stack#585\n" +
      "%5|unblock/example-org/beacon#506|unblock example-org/beacon#506\n";
    const killed: string[] = [];
    const run = async (cmd: string[]) => {
      if (cmd[1] === "kill-pane") killed.push(String(cmd[3]));
      return { ok: true, stdout: cmd[1] === "list-panes" ? panes : "", error: null };
    };
    const r = await closeFixPane("unblock/example-org/beacon#506", run as any, "%3");
    expect(r.ok).toBe(false);
    expect(killed).toEqual([]);
  });
});

describe("from the Collector container (collector#622)", () => {
  const savedPath = process.env.PATH;
  const savedSsh = process.env.COLLECTOR_LOCAL_SSH;
  afterEach(() => {
    process.env.PATH = savedPath;
    if (savedSsh === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
    else process.env.COLLECTOR_LOCAL_SSH = savedSsh;
  });

  const container = (host = "me@host.docker.internal") => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-container-"));
    const log = path.join(dir, "ssh-calls");
    fs.writeFileSync(
      path.join(dir, "ssh"),
      `#!/bin/sh\nprintf '%s\\n' "$@" >> '${log}'\nprintf '@@\\n' >> '${log}'\nprintf '%s\\n' '%7'\n`,
      { mode: 0o755 },
    );
    process.env.PATH = dir;
    process.env.COLLECTOR_LOCAL_SSH = host;
    return {
      tmuxOnPath: execFileSync("/bin/sh", ["-c", "command -v tmux || true"], { encoding: "utf8" }).trim(),
      calls: () =>
        fs
          .readFileSync(log, "utf8")
          .split("@@\n")
          .map((c) => c.split("\n").filter(Boolean)),
    };
  };

  it("opens the pane on the host, with a PATH that has no tmux", async () => {
    const c = container();
    expect(c.tmuxOnPath).toBe("");

    const r = await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, undefined, {
      diagnosing: "diagnosing-bugs",
    });

    expect(r).toEqual({ ok: true, pane: "%7" });
    const sent = c.calls();
    expect(sent[0]).toContain("me@host.docker.internal");
    const split = sent[0].join(" ");
    expect(split).toContain("StrictHostKeyChecking=accept-new");
    expect(split).toContain("IgnoreUnknown=UseKeychain");
    expect(split).toContain("'tmux' 'split-window'");
    expect(split).toContain("/skill:diagnosing-bugs");
    expect(sent.some((args) => args.join(" ").includes("'@collector_fix' 'workmac/b07ecfc6da04'"))).toBe(true);
  });

  it("lists and closes the host's panes, so the row and its Close button work in the container", async () => {
    const c = container();
    const panes = "%7|workmac/b07ecfc6da04|cve-watch · workmac\n";
    const sent: string[][] = [];
    const run = async (cmd: string[]) => {
      sent.push(cmd);
      return { ok: true, stdout: cmd.join(" ").includes("list-panes") ? panes : "", error: null };
    };

    expect(await openFixes(run as any)).toEqual({ "workmac/b07ecfc6da04": { pane: "%7" } });
    expect(sent[0]).toContain("me@host.docker.internal");

    sent.length = 0;
    await closeFixPane("workmac/b07ecfc6da04", run as any, "%7");
    expect(sent.some((cmd) => cmd.join(" ").includes("kill-pane") && cmd.join(" ").includes("%7"))).toBe(true);
    expect(c.tmuxOnPath).toBe("");
  });

  it("says which host has no tmux session, in plain words, when the host's tmux is not running", async () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const r = await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, async () => ({
      ok: false,
      stdout: "",
      error: "no server running on /private/tmp/tmux-501/default",
    }));
    expect(r).toEqual({
      ok: false,
      why: "No tmux session is open on me@host.docker.internal: start tmux there, then click again.",
    });
  });

  it("says no tmux session is open when the host's tmux 3.8a cannot reach its socket after a reboot", async () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const r = await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, async () => ({
      ok: false,
      stdout: "",
      error: "error connecting to /private/tmp/tmux-501/default (No such file or directory)",
    }));
    expect(r).toEqual({
      ok: false,
      why: "No tmux session is open on me@host.docker.internal: start tmux there, then click again.",
    });
  });

  it("says tmux is missing here when the page runs outside a container and Bun finds no tmux", async () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    const r = await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, async () => ({
      ok: false,
      stdout: "",
      error: 'Executable not found in $PATH: "tmux"',
    }));
    expect(r).toEqual({ ok: false, why: "tmux is not installed: install it, then click again." });
  });

  it("says tmux is missing on the host when the host has no tmux at all", async () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const r = await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, async () => ({
      ok: false,
      stdout: "",
      error: "/bin/sh: tmux: not found",
    }));
    expect(r.ok).toBe(false);
    expect(r).toMatchObject({ why: expect.stringContaining("tmux is not installed on me@host.docker.internal") });
  });

  it("runs tmux here, unchanged, when the page is not in a container", async () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    const calls: string[][] = [];
    await openDebugSession({ machine: "workmac", ssh: null, local: true }, job, async (cmd) => {
      calls.push(cmd);
      return { ok: true, stdout: "%7\n", error: null };
    });
    expect(calls[0].slice(0, 3)).toEqual(["tmux", "split-window", "-h"]);
    expect(calls[0]).not.toContain("ssh");
  });
});
