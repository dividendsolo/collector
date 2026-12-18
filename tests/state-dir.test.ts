import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adoptStateDir, strayStateFiles } from "@/lib/server/state-dir";

const ROOT = process.cwd();
const temp = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const write = (p: string, body: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const State = JSON.stringify({ handled: {}, leases: {} });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the state a process writes has one folder (collector#570)", () => {
  it("puts the config and every store in COLLECTOR_STATE_DIR", async () => {
    const dir = temp("collector-state-");
    vi.resetModules();
    vi.stubEnv("COLLECTOR_STATE_DIR", dir);
    vi.stubEnv("COLLECTOR_CONFIG", "");
    const paths = await import("@/lib/server/paths");
    expect(paths.STATE_DIR).toBe(dir);
    expect(paths.CONFIG_PATH).toBe(path.join(dir, "config.json"));
    expect(paths.INBOX_PATH).toBe(path.join(dir, "inbox.json"));
    expect(paths.PROPOSALS_PATH).toBe(path.join(dir, "proposals.json"));
    expect(paths.BRIEFS_PATH).toBe(path.join(dir, "briefs.json"));
    expect(paths.JOG_RUNS_PATH).toBe(path.join(dir, "jog-runs.json"));
    expect(paths.FULL_ROASTS_PATH).toBe(path.join(dir, "full-roasts.json"));
    expect(paths.FOCUS_PATH).toBe(path.join(dir, "focus.json"));
    expect(paths.STAGES_PATH).toBe(path.join(ROOT, "stages.json"));
    expect(paths.STAGES_EXAMPLE_PATH).toBe(path.join(ROOT, "stages.example.json"));
  });

  it("keeps a config named by COLLECTOR_CONFIG and its stores side by side", async () => {
    const dir = temp("collector-config-");
    vi.resetModules();
    vi.stubEnv("COLLECTOR_STATE_DIR", "");
    vi.stubEnv("COLLECTOR_CONFIG", path.join(dir, "config.json"));
    const paths = await import("@/lib/server/paths");
    expect(paths.STATE_DIR).toBe(dir);
    expect(paths.CONFIG_PATH).toBe(path.join(dir, "config.json"));
    expect(paths.INBOX_PATH).toBe(path.join(dir, "inbox.json"));
  });

  it("defaults to ~/.collector, the folder compose mounts read-write", async () => {
    vi.resetModules();
    vi.stubEnv("COLLECTOR_STATE_DIR", "");
    vi.stubEnv("COLLECTOR_CONFIG", "");
    const paths = await import("@/lib/server/paths");
    expect(paths.STATE_DIR).toBe(path.join(os.homedir(), ".collector"));
    expect(paths.CONFIG_PATH).toBe(path.join(os.homedir(), ".collector", "config.json"));
  });
});

describe("a checkout's own state moves into the state folder once (collector#570)", () => {
  it("moves the files this checkout holds, and leaves every other file where it is", () => {
    const legacy = temp("collector-legacy-");
    const state = path.join(temp("collector-state-"), "state");
    write(path.join(legacy, "config.json"), '{"machines":[]}');
    write(path.join(legacy, "inbox.json"), State);
    write(path.join(legacy, "notes.md"), "not state\n");
    expect(adoptStateDir(state, legacy)).toEqual(["config.json", "inbox.json"]);
    expect(fs.readFileSync(path.join(state, "config.json"), "utf8")).toBe('{"machines":[]}');
    expect(fs.readFileSync(path.join(state, "inbox.json"), "utf8")).toBe(State);
    expect(fs.existsSync(path.join(legacy, "config.json"))).toBe(false);
    expect(fs.readFileSync(path.join(legacy, "notes.md"), "utf8")).toBe("not state\n");
    expect(adoptStateDir(state, legacy)).toEqual([]);
  });

  it("never overwrites what the state folder already holds, and never deletes the old copy", () => {
    const legacy = temp("collector-legacy-");
    const state = temp("collector-state-");
    write(path.join(legacy, "inbox.json"), '{"handled":{"a":"old"},"leases":{}}');
    write(path.join(state, "inbox.json"), '{"handled":{"b":"new"},"leases":{}}');
    write(path.join(legacy, "briefs.json"), '{"read":[],"archived":[],"done":[]}');
    expect(adoptStateDir(state, legacy)).toEqual(["briefs.json"]);
    expect(fs.readFileSync(path.join(state, "inbox.json"), "utf8")).toBe('{"handled":{"b":"new"},"leases":{}}');
    expect(fs.existsSync(path.join(legacy, "inbox.json"))).toBe(true);
  });

  it("leaves the files where they are when the folder cannot be made", () => {
    const legacy = temp("collector-legacy-");
    const blocked = path.join(temp("collector-blocked-"), "file");
    write(blocked, "not a folder\n");
    write(path.join(legacy, "config.json"), "{}\n");
    expect(adoptStateDir(blocked, legacy)).toEqual([]);
    expect(fs.readFileSync(path.join(legacy, "config.json"), "utf8")).toBe("{}\n");
  });

  it("does nothing when the state folder is the checkout itself", () => {
    const dir = temp("collector-same-");
    write(path.join(dir, "config.json"), "{}");
    expect(adoptStateDir(dir, dir)).toEqual([]);
    expect(fs.existsSync(path.join(dir, "config.json"))).toBe(true);
  });
});

