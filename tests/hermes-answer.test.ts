import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const PYTHON = spawnSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], {
  encoding: "utf8",
}).stdout.trim();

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
  const run = spawnSync(PYTHON, ["-S", path.join(ROOT, "collect.py"), JSON.stringify(cfg)], {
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

  it("with hermes no: no Hermes gateway row, so no gateway or ticker warning", () => {
    const withGateway = (home: string) => {
      aMachineWithHermes(home);
      const agents = path.join(home, "Library", "LaunchAgents");
      fs.mkdirSync(agents, { recursive: true });
      fs.writeFileSync(path.join(agents, "ai.hermes.gateway.plist"), "<plist/>");
    };
    expect(snapshot({}, withGateway).hermes_gateway).not.toBeNull();
    expect(snapshot({ hermes: "no" }, withGateway).hermes_gateway).toBeNull();
  });

  it("with crew no: no host-broken and no stuck-review row from the foreman folder", () => {
    const withMarkers = (home: string) => {
      aMachineWithHermes(home);
      fs.writeFileSync(path.join(foremanOf(home), "host-broken-example"), "lint failed at abc123\n");
      fs.writeFileSync(
        path.join(foremanOf(home), "stuck-reviews.json"),
        JSON.stringify([{ repo: "example/app", number: 7, title: "A card", released_at: "2026-12-19T00:00:00Z" }]),
      );
    };
    const yes = snapshot({ foreman_dir: "~/.hermes/foreman" }, withMarkers);
    expect(yes.host_broken.map((r: { repo: string }) => r.repo)).toEqual(["example"]);
    expect(yes.stuck_reviews.map((r: { number: number }) => r.number)).toEqual([7]);
    const no = snapshot({ crew: "no", foreman_dir: "~/.hermes/foreman" }, withMarkers);
    expect(no.host_broken).toEqual([]);
    expect(no.stuck_reviews).toEqual([]);
    expect(no.crew).toBeNull();
  });

  it("with both answered yes on a machine that has no Hermes and no foreman folder: empty rows, no crash", () => {
    const snap = snapshot({ hermes: "yes", crew: "yes" }, () => {});
    expect(snap.jobs).toEqual([]);
    expect(snap.profiles).toEqual([]);
    expect(snap.crew).toBeNull();
  });
});
