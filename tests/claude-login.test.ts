import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claudeLogin, claudeLoginCommand, readKeychainLogin } from "@/lib/server/ai";
import { retireLoginCopy, STATE_FILES } from "@/lib/server/state-dir";

const ROOT = process.cwd();
const ITEM = "Claude Code-credentials";
const LOGIN = JSON.stringify({
  claudeAiOauth: {
    accessToken: "test-token",
    refreshToken: "test-refresh",
    expiresAt: 1_800_000_000_000,
    subscriptionType: "max",
    rateLimitTier: "default_claude_max_20x",
  },
});
const MISSING = { note: "No Claude Code login in the macOS Keychain: sign in to Claude Code" };
const temp = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));

function keychain(body: string, status = 0) {
  const dir = temp("collector-keychain-");
  const bin = path.join(dir, "bin");
  const log = path.join(dir, "args.txt");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(dir, "item.json"), body);
  fs.writeFileSync(
    path.join(bin, "security"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${log}\nif [ "${status}" -ne 0 ]; then echo "security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain." >&2; exit "${status}"; fi\ncat "${path.join(dir, "item.json")}"\n`,
  );
  fs.chmodSync(path.join(bin, "security"), 0o755);
  return { dir, bin, args: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim() : "") };
}

const withKeychain = (k: { bin: string }) => {
  vi.stubEnv("PATH", `${k.bin}:${process.env.PATH}`);
  vi.stubEnv("COLLECTOR_LOCAL_SSH", "");
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the Claude usage reads the login in the macOS Keychain (collector#25)", () => {
  it("takes the oauth login out of the item Claude Code keeps in the Keychain", () => {
    expect(claudeLogin(LOGIN, 1_700_000_000_000)).toEqual({
      login: {
        accessToken: "test-token",
        refreshToken: "test-refresh",
        expiresAt: 1_800_000_000_000,
        subscriptionType: "max",
        rateLimitTier: "default_claude_max_20x",
      },
    });
  });

  it("says the login is not in the Keychain, and names Claude Code, with no file to point at", () => {
    expect(claudeLogin(null)).toEqual(MISSING);
  });

  it("refuses an item that is not JSON, and one with no access token, with their own notes", () => {
    expect(claudeLogin("not json")).toEqual({ note: "Claude Code login is not JSON" });
    expect(claudeLogin("[]")).toEqual({ note: "Claude Code login holds no access token" });
    expect(claudeLogin(JSON.stringify({ claudeAiOauth: {} }))).toEqual({
      note: "Claude Code login holds no access token",
    });
  });

  it("reads an expired login as expired, so the row says to open Claude Code", () => {
    expect(claudeLogin(LOGIN, 1_900_000_000_000)).toEqual({
      note: "Claude Code login expired: open Claude Code to renew it",
    });
  });

  it("asks the Keychain for the item when the usage is read, and takes the login from its answer", async () => {
    const k = keychain(LOGIN);
    withKeychain(k);
    expect(await readKeychainLogin()).toEqual({
      login: {
        accessToken: "test-token",
        refreshToken: "test-refresh",
        expiresAt: 1_800_000_000_000,
        subscriptionType: "max",
        rateLimitTier: "default_claude_max_20x",
      },
    });
    expect(k.args()).toBe(`find-generic-password -s ${ITEM} -w`);
  });

  it("says the login is not in the Keychain when the item is missing, without the secret", async () => {
    const k = keychain("", 44);
    withKeychain(k);
    const read = await readKeychainLogin();
    expect(read).toEqual(MISSING);
    expect(JSON.stringify(read)).not.toContain("test-token");
  });

  it("asks the Mac over the ssh hop a container already reads it through, so Kiri reads it too", () => {
    vi.stubEnv("COLLECTOR_LOCAL_SSH", "me@host.docker.internal");
    const cmd = claudeLoginCommand();
    expect(cmd[0]).toBe("ssh");
    expect(cmd).toContain("me@host.docker.internal");
    expect(cmd.slice(-5)).toEqual(["'security'", "'find-generic-password'", "'-s'", `'${ITEM}'`, "'-w'"]);
  });

  it("runs the Keychain read here when the app is not in a container", () => {
    vi.stubEnv("COLLECTOR_LOCAL_SSH", "");
    expect(claudeLoginCommand()).toEqual(["security", "find-generic-password", "-s", ITEM, "-w"]);
  });

  it("leaves no claude-login.json in the state folder after a read", () => {
    const k = keychain(LOGIN);
    const home = temp("collector-home-");
    const state = path.join(home, ".collector");
    fs.mkdirSync(state, { recursive: true });
    const r = spawnSync(
      "bun",
      [
        "-e",
        'import { readKeychainLogin } from "./lib/server/ai"; const read = await readKeychainLogin(); console.log("login" in read ? read.login.accessToken : read.note);',
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          HOME: home,
          COLLECTOR_STATE_DIR: state,
          COLLECTOR_CONFIG: "",
          COLLECTOR_LOCAL_SSH: "",
          PATH: `${k.bin}:${process.env.PATH}`,
        },
      },
    );
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("test-token");
    expect(fs.readdirSync(state)).toEqual([]);
    expect(fs.existsSync(path.join(home, "claude-login.json"))).toBe(false);
  });

  it("is the only way in: no copy script, no launchd job, no state file", () => {
    expect(fs.existsSync(path.join(ROOT, "scripts", "claude-login.sh"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "launchd", "com.example.collector-claude-login.plist"))).toBe(false);
    expect(STATE_FILES).not.toContain("claude-login.json");
  });

  it("deletes the copy an older install left in the state folder, and leaves the config alone", () => {
    const state = temp("collector-state-");
    fs.writeFileSync(path.join(state, "claude-login.json"), LOGIN);
    fs.writeFileSync(path.join(state, "config.json"), "{}\n");
    expect(retireLoginCopy(state)).toBe(true);
    expect(fs.existsSync(path.join(state, "claude-login.json"))).toBe(false);
    expect(fs.readFileSync(path.join(state, "config.json"), "utf8")).toBe("{}\n");
    expect(retireLoginCopy(state)).toBe(false);
  });
});