describe("the state folder never lands in the checkout (collector#579)", () => {
  it("refuses a COLLECTOR_STATE_DIR inside the checkout, naming it and where it resolved", async () => {
    const dir = path.join(ROOT, ".state-probe");
    vi.resetModules();
    vi.stubEnv("COLLECTOR_CONFIG", "");
    vi.stubEnv("COLLECTOR_STATE_DIR", dir);
    await expect(import("@/lib/server/paths")).rejects.toThrow(
      new RegExp(`COLLECTOR_STATE_DIR resolved to ${dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    );
  });

  it("refuses a COLLECTOR_CONFIG whose own folder is the checkout", async () => {
    const config = path.join(ROOT, "config.json");
    vi.resetModules();
    vi.stubEnv("COLLECTOR_STATE_DIR", "");
    vi.stubEnv("COLLECTOR_CONFIG", config);
    await expect(import("@/lib/server/paths")).rejects.toThrow(/COLLECTOR_CONFIG is .*config\.json/);
  });

  it("reports the briefs.json the checkout holds, with its archived count and the merge command", () => {
    const checkout = temp("collector-checkout-");
    const state = temp("collector-state-");
    const file = path.join(checkout, "briefs.json");
    write(file, JSON.stringify({ read: ["a", "b"], archived: ["a", "b", "c"], done: {} }));
    const strays = strayStateFiles(checkout, state);
    expect(strays.map((s) => s.path)).toEqual([file]);
    expect(strays[0].line).toContain("3 archived");
    expect(strays[0].line).toContain(`bun scripts/merge-state.ts ${file}`);
  });

  it("says nothing when the checkout holds no state file", () => {
    const checkout = temp("collector-checkout-");
    const state = temp("collector-state-");
    write(path.join(checkout, "notes.md"), "not state\n");
    expect(strayStateFiles(checkout, state)).toEqual([]);
  });

  it("merges a stray file into the state folder and moves the stray out of the checkout", () => {
    const checkout = temp("collector-checkout-");
    const state = temp("collector-state-");
    const stray = path.join(checkout, "briefs.json");
    write(stray, JSON.stringify({ read: ["a"], archived: ["a", "b"], done: { "m#1": [1] } }));
    write(path.join(state, "briefs.json"), JSON.stringify({ read: ["b"], archived: ["c"], done: { "m#1": [2] } }));
    const r = spawnSync("bun", ["scripts/merge-state.ts", stray], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, COLLECTOR_STATE_DIR: state, COLLECTOR_CONFIG: "" },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const merged = JSON.parse(fs.readFileSync(path.join(state, "briefs.json"), "utf8"));
    expect(merged.archived.sort()).toEqual(["a", "b", "c"]);
    expect(merged.read.sort()).toEqual(["a", "b"]);
    expect([...merged.done["m#1"]].sort()).toEqual([1, 2]);
    expect(fs.existsSync(stray)).toBe(false);
    expect(fs.readdirSync(state).some((name) => name.startsWith("briefs.json.merged-"))).toBe(true);
    expect(fs.readdirSync(state).some((name) => name.startsWith("briefs.json.bak-"))).toBe(true);
  });

  it("merges the machines array without duplicating shared objects", () => {
    const checkout = temp("collector-checkout-");
    const state = temp("collector-state-");
    const stray = path.join(checkout, "config.json");
    const laptop = { name: "laptop", host: "laptop.example.com" };
    const vps = { name: "vps", host: "vps.example.com" };
    const mini = { name: "mini", host: "mini.example.com" };
    write(stray, JSON.stringify({ machines: [laptop, vps, mini] }));
    write(path.join(state, "config.json"), JSON.stringify({ machines: [laptop, vps] }));
    const r = spawnSync("bun", ["scripts/merge-state.ts", stray], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, COLLECTOR_STATE_DIR: state, COLLECTOR_CONFIG: "" },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const merged = JSON.parse(fs.readFileSync(path.join(state, "config.json"), "utf8"));
    expect(merged.machines).toEqual([laptop, vps, mini]);
  });

  it("refuses a file that is not one of the state files, and leaves it where it is", () => {
    const checkout = temp("collector-checkout-");
    const state = temp("collector-state-");
    const other = path.join(checkout, "package.json");
    write(other, JSON.stringify({ name: "not-state" }));
    const r = spawnSync("bun", ["scripts/merge-state.ts", other], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, COLLECTOR_STATE_DIR: state, COLLECTOR_CONFIG: "" },
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("is not one of Collector's state files");
    expect(fs.readFileSync(other, "utf8")).toBe(JSON.stringify({ name: "not-state" }));
    expect(fs.existsSync(path.join(state, "package.json"))).toBe(false);
  });
});
