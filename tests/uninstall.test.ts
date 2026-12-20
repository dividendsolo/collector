import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const UNINSTALL = path.join(ROOT, "uninstall.sh");
const JOBS = [
  "com.example.collector.plist",
  "com.example.collector-rebuild.plist",
  "com.example.collector-container.plist",
  "com.example.collector-store.plist",
];

function installed({ container = true, otherJob = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-uninstall-")));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const log = path.join(dir, "calls.txt");
  const agents = path.join(home, "Library", "LaunchAgents");
  fs.mkdirSync(agents, { recursive: true });
  fs.mkdirSync(bin);
  for (const job of JOBS) fs.writeFileSync(path.join(agents, job), "<plist/>");
  if (otherJob) fs.writeFileSync(path.join(agents, "com.someone.else.plist"), "<plist/>");
  const checkout = path.join(home, "collector");
  fs.mkdirSync(checkout);
  for (const file of ["package.json", "collect.py", "install.sh", "compose.yaml"])
    fs.writeFileSync(path.join(checkout, file), "{}");
  const state = path.join(home, ".collector");
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, "config.json"), "{}");
  const fake = (name: string, body = "") => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nprintf '${name} %s\\n' "$*" >> ${log}\n${body}`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  fake("launchctl");
  fake("uname", "printf 'Darwin\\n'\n");
  if (container) fake("kiri");
  fake("pkill");
  const run = (args: string[] = []) =>
    spawnSync("/bin/sh", [UNINSTALL, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, NODE_ENV: "test" },
    });
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  return { home, agents, checkout, state, run, calls };
}

describe("uninstall.sh takes back everything install.sh put on the machine", () => {
  it("removes the login jobs, the containers and their volume, the checkout and the state folder", () => {
    const w = installed();
    const r = w.run(["--yes"]);
    expect(r.status).toBe(0);
    for (const job of JOBS) expect(fs.existsSync(path.join(w.agents, job))).toBe(false);
    expect(w.calls()).toContain("launchctl bootout gui/");
    expect(w.calls()).toMatch(/kiri compose --profile store down -v --rmi local/);
    expect(fs.existsSync(w.checkout)).toBe(false);
    expect(fs.existsSync(w.state)).toBe(false);
  });

  it("leaves every login job that is not Collector's", () => {
    const w = installed();
    w.run(["--yes"]);
    expect(fs.existsSync(path.join(w.agents, "com.someone.else.plist"))).toBe(true);
  });

  it("asks before it deletes anything, and a no deletes nothing", () => {
    const w = installed();
    const r = spawnSync(
      "python3",
      ["-c", "import os, sys\nos.setsid()\nos.execvp(sys.argv[1], sys.argv[1:])", "/bin/sh", UNINSTALL],
      {
        encoding: "utf8",
        input: "n\n",
        env: { HOME: w.home, PATH: `${path.dirname(w.checkout)}/../bin:/usr/bin:/bin`, NODE_ENV: "test" },
      },
    );
    expect(r.stdout).toContain("Remove Collector");
    expect(fs.existsSync(w.checkout)).toBe(true);
    expect(fs.existsSync(w.state)).toBe(true);
  });

  it("with --keep-config keeps the answers and the cards in the state folder", () => {
    const w = installed();
    w.run(["--yes", "--keep-config"]);
    expect(fs.existsSync(path.join(w.state, "config.json"))).toBe(true);
    expect(fs.existsSync(w.checkout)).toBe(false);
  });

  it("finishes on a machine with no Kiri, and says the containers were not checked", () => {
    const w = installed({ container: false });
    const r = w.run(["--yes"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Kiri is not installed");
    expect(fs.existsSync(w.checkout)).toBe(false);
  });

  it("refuses a folder that does not hold Collector, so it never deletes someone's own ~/collector", () => {
    const w = installed();
    fs.rmSync(path.join(w.checkout, "collect.py"));
    const r = w.run(["--yes"]);
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(w.checkout)).toBe(true);
  });

  it("runs twice in a row, and the second run finds nothing to remove and succeeds", () => {
    const w = installed();
    expect(w.run(["--yes"]).status).toBe(0);
    expect(w.run(["--yes"]).status).toBe(0);
  });
});
