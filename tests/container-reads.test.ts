import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hostBinShell, onHost } from "@/lib/server/host";
import { vercelCommand } from "@/lib/server/hosting";
import { pythonOver, remoteConfig } from "@/lib/server/machines";
import { COLLECT } from "@/lib/server/paths";

const ALPINE_CRONTAB = `# min   hour    day     month   weekday command
*/15    *       *       *       *       run-parts /etc/periodic/15min
0       *       *       *       *       run-parts /etc/periodic/hourly
0       2       *       *       *       run-parts /etc/periodic/daily
0       3       *       *       6       run-parts /etc/periodic/weekly
0       5       1       *       *       run-parts /etc/periodic/monthly
`;

const crontabRows = (contained: boolean): unknown[] =>
  JSON.parse(
    execFileSync(
      "python3",
      [
        "-S",
        "-c",
        `import json, os, sys
sys.path.insert(0, os.getcwd())
from datetime import datetime, timezone
import collect
collect.in_container = lambda: ${contained ? "True" : "False"}
collect.read_command = lambda cmd, timeout=10: sys.stdin.read()
print(json.dumps(collect.crontab_jobs(datetime.now(timezone.utc).astimezone()), default=str))`,
      ],
      { cwd: process.cwd(), input: ALPINE_CRONTAB, encoding: "utf8" },
    ),
  );

describe("the crontab reader inside a container (collector#556)", () => {
  it("reports no rows from the image's own crontab", () => {
    expect(crontabRows(true)).toEqual([]);
  });

  it("still reads the crontab on a machine", () => {
    expect(crontabRows(false)).toHaveLength(5);
  });
});

const dockerCalls = (config: object, missing: string[] = []): { rows: number; tried: string[] } =>
  JSON.parse(
    execFileSync(
      "python3",
      [
        "-S",
        "-c",
        `import json, os, sys
sys.path.insert(0, os.getcwd())
from datetime import datetime, timezone
import collect
spec = json.load(sys.stdin)
collect.CONFIG = spec["config"]
collect.in_container = lambda: False
tried = []
def read(cmd, timeout=10):
    tried.append(cmd[0])
    if cmd[0] in spec["missing"]:
        return None
    return "abc\\n" if cmd[1] == "ps" else json.dumps([{"Name": "/web", "Config": {}, "State": {"Status": "running"}}])
collect.read_command = read
rows = collect.docker_jobs(datetime.now(timezone.utc).astimezone())
print(json.dumps({"rows": len(rows), "tried": tried}))`,
      ],
      { cwd: process.cwd(), input: JSON.stringify({ config, missing }), encoding: "utf8" },
    ),
  );

describe("the host's containers, read for a Collector in a container (collector#556)", () => {
  it("reads them when the read asks for containers", () => {
    expect(dockerCalls({ containers: true }).rows).toBe(1);
  });

  it("leaves them to launchd and systemd on a plain host read", () => {
    expect(dockerCalls({})).toEqual({ rows: 0, tried: [] });
  });

  it("finds docker outside the short PATH a Mac gives an ssh command", () => {
    const { rows, tried } = dockerCalls({ containers: true }, ["docker"]);
    expect(rows).toBe(1);
    expect(tried.slice(0, 2)).toEqual(["docker", "/usr/local/bin/docker"]);
  });
});

