import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Config } from "@/lib/server/config";

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], {
  encoding: "utf8",
}).stdout.trim();
const FOREMAN_DIR = "~/.hermes/foreman";

const writeScript = (file: string, body: string) => {
  fs.writeFileSync(file, `#!/bin/sh\n${body}`);
  fs.chmodSync(file, 0o755);
};

const CONFIG_DIR = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-feature-off-cfg-")));
const GH_BIN = path.join(CONFIG_DIR, "bin");
const GH_LOG = path.join(CONFIG_DIR, "gh.txt");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
fs.mkdirSync(GH_BIN);
writeScript(path.join(GH_BIN, "gh"), `printf '%s\\n' "$*" >> ${GH_LOG}\nprintf '{"login":"octo-user"}\\n'`);
process.env.COLLECTOR_CONFIG = CONFIG_PATH;
process.env.PATH = `${GH_BIN}${path.delimiter}${process.env.PATH}`;

const { enabled } = await import("@/lib/server/config");
const { warnings } = await import("@/lib/server/warnings");
const { run } = await import("@/lib/server/run");
const { githubLimit } = await import("@/lib/server/machines");

const FAILED_JOB = {
  id: "job-1",
  name: "Nightly backup",
  enabled: true,
  state: "scheduled",
  schedule: { display: "0 3 * * *" },
  last_status: "failed",
  last_error: "boom",
  failure_streak: 2,
};

const CRON = "0 3 * * * /bin/nightly-backup\n";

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

function fixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-feature-off-")));
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.symlinkSync(PYTHON, path.join(bin, "python3"));
  writeScript(path.join(bin, "crontab"), `[ "$1" = "-l" ] || exit 1\nprintf '${CRON}'`);
  writeScript(
    path.join(bin, "launchctl"),
    `if [ -n "$2" ]; then exit 113; fi\nprintf 'PID\\tStatus\\tLabel\\n-\\t0\\tlocal.backup\\n'`,
  );

  const hermes = path.join(home, ".hermes");
  const foreman = path.join(hermes, "foreman");
  const profile = path.join(hermes, "profiles", "builder");
  const agents = path.join(home, "Library", "LaunchAgents");
  fs.mkdirSync(path.join(hermes, "cron"), { recursive: true });
  fs.mkdirSync(foreman, { recursive: true });
  fs.mkdirSync(path.join(profile, "cron"), { recursive: true });
  fs.mkdirSync(agents, { recursive: true });
  fs.writeFileSync(path.join(hermes, "config.yaml"), "model:\n  default: some-model\n  provider: some-provider\n");
  fs.writeFileSync(path.join(hermes, "cron", "jobs.json"), JSON.stringify({ jobs: [FAILED_JOB] }));
  fs.writeFileSync(path.join(profile, "config.yaml"), "model:\n  default: some-model\n");
  fs.writeFileSync(path.join(profile, "cron", "jobs.json"), JSON.stringify({ jobs: [] }));
  fs.writeFileSync(path.join(agents, "ai.hermes.gateway.plist"), "<plist/>");
  fs.writeFileSync(path.join(agents, "local.backup.plist"), PLIST);
  fs.writeFileSync(path.join(foreman, "host-broken-example"), "lint failed at abc123\n");
  fs.writeFileSync(
    path.join(foreman, "stuck-reviews.json"),
    JSON.stringify([{ repo: "example/app", number: 7, title: "A card", released_at: 1577836800 }]),
  );
  fs.writeFileSync(
    path.join(foreman, "build-example-app-7-20261219-120000.log"),
    "# 2026-12-19 12:00:00 builder in /tmp/example/app\nRESULT: ready\n",
  );
  fs.writeFileSync(
    path.join(foreman, "foreman.log"),
    "=== tick 2026-12-19 12:00:05 ===\nbuild example-app#7 opened PR https://example.com/pull/1\n",
  );

  const read = (cfg: Record<string, unknown>, args: string[]) => {
    const run = spawnSync(
      PYTHON,
      ["-S", path.join(ROOT, "collect.py"), JSON.stringify({ foreman_dir: FOREMAN_DIR, ...cfg }), ...args],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          PATH: [bin, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(path.delimiter),
          HOME: home,
          NODE_ENV: "test",
        },
      },
    );
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    return JSON.parse(run.stdout);
  };

  return {
    snapshot: (cfg: Record<string, unknown> = {}) => read(cfg, []),
    cli: (cfg: Record<string, unknown>, args: string[]) => read(cfg, args),
  };
}

const warnTexts = (snap: unknown, cfg: Config): string[] =>
  warnings({
    machines: [{ ...(snap as object), name: "fixture", local: true, error: null, read_at: 1, stale: false }],
    github: {},
    cfg,
    services: [],
    domains: [],
    ticketsError: null,
    x: null,
    ai: [],
  } as any).map((row) => row.text);

const scheduledOf = (snap: { jobs: { scheduler: string }[] }) =>
  snap.jobs.filter((j) => j.scheduler === "launchd" || j.scheduler === "cron");

