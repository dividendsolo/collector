import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();

const JOB = {
  id: "job-1",
  name: "Nightly backup",
  enabled: true,
  state: "scheduled",
  schedule: { display: "0 3 * * *" },
};

function snapshot(cfg: Record<string, unknown>, files: (home: string) => void) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collector-hermes-")));
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.symlinkSync(PYTHON, path.join(bin, "python3"));
  files(home);
  const run = spawnSync(PYTHON, [path.join(ROOT, "collect.py"), JSON.stringify(cfg)], {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: bin, HOME: home, NODE_ENV: "test" },
  });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout);
}

const aMachineWithHermes = (home: string) => {
  const hermes = path.join(home, ".hermes");
  fs.mkdirSync(path.join(hermes, "cron"), { recursive: true });
  fs.writeFileSync(path.join(hermes, "config.yaml"), "model: some-model\n");
  fs.writeFileSync(path.join(hermes, "cron", "jobs.json"), JSON.stringify({ jobs: [JOB] }));
  const profile = path.join(hermes, "profiles", "builder");
  fs.mkdirSync(path.join(profile, "cron"), { recursive: true });
  fs.writeFileSync(path.join(profile, "config.yaml"), "model: some-model\n");
  fs.writeFileSync(path.join(profile, "cron", "jobs.json"), JSON.stringify({ jobs: [] }));
  fs.mkdirSync(path.join(hermes, "foreman"), { recursive: true });
};

const foremanOf = (home: string) => path.join(home, ".hermes", "foreman");

describe("the install's Hermes and crew answers (collector#13)", () => {
  it("with no answer: reads the Hermes cron jobs, the profiles and the crew", () => {
    let home = "";
    const snap = snapshot({ foreman_dir: "~/.hermes/foreman" }, (h) => {
      home = h;
      aMachineWithHermes(h);
    });
    expect(snap.jobs.map((j: { name: string }) => j.name)).toEqual(["Nightly backup"]);
    expect(snap.profiles.map((p: { name: string }) => p.name).sort()).toEqual(["builder", "default"]);
    expect(snap.crew).not.toBeNull();
    expect(snap.crew.slots.length).toBeGreaterThan(0);
    expect(fs.existsSync(foremanOf(home))).toBe(true);
  });

  it("with hermes no: no Hermes cron job and no profile shows", () => {
    const snap = snapshot({ hermes: "no", foreman_dir: "~/.hermes/foreman" }, aMachineWithHermes);
    expect(snap.jobs).toEqual([]);
    expect(snap.profiles).toEqual([]);
    expect(snap.crew).not.toBeNull();
  });

  it("with crew no: no crew shows, and the Hermes rows stay", () => {
    const snap = snapshot({ crew: "no", foreman_dir: "~/.hermes/foreman" }, aMachineWithHermes);
    expect(snap.crew).toBeNull();
    expect(snap.jobs.map((j: { name: string }) => j.name)).toEqual(["Nightly backup"]);
    expect(snap.profiles.length).toBe(2);
  });

  it("with both answered yes on a machine that has no Hermes and no foreman folder: empty rows, no crash", () => {
    const snap = snapshot({ hermes: "yes", crew: "yes" }, () => {});
    expect(snap.jobs).toEqual([]);
    expect(snap.profiles).toEqual([]);
    expect(snap.crew).toBeNull();
  });
});
