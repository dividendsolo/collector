import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-github-off-")));
const bin = path.join(dir, "bin");
fs.mkdirSync(bin);
const ghLog = path.join(dir, "gh.txt");
fs.writeFileSync(
  path.join(bin, "gh"),
  `#!/bin/sh\nprintf '%s\\n' "$*" >> ${ghLog}\nprintf '{"login":"octo-user"}\\n'\n`,
  { mode: 0o755 },
);
const configPath = path.join(dir, "config.json");
process.env.COLLECTOR_CONFIG = configPath;
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;

let writes = 0;
const answer = (github: "yes" | "no") => {
  writes += 1;
  fs.writeFileSync(configPath, JSON.stringify({ github, write: writes }));
  const at = new Date(Date.now() + writes * 1000);
  fs.utimesSync(configPath, at, at);
};
const calls = () => (fs.existsSync(ghLog) ? fs.readFileSync(ghLog, "utf8") : "");

const { run } = await import("@/lib/server/run");
const { githubLimit } = await import("@/lib/server/machines");

describe("the install's GitHub answer keeps Collector off GitHub (collector#11)", () => {
  it("with no: a gh command is refused and starts no process", async () => {
    answer("no");
    const [data, error] = await run(["gh", "api", "user"]);
    expect(data).toBeNull();
    expect(error).toContain("GitHub is off");
    expect(calls()).toBe("");
  });

  it("with no: the GitHub limits are empty, so no GitHub row and no Actions minutes warning has a number", async () => {
    answer("no");
    expect(await githubLimit()).toEqual({});
    expect(calls()).toBe("");
  });

  it("with yes: the same command runs gh, and the limits read through it", async () => {
    answer("yes");
    const [data, error] = await run(["gh", "api", "user"]);
    expect(error).toBeNull();
    expect(data).toEqual({ login: "octo-user" });
    expect(calls()).toContain("api user");
  });

  it("runs a command that is not gh either way", async () => {
    answer("no");
    const [data, error] = await run(["printf", '{"ok":true}']);
    expect(error).toBeNull();
    expect(data).toEqual({ ok: true });
  });
});