describe("one feature-off rule (collector#55)", () => {
  it("enabled is false only for no, and true for yes or an absent answer", () => {
    for (const feature of ["hermes", "crew", "scheduled", "github"] as const) {
      expect(enabled({}, feature)).toBe(true);
      expect(enabled({ [feature]: "yes" } as Config, feature)).toBe(true);
      expect(enabled({ [feature]: "no" } as Config, feature)).toBe(false);
    }
  });

  it("the fixture holds rows and warnings for every feature when all are on", () => {
    const snap = fixture().snapshot();
    expect(snap.jobs.map((j: { name?: string | null }) => j.name)).toContain("Nightly backup");
    expect(snap.profiles.map((p: { name: string }) => p.name).sort()).toEqual(["builder", "default"]);
    expect(snap.hermes_gateway).not.toBeNull();
    expect(snap.crew).not.toBeNull();
    expect(snap.host_broken.map((b: { repo: string }) => b.repo)).toEqual(["example"]);
    expect(snap.stuck_reviews.map((r: { number: number }) => r.number)).toEqual([7]);
    expect(scheduledOf(snap).length).toBeGreaterThan(0);
    const texts = warnTexts(snap, {});
    expect(texts.some((t) => /Hermes gateway is down/.test(t))).toBe(true);
    expect(texts.some((t) => /Nightly backup/.test(t))).toBe(true);
    expect(texts.some((t) => /can't build example cards/.test(t))).toBe(true);
    expect(texts.some((t) => /for a reviewer/.test(t))).toBe(true);
  });

  it("with hermes no: no Hermes job, profile or gateway row and no Hermes warning", () => {
    const snap = fixture().snapshot({ hermes: "no" });
    expect(snap.jobs.filter((j: { scheduler: string }) => j.scheduler.startsWith("Hermes"))).toEqual([]);
    expect(snap.profiles).toEqual([]);
    expect(snap.hermes_gateway).toBeNull();
    const texts = warnTexts(snap, { hermes: "no" });
    expect(texts.filter((t) => /Hermes|Nightly backup/i.test(t))).toEqual([]);
  });

  it("with crew no: no crew, host-broken or stuck-review row and no warning from the foreman folder", () => {
    const snap = fixture().snapshot({ crew: "no" });
    expect(snap.crew).toBeNull();
    expect(snap.host_broken).toEqual([]);
    expect(snap.stuck_reviews).toEqual([]);
    const texts = warnTexts(snap, { crew: "no" });
    expect(texts.filter((t) => /can't build example cards|for a reviewer/.test(t))).toEqual([]);
  });

  it("with crew no: card-runs, crew-runs and runs return no rows, and with crew on they do", () => {
    const f = fixture();
    const now = Math.floor(Date.now() / 1000);
    const from = String(now - 3600);
    const to = String(now + 3600);

    const onCard = f.cli({}, ["card-runs"]);
    expect(onCard.runs.length).toBeGreaterThan(0);
    expect(onCard.lines.length).toBeGreaterThan(0);
    const onReplay = f.cli({}, ["crew-runs", from, to]);
    expect(onReplay.present).toBe(true);
    expect(onReplay.files.length).toBeGreaterThan(0);
    const onRuns = f.cli({}, ["runs", "builder"]);
    expect(onRuns.runs.length).toBeGreaterThan(0);
    expect(onRuns.lines.length).toBeGreaterThan(0);

    expect(f.cli({ crew: "no" }, ["card-runs"])).toEqual({ runs: [], lines: [] });
    const offReplay = f.cli({ crew: "no" }, ["crew-runs", from, to]);
    expect(offReplay.present).toBe(false);
    expect(offReplay.files).toEqual([]);
    expect(f.cli({ crew: "no" }, ["runs", "builder"])).toEqual({ runs: [], lines: [] });
  });

  it("with scheduled no: no launchd or crontab job shows", () => {
    const on = fixture().snapshot();
    const off = fixture().snapshot({ scheduled: "no" });
    expect(scheduledOf(on).length).toBeGreaterThan(0);
    expect(scheduledOf(off)).toEqual([]);
  });

  it("with github no: no gh process starts, no limits row and no GitHub warning", async () => {
    const at = new Date(Date.now() + 1000);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ github: "no" }));
    fs.utimesSync(CONFIG_PATH, at, at);
    const [data, error] = await run(["gh", "api", "user"]);
    expect(data).toBeNull();
    expect(error).toContain("GitHub is off");
    expect(await githubLimit()).toEqual({});
    expect(fs.existsSync(GH_LOG) ? fs.readFileSync(GH_LOG, "utf8") : "").toBe("");
    const texts = warnings({
      machines: [],
      github: {},
      cfg: { github: "no" },
      services: [],
      domains: [],
      ticketsError: null,
      x: null,
      ai: [],
    } as any).map((row) => row.text);
    expect(texts.filter((t) => /GitHub/.test(t))).toEqual([]);
  });

  it("with github yes: gh runs and the limits read through it", async () => {
    const at = new Date(Date.now() + 2000);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ github: "yes" }));
    fs.utimesSync(CONFIG_PATH, at, at);
    const [data, error] = await run(["gh", "api", "user"]);
    expect(error).toBeNull();
    expect(data).toEqual({ login: "octo-user" });
    expect(fs.readFileSync(GH_LOG, "utf8")).toContain("api user");
  });
});
