import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PYTHON = execFileSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();

const plist = (args: string[]) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0"><dict>',
    "<key>ProgramArguments</key><array>",
    ...args.map((a) => `<string>${a}</string>`),
    "</array>",
    "<key>StartInterval</key><integer>3600</integer>",
    "</dict></plist>",
  ].join("\n");

const jobsIn = (plists: Record<string, string[] | string>) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-launchd-jobs-"));
  const agents = path.join(home, "Library", "LaunchAgents");
  fs.mkdirSync(agents, { recursive: true });
  for (const [label, args] of Object.entries(plists))
    fs.writeFileSync(path.join(agents, `${label}.plist`), typeof args === "string" ? args : plist(args));
  const code = [
    "import json, platform, sys",
    `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
    "import collect",
    `collect.HOME = ${JSON.stringify(home)}`,
    "collect.LAUNCHD_PREFIXES = ()",
    "platform.system = lambda: 'Darwin'",
    "collect.read_command = lambda cmd, timeout=10: ''",
    "print(json.dumps([[j['id'], j['script']] for j in collect.launchd_jobs()]))",
  ].join("\n");
  return JSON.parse(
    execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8", env: { ...process.env, HOME: home } }),
  );
};

describe("launchd jobs on a Mac that holds a job with an empty last argument (Google Keystone, 2026-12-20)", () => {
  it("reads every job, and gives the job with the empty argument no script, instead of failing the whole machine", () => {
    expect(
      jobsIn({
        "com.google.keystone.agent": ["/Library/Google/GoogleSoftwareUpdate/ksadmin", ""],
        "local.backup": ["/bin/sh", "/Users/someone/backup.sh --daily"],
      }),
    ).toEqual([
      ["com.google.keystone.agent", ""],
      ["local.backup", "backup.sh"],
    ]);
  });

  it("skips a plist that holds no settings, and still reads the other jobs", () => {
    expect(
      jobsIn({ "ai.hermes.gateway": "<plist/>", "local.backup": ["/bin/sh", "/Users/someone/backup.sh"] }),
    ).toEqual([["local.backup", "backup.sh"]]);
  });
});