describe("the local machine read from a container (collector#556)", () => {
  const saved = process.env.COLLECTOR_LOCAL_SSH;
  afterEach(() => {
    if (saved === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
    else process.env.COLLECTOR_LOCAL_SSH = saved;
  });

  it("goes over ssh to the host named in COLLECTOR_LOCAL_SSH, so launchd, crontab and sessions are the host's", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const { cmd, input } = pythonOver({ name: "workmac" }, COLLECT, ["{}"]);
    expect(cmd[0]).toBe("ssh");
    expect(cmd).toContain("BatchMode=yes");
    expect(cmd).toContain("StrictHostKeyChecking=accept-new");
    expect(cmd.slice(-4)).toEqual(["me@host.docker.internal", "python3", "-", "'{}'"]);
    expect(input).toContain("def crontab_jobs");
  });

  it("keeps a machine's own ssh target, and its known_hosts check, when COLLECTOR_LOCAL_SSH is set", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const { cmd } = pythonOver({ name: "vps", ssh: "user@vps-host" }, COLLECT, ["{}"]);
    expect(cmd).toContain("user@vps-host");
    expect(cmd).not.toContain("me@host.docker.internal");
    expect(cmd).not.toContain("StrictHostKeyChecking=accept-new");
  });

  it("reads a Mac's ssh config with Linux's ssh, which does not know UseKeychain", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    for (const machine of [{ name: "workmac" }, { name: "vps", ssh: "user@vps-host" }]) {
      const { cmd } = pythonOver(machine, COLLECT, ["{}"]);
      expect(cmd.indexOf("IgnoreUnknown=UseKeychain")).toBeGreaterThan(0);
      expect(cmd.indexOf("IgnoreUnknown=UseKeychain")).toBeLessThan(cmd.indexOf("python3"));
    }
  });

  it("runs python3 here when COLLECTOR_LOCAL_SSH is unset", () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    expect(pythonOver({ name: "this machine" }, COLLECT, ["{}"]).cmd).toEqual(["python3", COLLECT, "{}"]);
  });

  it("asks the host for its containers only on the read through COLLECTOR_LOCAL_SSH", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    expect(remoteConfig({ name: "workmac" }, { ok_exits: {} })).toEqual({ ok_exits: {}, containers: true });
    expect(remoteConfig({ name: "vps", ssh: "user@vps-host" }, { ok_exits: {} })).toEqual({ ok_exits: {} });
    delete process.env.COLLECTOR_LOCAL_SSH;
    expect(remoteConfig({ name: "this machine" }, { ok_exits: {} })).toEqual({ ok_exits: {} });
  });
});

describe("a host program read from a container (collector#556)", () => {
  const saved = process.env.COLLECTOR_LOCAL_SSH;
  afterEach(() => {
    if (saved === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
    else process.env.COLLECTOR_LOCAL_SSH = saved;
  });

  it("runs a program that lives on the host (Hermes' Python, status) over ssh to the host", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const cmd = onHost(["/home/me/.hermes/venv/bin/python", "-c", "print('it''s')"]);
    expect(cmd[0]).toBe("ssh");
    expect(cmd).toContain("StrictHostKeyChecking=accept-new");
    expect(cmd).toContain("IgnoreUnknown=UseKeychain");
    expect(cmd.slice(-4)).toEqual([
      "me@host.docker.internal",
      "'/home/me/.hermes/venv/bin/python'",
      "'-c'",
      `'print('\\''it'\\'''\\''s'\\'')'`,
    ]);
  });

  it("runs it here when COLLECTOR_LOCAL_SSH is unset", () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    expect(onHost(["status", "repos", "--json"])).toEqual(["status", "repos", "--json"]);
  });
});

describe("the Vercel read in a container (collector#559)", () => {
  const saved = process.env.COLLECTOR_LOCAL_SSH;
  afterEach(() => {
    if (saved === undefined) delete process.env.COLLECTOR_LOCAL_SSH;
    else process.env.COLLECTOR_LOCAL_SSH = saved;
  });

  it("reads the account's projects on the host, where the signed-in CLI lives", () => {
    process.env.COLLECTOR_LOCAL_SSH = "me@host.docker.internal";
    const cmd = vercelCommand();
    expect(cmd[0]).toBe("ssh");
    expect(cmd).toContain("me@host.docker.internal");
    expect(cmd.map((s) => s.replace(/'/g, "")).join(" ")).toContain("vercel project ls -F json");
  });

  it("runs the CLI here, unchanged, on port 4000", () => {
    delete process.env.COLLECTOR_LOCAL_SSH;
    expect(vercelCommand()).toEqual(["vercel", "project", "ls", "-F", "json"]);
  });

  it("finds a vercel that lives in a Mac's home bin dir, and passes its arguments", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-vercel-"));
    fs.mkdirSync(path.join(home, ".bun", "bin"), { recursive: true });
    fs.writeFileSync(path.join(home, ".bun", "bin", "vercel"), '#!/bin/sh\nprintf "%s " "$@"\n', { mode: 0o755 });
    const out = execFileSync("/bin/sh", ["-c", hostBinShell, "--", "vercel", "project", "ls", "-F", "json"], {
      env: { ...process.env, HOME: home },
      encoding: "utf8",
    });
    expect(out.trim()).toBe("project ls -F json");
  });
});
