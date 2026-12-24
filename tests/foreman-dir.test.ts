import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PYTHON = execFileSync("python3", ["-S", "-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();

const read = (cfg: object, home: string) => {
  const code = [
    "import json, sys",
    `sys.path.insert(0, ${JSON.stringify(process.cwd())})`,
    `sys.argv = ["collect.py", json.dumps(${JSON.stringify(cfg)})]`,
    "import collect",
    "print(json.dumps({'crew': collect.crew_read([]), 'broken': collect.host_broken(), 'stuck': collect.stuck_reviews()}))",
  ].join("\n");
  return JSON.parse(
    execFileSync(PYTHON, ["-S", "-c", code], { encoding: "utf8", env: { ...process.env, HOME: home } }),
  );
};

const homeWithForeman = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "collector-home-"));
  const foreman = path.join(home, ".hermes", "foreman");
  fs.mkdirSync(foreman, { recursive: true });
  fs.writeFileSync(path.join(foreman, "foreman.log"), "tidying the queue\n");
  fs.writeFileSync(path.join(foreman, "host-broken-situation"), "lint at abc123\n");
  return { home, foreman };
};

describe("the foreman folder", () => {
  it("reads no crew with no foreman_dir, even when ~/.hermes/foreman exists", () => {
    const { home } = homeWithForeman();
    expect(read({}, home)).toEqual({ crew: null, broken: [], stuck: [] });
  });

  it("reads the crew from foreman_dir when it is set", () => {
    const { home, foreman } = homeWithForeman();
    const out = read({ foreman_dir: foreman }, home);
    expect(out.crew.foreman.doing).toBe("tidying the queue");
    expect(out.broken.map((b: { repo: string }) => b.repo)).toEqual(["situation"]);
  });
});
