import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], {
  encoding: "utf8",
}).stdout.trim();

const CRON = "0 3 * * * /bin/nightly-backup\n";
const CRON_JOB = "cron";

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.backup</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>-c</string><string>true</string></array>
  <key>StartInterval</key>
  <integer>3600</integer>
</dict>
</plist>
`;

const script = (file: string, body: string) => {
  fs.writeFileSync(file, `#!/bin/sh\n${body}`);
  fs.chmodSync(file, 0o755);
};

function scheduledRows(cfg: Record<string, unknown>, withLaunchd = true) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-scheduled-")));
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  fs.mkdirSync(bin);
  fs.mkdirSync(home, { recursive: true });
  fs.symlinkSync(PYTHON, path.join(bin, "python3"));
  script(path.join(bin, "crontab"), `[ "$1" = "-l" ] || exit 1\nprintf '${CRON}'`);
  script(path.join(bin, "launchctl"), "printf 'PID\\tStatus\\tLabel\\n-\\t0\\tlocal.backup\\n'");
  if (withLaunchd) {
    const agents = path.join(home, "Library", "LaunchAgents");
    fs.mkdirSync(agents, { recursive: true });
    fs.writeFileSync(path.join(agents, "local.backup.plist"), PLIST);
  }
  const read = `import json, sys, types
sys.path.insert(0, ${JSON.stringify(ROOT)})
sys.argv = ["collect.py", ${JSON.stringify(JSON.stringify(cfg))}]
import collect
from datetime import datetime, timezone
collect.platform = types.SimpleNamespace(system=lambda: "Darwin")
collect.in_container = lambda: False
print(json.dumps(collect.scheduled_jobs(datetime.now(timezone.utc).astimezone()), default=str))`;
  const run = spawnSync(PYTHON, ["-S", "-c", read], {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, NODE_ENV: "test" },
  });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout).map((j: { scheduler: string; name: string }) => j.scheduler);
}

describe("the install's scheduled-jobs answer (collector#14)", () => {
  it("with no answer: the user's own launchd agent and the crontab line both show", () => {
    expect(scheduledRows({}).sort()).toEqual([CRON_JOB, "launchd"]);
  });

  it("with scheduled no: no launchd agent and no crontab line shows", () => {
    expect(scheduledRows({ scheduled: "no" })).toEqual([]);
  });

  it("with scheduled yes: both are read", () => {
    expect(scheduledRows({ scheduled: "yes" }).sort()).toEqual([CRON_JOB, "launchd"]);
  });

  it("with launchd_prefixes: only the launchd agents under those prefixes count", () => {
    expect(scheduledRows({ launchd_prefixes: ["com.example."] })).toEqual([CRON_JOB]);
  });
});
