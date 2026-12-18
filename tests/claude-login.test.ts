import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { claudeLogin, claudeLoginFile } from "@/lib/server/ai";
import { STATE_DIR } from "@/lib/server/paths";

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, "scripts", "claude-login.sh");
const LOGIN = JSON.stringify({
  claudeAiOauth: {
    accessToken: "test-token",
    refreshToken: "test-refresh",
    expiresAt: 1_800_000_000_000,
    subscriptionType: "max",
    rateLimitTier: "default_claude_max_20x",
  },
});
const temp = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));

function keychain(body: string, status = 0) {
  const dir = temp("collector-keychain-");
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(dir, "item.json"), body);
  fs.writeFileSync(
    path.join(bin, "security"),
    `#!/bin/sh\nif [ "${status}" -ne 0 ]; then echo "security: item not found" >&2; exit "${status}"; fi\ncat "${path.join(dir, "item.json")}"\n`,
  );
  fs.chmodSync(path.join(bin, "security"), 0o755);
  return { dir, bin, out: path.join(dir, "claude-login.json") };
}

describe("the Claude usage reading reads a file, not the Keychain (collector#557)", () => {
  it("takes the oauth login out of the JSON the Keychain export holds", () => {
    const read = claudeLogin(LOGIN, 1_700_000_000_000);
    expect(read).toEqual({
      login: {
        accessToken: "test-token",
        refreshToken: "test-refresh",
        expiresAt: 1_800_000_000_000,
        subscriptionType: "max",
        rateLimitTier: "default_claude_max_20x",
      },
    });
  });

  it("says the file is missing, and names the job that writes it, instead of the Keychain", () => {
    expect(claudeLogin(null)).toEqual({
      note: "No Claude Code login file: run bun scripts/launchd.ts --claude-login",
    });
  });

  it("refuses a file that is not JSON, and one with no access token, with their own notes", () => {
    expect(claudeLogin("not json")).toEqual({ note: "Claude Code login file is not JSON" });
    expect(claudeLogin("[]")).toEqual({ note: "Claude Code login file holds no access token" });
    expect(claudeLogin(JSON.stringify({ claudeAiOauth: {} }))).toEqual({
      note: "Claude Code login file holds no access token",
    });
  });

  it("reads an expired login as expired, so the row says to open Claude Code", () => {
    expect(claudeLogin(LOGIN, 1_900_000_000_000)).toEqual({
      note: "Claude Code login expired: open Claude Code to renew it",
    });
  });

  it("keeps the file in the state folder the script writes, also when config.json lives elsewhere", () => {
    const r = spawnSync(
      "bun",
      ["-e", 'import { claudeLoginFile } from "./lib/server/ai"; console.log(claudeLoginFile());'],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          COLLECTOR_CLAUDE_LOGIN: "",
          COLLECTOR_STATE_DIR: "/tmp/state-home",
          COLLECTOR_CONFIG: "/tmp/probe/config.json",
        },
      },
    );
    expect(r.stdout.trim()).toBe("/tmp/state-home/claude-login.json");
  });

  it("keeps the file in the state folder, and takes COLLECTOR_CLAUDE_LOGIN when it is set", () => {
    const before = process.env.COLLECTOR_CLAUDE_LOGIN;
    try {
      delete process.env.COLLECTOR_CLAUDE_LOGIN;
      expect(claudeLoginFile()).toBe(path.join(STATE_DIR, "claude-login.json"));
      process.env.COLLECTOR_CLAUDE_LOGIN = "/tmp/elsewhere/login.json";
      expect(claudeLoginFile()).toBe("/tmp/elsewhere/login.json");
    } finally {
      if (before === undefined) delete process.env.COLLECTOR_CLAUDE_LOGIN;
      else process.env.COLLECTOR_CLAUDE_LOGIN = before;
    }
  });
});

describe("scripts/claude-login.sh copies the Keychain item to the file", () => {
  it("is a valid sh script", () => {
    expect(spawnSync("sh", ["-n", SCRIPT], { encoding: "utf8" }).status).toBe(0);
  });

  it("writes the item at mode 600, prints nothing, and leaves no temp file", () => {
    const k = keychain(LOGIN);
    const r = spawnSync("/bin/sh", [SCRIPT, k.out], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${k.bin}:/usr/bin:/bin`, HOME: k.dir },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe("");
    expect(fs.readFileSync(k.out, "utf8")).toBe(LOGIN);
    expect(fs.statSync(k.out).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(`${k.out}.tmp`)).toBe(false);
  });

  it("writes into the folder of COLLECTOR_CONFIG when no state folder is named, where the page reads it", () => {
    const k = keychain(LOGIN);
    const config = path.join(k.dir, "probe", "config.json");
    const r = spawnSync("/bin/sh", [SCRIPT], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${k.bin}:/usr/bin:/bin`,
        HOME: k.dir,
        COLLECTOR_CONFIG: config,
        COLLECTOR_STATE_DIR: "",
        COLLECTOR_CLAUDE_LOGIN: "",
      },
    });
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(k.dir, "probe", "claude-login.json"), "utf8")).toBe(LOGIN);
  });

  it("keeps the last good file when the Keychain has no item, and says so without the secret", () => {
    const k = keychain("", 44);
    fs.writeFileSync(k.out, LOGIN);
    const r = spawnSync("/bin/sh", [SCRIPT, k.out], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${k.bin}:/usr/bin:/bin`, HOME: k.dir },
    });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("Claude Code-credentials");
    expect(r.stderr).not.toContain("test-token");
    expect(fs.readFileSync(k.out, "utf8")).toBe(LOGIN);
    expect(fs.existsSync(`${k.out}.tmp`)).toBe(false);
  });

  it("keeps the last good file when the item reads as empty", () => {
    const k = keychain("");
    fs.writeFileSync(k.out, LOGIN);
    const r = spawnSync("/bin/sh", [SCRIPT, k.out], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${k.bin}:/usr/bin:/bin`, HOME: k.dir },
    });
    expect(r.status).not.toBe(0);
    expect(fs.readFileSync(k.out, "utf8")).toBe(LOGIN);
    expect(fs.existsSync(`${k.out}.tmp`)).toBe(false);
  });

  it("writes in the state folder when it is given no path, and takes COLLECTOR_CLAUDE_LOGIN", () => {
    const k = keychain(LOGIN);
    const dir = temp("collector-login-default-");
    const copy = path.join(dir, "collector");
    fs.mkdirSync(path.join(copy, "scripts"), { recursive: true });
    fs.copyFileSync(SCRIPT, path.join(copy, "scripts", "claude-login.sh"));
    const r = spawnSync("/bin/sh", [path.join(copy, "scripts", "claude-login.sh")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${k.bin}:/usr/bin:/bin`, HOME: k.dir },
    });
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(k.dir, ".collector", "claude-login.json"), "utf8")).toBe(LOGIN);
    expect(fs.existsSync(path.join(copy, "claude-login.json"))).toBe(false);
    const named = path.join(dir, "named.json");
    const r2 = spawnSync("/bin/sh", [path.join(copy, "scripts", "claude-login.sh")], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${k.bin}:/usr/bin:/bin`, HOME: k.dir, COLLECTOR_CLAUDE_LOGIN: named },
    });
    expect(r2.status).toBe(0);
    expect(fs.readFileSync(named, "utf8")).toBe(LOGIN);
  });
});
