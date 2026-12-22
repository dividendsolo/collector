import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { frameWorld, localCards } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the Hermes cron jobs, profiles and crew (collector#13)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const withHermes = { hermes: { jobs: 12, profiles: 6 }, foreman: true };

  it("says what it found, asks to monitor it, and saves both answers", () => {
    const w = frameWorld(answers, "n\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 12 Hermes cron jobs and 6 profiles.");
    expect(w.stdout).toContain("Monitor them, and warn you when a run fails or a job stops running? [Y/n]");
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
    expect(w.stdout).toContain("[ ] Monitor 12 Hermes cron jobs and 6 profiles: no");
    expect(w.stdout).toContain("[ ] Monitor the crew's build and review agents: no");
  });

  it("answers yes with an empty reply, and the summary ticks both", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().hermes).toBe("yes");
    expect(w.cfg().crew).toBe("yes");
    expect(w.stdout).toContain("[x] Monitor 12 Hermes cron jobs and 6 profiles: yes");
    expect(w.stdout).toContain("[x] Monitor the crew's build and review agents: yes");
  });

  it("with --hermes and --crew: answers both with no prompt", () => {
    const w = frameWorld([...answers, "--hermes", "no", "--crew", "no"], "", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
  });

  it("keeps the answers with the other keys of an existing config", () => {
    const w = frameWorld(
      [...answers, "--hermes", "yes", "--crew", "yes"],
      "",
      '{"machines":[{"name":"laptop"}]}\n',
      withHermes,
    );
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({
      machines: [{ name: "laptop" }],
      container: "no",
      start_at_login: "no",
      github: "no",
      hermes: "yes",
      crew: "yes",
      foreman_dir: "~/.hermes/foreman",
      ...localCards,
    });
  });

  it("on a machine with no Hermes: no question, and no key, even with a flag", () => {
    const w = frameWorld([...answers, "--hermes", "yes", "--crew", "yes"]);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Hermes cron job");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBeUndefined();
    expect(w.cfg().crew).toBeUndefined();
  });

  it("asks about the crew only when a foreman folder exists", () => {
    const w = frameWorld(answers, "n\n", undefined, { hermes: { jobs: 2, profiles: 1 } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 Hermes cron jobs and 1 profile.");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBeUndefined();
  });

  const PYTHON = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
  const crewOf = (home: string, cfg: Record<string, unknown>) => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "collector-collect-bin-"));
    fs.symlinkSync(PYTHON, path.join(bin, "python3"));
    const remote = { foreman_dir: cfg.foreman_dir, hermes: cfg.hermes, crew: cfg.crew };
    const run = spawnSync(PYTHON, [path.join(process.cwd(), "collect.py"), JSON.stringify(remote)], {
      encoding: "utf8",
      env: { PATH: bin, HOME: home, NODE_ENV: "test" },
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    return JSON.parse(run.stdout).crew;
  };

  it("a crew yes with no foreman_dir in the config: saves ~/.hermes/foreman, and collect.py reads the crew", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/.hermes/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a crew no: collect.py shows no crew", () => {
    const w = frameWorld(answers, "\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("no");
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("asks about the foreman_dir the config names, not ~/.hermes/foreman, and keeps it on a yes", () => {
    const w = frameWorld(answers, "\n\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', {
      hermes: { jobs: 2, profiles: 1 },
      foreman: "elsewhere/foreman",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/elsewhere/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a foreman_dir the config names that does not exist: no question, and collect.py shows no crew", () => {
    const w = frameWorld(answers, "\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().crew).toBeUndefined();
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("refuses a --hermes or --crew value it does not know, with the help, and changes nothing", () => {
    for (const [flag, value] of [
      ["--hermes", "maybe"],
      ["--crew", "maybe"],
    ]) {
      const w = frameWorld(["--container", "no", flag, value], "", undefined, withHermes);
      expect(w.code).not.toBe(0);
      expect(w.out).toContain("Options:");
      expect(w.out).toContain(`${flag} needs yes or no`);
      expect(w.cfg()).toBeNull();
    }
  });
});
