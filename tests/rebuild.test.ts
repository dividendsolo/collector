import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  lastRestart,
  markRestart,
  RESTART_GAP_MS,
  readStamp,
  rebuildPlan,
  restartWait,
  restorePrevious,
  SERVED,
  STAGING,
  short,
  swapIn,
  writeStamp,
} from "@/lib/rebuild";

const ROOT = process.cwd();
const JOB = path.join(ROOT, "scripts", "rebuild-if-stale.ts");
const STAMP_SCRIPT = path.join(ROOT, "scripts", "build-stamp.ts");

const gitEnv = () => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" });
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: gitEnv() });
const write = (p: string, body: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const commit = (dir: string, body: string) => {
  write(path.join(dir, "notes.md"), `${body}\n`);
  git(dir, "add", "notes.md");
  git(dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", body);
};

const fakeNextBuild = (id: string, fail = false, midway = "") =>
  `d=\${COLLECTOR_DIST_DIR:-.next}; rm -rf "$d"; ${midway} mkdir -p "$d/static"; ${
    fail ? "exit 3" : `echo ${id} > "$d/BUILD_ID"; echo chunk > "$d/static/app.js"`
  }`;

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "collector-rebuild-"));
  const origin = path.join(root, "origin.git");
  const seed = path.join(root, "seed");
  git(root, "init", "-b", "main", "seed");
  commit(seed, "first");
  git(root, "init", "--bare", "-b", "main", "origin.git");
  git(seed, "remote", "add", "origin", origin);
  git(seed, "push", "origin", "main");
  const live = path.join(root, "live");
  const work = path.join(root, "work");
  git(root, "clone", origin, "live");
  git(root, "clone", origin, "work");
  write(
    path.join(live, "package.json"),
    `${JSON.stringify({ name: "live", scripts: { build: fakeNextBuild("new"), postbuild: `bun ${STAMP_SCRIPT}` } }, null, 2)}\n`,
  );
  write(path.join(live, ".next", "BUILD_ID"), "old\n");
  write(path.join(live, ".next", "static", "app.js"), "old chunk\n");

  const head = (dir: string) => git(dir, "rev-parse", "HEAD").trim();
  const merge = (body: string) => {
    commit(work, body);
    git(work, "push", "origin", "main");
    return git(work, "rev-parse", "HEAD").trim();
  };
  const bin = path.join(root, "bin");
  const dockerLog = path.join(root, "docker-calls.txt");
  const state = path.join(root, "state");
  write(path.join(bin, "docker"), `#!/bin/sh\necho "$@" >> ${dockerLog}\n`);
  fs.chmodSync(path.join(bin, "docker"), 0o755);
  const env: Record<string, string> = {};
  const run = (...flags: string[]) => {
    const restart = ["--restart", "echo restarted >> restarts.txt"];
    const r = spawnSync("bun", [JOB, "--dir", live, ...restart, ...flags], {
      cwd: live,
      encoding: "utf8",
      env: { ...gitEnv(), PATH: `${bin}:${process.env.PATH}`, COLLECTOR_STATE_DIR: state, ...env },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const file = (name: string) => path.join(live, name);
  const buildId = (folder: string) =>
    fs.existsSync(file(`${folder}/BUILD_ID`)) ? fs.readFileSync(file(`${folder}/BUILD_ID`), "utf8").trim() : null;
  const served = () => buildId(SERVED);
  const staged = () => buildId(STAGING);
  const built = () => staged() === "new";
  const stamp = () => readStamp(live)?.commit ?? null;
  const stagedStamp = () => readStamp(live, STAGING)?.commit ?? null;
  const restarts = () =>
    fs.existsSync(file("restarts.txt")) ? fs.readFileSync(file("restarts.txt"), "utf8").trim().split("\n").length : 0;

  const dockerCalls = () => (fs.existsSync(dockerLog) ? fs.readFileSync(dockerLog, "utf8").trim().split("\n") : []);
  const withCompose = () => {
    write(path.join(work, "compose.yaml"), "services:\n  collector:\n    image: collector\n");
    git(work, "add", "compose.yaml");
    git(work, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "compose");
    git(work, "push", "origin", "main");
    git(live, "pull", "--ff-only", "--quiet", "origin", "main");
  };

  return {
    root,
    env,
    origin,
    live,
    work,
    head,
    merge,
    run,
    file,
    served,
    staged,
    built,
    stamp,
    stagedStamp,
    restarts,
    dockerCalls,
    withCompose,
  };
}

describe("rebuildPlan", () => {
  it("is quiet when the build the page serves is the commit main is at", () => {
    expect(rebuildPlan({ built: "a1b2c3d4", head: "a1b2c3d4", main: "a1b2c3d4" })).toBeNull();
  });
  it("pulls and builds when the checkout and its build are both behind main", () => {
    expect(rebuildPlan({ built: "a1b2c3d4", head: "a1b2c3d4", main: "e5f6a7b8" })).toEqual({
      pull: true,
      build: true,
      why: "the build was made from a1b2c3d",
    });
  });
  it("builds without pulling when the checkout is already at main but its last build did not finish", () => {
    expect(rebuildPlan({ built: "a1b2c3d4", head: "e5f6a7b8", main: "e5f6a7b8" })).toEqual({
      pull: false,
      build: true,
      why: "the build was made from a1b2c3d",
    });
  });
  it("builds when no build ever recorded a commit — the build the page served before this job existed", () => {
    expect(rebuildPlan({ built: null, head: "e5f6a7b8", main: "e5f6a7b8" })).toEqual({
      pull: false,
      build: true,
      why: "no build has recorded a commit",
    });
  });
});

describe("build stamp", () => {
  it("records the commit the build was made from beside the build, and reads it back", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-stamp-"));
    expect(readStamp(dir)).toBeNull();
    const at = new Date("2026-10-25T12:00:00Z");
    writeStamp(dir, "a1b2c3d4", at);
    expect(readStamp(dir)).toEqual({ commit: "a1b2c3d4", built_at: "2026-10-25T12:00:00.000Z" });
    expect(fs.existsSync(path.join(dir, ".next", "collector-build.json"))).toBe(true);
  });
  it("is no stamp at all when the file is missing, unreadable, or names no commit", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-stamp-"));
    write(path.join(dir, ".next", "collector-build.json"), "{not json");
    expect(readStamp(dir)).toBeNull();
    write(path.join(dir, ".next", "collector-build.json"), '{"built_at":"2026-10-25T12:00:00Z"}');
    expect(readStamp(dir)).toBeNull();
  });
});

describe("next.config.ts", () => {
  it("builds into COLLECTOR_DIST_DIR when the rebuild job sets it, and into .next otherwise", async () => {
    const before = process.env.COLLECTOR_DIST_DIR;
    try {
      delete process.env.COLLECTOR_DIST_DIR;
      vi.resetModules();
      expect((await import("@/next.config")).default.distDir).toBe(".next");
      process.env.COLLECTOR_DIST_DIR = STAGING;
      vi.resetModules();
      expect((await import("@/next.config")).default.distDir).toBe(STAGING);
    } finally {
      if (before === undefined) delete process.env.COLLECTOR_DIST_DIR;
      else process.env.COLLECTOR_DIST_DIR = before;
      vi.resetModules();
    }
  });
});

describe("tsconfig.json", () => {
  it("already names the staging folder's types, so a build there leaves the live checkout's tsconfig as committed", () => {
    const include = JSON.parse(fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8")).include as string[];
    expect(include).toEqual(expect.arrayContaining([`${STAGING}/types/**/*.ts`, `${STAGING}/dev/types/**/*.ts`]));
  });
});

describe("swapIn", () => {
  it("puts the staged build where the page serves it and deletes the old one", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-swap-"));
    write(path.join(dir, ".next", "BUILD_ID"), "old\n");
    write(path.join(dir, STAGING, "BUILD_ID"), "new\n");
    swapIn(dir);
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe("new\n");
    expect(fs.readdirSync(dir).sort()).toEqual([".next"]);
  });
  it("works when nothing was served yet", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-swap-"));
    write(path.join(dir, STAGING, "BUILD_ID"), "new\n");
    swapIn(dir);
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe("new\n");
  });
  it("can keep the old build beside the new one and put it back", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-swap-"));
    write(path.join(dir, ".next", "BUILD_ID"), "old\n");
    write(path.join(dir, STAGING, "BUILD_ID"), "new\n");
    swapIn(dir, STAGING, SERVED, true);
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe("new\n");
    expect(fs.readFileSync(path.join(dir, ".next-previous", "BUILD_ID"), "utf8")).toBe("old\n");
    expect(restorePrevious(dir)).toBe(true);
    expect(fs.readFileSync(path.join(dir, ".next", "BUILD_ID"), "utf8")).toBe("old\n");
    expect(fs.existsSync(path.join(dir, ".next-previous"))).toBe(false);
  });
});

describe("restartWait", () => {
  it("lets a build in at once with no restart on record, or five minutes after the last one", () => {
    expect(restartWait(null, 10_000_000)).toBe(0);
    expect(restartWait(10_000_000 - RESTART_GAP_MS, 10_000_000)).toBe(0);
    expect(restartWait(10_000_000 - 60_000, 10_000_000)).toBe(RESTART_GAP_MS - 60_000);
  });
  it("never waits longer than five minutes, even for a record from a clock set ahead", () => {
    expect(restartWait(10_000_000 + 3_600_000, 10_000_000)).toBe(RESTART_GAP_MS);
  });
  it("reads back the restart the job records in the served build", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-restart-"));
    expect(lastRestart(dir)).toBeNull();
    write(path.join(dir, SERVED, "BUILD_ID"), "x\n");
    markRestart(dir, new Date("2026-11-11T12:00:00Z"));
    expect(lastRestart(dir)).toBe(Date.parse("2026-11-11T12:00:00Z"));
  });
});

describe("the rebuild job", () => {
  it("pulls the checkout to main, builds, swaps the build in and restarts the page, with no click (card #122)", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    const newer = w.merge("second");
    expect(w.head(w.live)).not.toBe(newer);

    const r = w.run();
    expect(r.out).toContain("[rebuild]");
    expect(r.code).toBe(0);
    expect(w.head(w.live)).toBe(newer);
    expect(w.served()).toBe("new");
    expect(fs.readFileSync(w.file(`${SERVED}/static/app.js`), "utf8").trim()).toBe("chunk");
    expect(w.stamp()).toBe(newer);
    expect(w.staged()).toBeNull();
    expect(fs.existsSync(w.file(".next-previous"))).toBe(false);
    expect(w.restarts()).toBe(1);
    expect(r.out).toContain("[update] restarted on");

    const again = w.run();
    expect(again.code).toBe(0);
    expect(again.out).toBe("");
    expect(w.restarts()).toBe(1);
  });

  it("keeps the old build serving when the build fails after wiping its folder, as next build does, and says so", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    write(
      w.file("package.json"),
      `${JSON.stringify({ name: "live", scripts: { build: fakeNextBuild("new", true) } }, null, 2)}\n`,
    );
    w.merge("second");

    const r = w.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("build failed");
    expect(w.served()).toBe("old");
    expect(fs.readFileSync(w.file(".next/static/app.js"), "utf8").trim()).toBe("old chunk");
    expect(w.stamp()).toBe(old);
    expect(w.staged()).toBeNull();
    expect(fs.existsSync(w.file(STAGING))).toBe(false);
    expect(w.restarts()).toBe(0);
  });

  it("never builds in the served folder, so the page keeps its build for the whole length of a build", () => {
    const w = world();
    writeStamp(w.live, w.head(w.live));
    const seen = w.file("seen-during-build.txt");
    const build = fakeNextBuild("new", false, `cat .next/BUILD_ID > ${seen} 2>/dev/null;`);
    write(
      w.file("package.json"),
      `${JSON.stringify({ name: "live", scripts: { build, postbuild: `bun ${STAMP_SCRIPT}` } }, null, 2)}\n`,
    );
    w.merge("second");

    expect(w.run().code).toBe(0);
    expect(fs.readFileSync(seen, "utf8").trim()).toBe("old");
    expect(w.served()).toBe("new");
  });

  it("does nothing at all when the build is the one main serves", () => {
    const w = world();
    writeStamp(w.live, w.head(w.live));

    const r = w.run();
    expect(r.code).toBe(0);
    expect(w.built()).toBe(false);
    expect(w.staged()).toBeNull();
    expect(w.restarts()).toBe(0);
  });

  it("leaves Docker alone in a checkout with compose.yaml when the machine has not asked for the container", () => {
    const w = world();
    w.withCompose();
    writeStamp(w.live, w.head(w.live));

    const r = w.run();
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("container:");
    expect(w.dockerCalls()).toEqual([]);
  });

  it("keeps the container on main when the machine asks for it with --container", () => {
    const w = world();
    w.withCompose();
    writeStamp(w.live, w.head(w.live));
    write(path.join(w.root, "state", "config.json"), "{}\n");

    const r = w.run("--container", "--check");
    expect(r.code).toBe(0);
    expect(r.out).toContain("container: would rebuild");
    expect(w.dockerCalls().some((call) => call.startsWith("inspect"))).toBe(true);
    expect(w.dockerCalls().some((call) => call.startsWith("compose"))).toBe(false);
  });

  it("never pulls under --container-only: a newer main waits for the Update button (collector#24)", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    w.merge("second");

    const r = w.run("--container-only");
    expect(r.code).toBe(0);
    expect(w.head(w.live)).toBe(old);
    expect(w.served()).toBe("old");
    expect(w.staged()).toBeNull();
    expect(w.restarts()).toBe(0);
  });

  it("at login, rebuilds the container to the commit the checkout holds, never to a newer main, with no page build or restart (collector#24)", () => {
    const w = world();
    w.withCompose();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    w.merge("second");
    write(path.join(w.root, "state", "config.json"), "{}\n");

    const label = path.join(w.root, "container-label.txt");
    const calls = path.join(w.root, "docker-calls.txt");
    const launches = path.join(w.root, "launchctl-calls.txt");
    const socket = path.join(w.root, "agent.sock");
    const built = path.join(w.root, "checkout-build.txt");
    const shim = (body: string) => `#!/bin/sh\n${body}\n`;
    const fake = (name: string, body: string) => {
      write(path.join(w.root, "bin", name), shim(body));
      fs.chmodSync(path.join(w.root, "bin", name), 0o755);
    };
    write(label, "");
    write(socket, "");
    fake(
      "docker",
      `case "$1" in
  inspect|image) cat "${label}" ;;
  compose) printf '%s\\n' "$*" >> "${calls}"
    printf 'GH_TOKEN=%s\\nCOLLECTOR_DNS_SEARCH=%s\\n' "$GH_TOKEN" "$COLLECTOR_DNS_SEARCH" >> "${calls}"
    printf '%s' "$COLLECTOR_COMMIT" > "${label}" ;;
  *) exit 1 ;;
esac`,
    );
    fake("gh", "printf '%s\\n' gho_test");
    fake("tailscale", `printf '%s\\n' '{"MagicDNSSuffix":"tail1.ts.net"}'`);
    fake("launchctl", `printf '%s\\n' "$*" >> "${launches}"; printf '%s\\n' "${socket}"`);
    fake("curl", "exit 0");
    write(
      path.join(w.live, "package.json"),
      `${JSON.stringify({ name: "live", scripts: { build: `touch ${built}` } })}\n`,
    );

    const r = w.run("--container-only");
    expect(r.code).toBe(0);
    expect(w.head(w.live)).toBe(old);
    expect(w.served()).toBe("old");
    expect(w.staged()).toBeNull();
    expect(w.restarts()).toBe(0);
    expect(fs.existsSync(built)).toBe(false);

    const logged = fs.readFileSync(calls, "utf8");
    expect(logged).toContain("compose up -d --build collector");
    expect(logged).toContain("GH_TOKEN=gho_test");
    expect(logged).toContain("COLLECTOR_DNS_SEARCH=tail1.ts.net");
    expect(fs.readFileSync(label, "utf8")).toBe(old);
    expect(r.out).toContain("container: built");
    expect(r.out).toContain("answers on 127.0.0.1:4002");

    const asked = fs.readFileSync(launches, "utf8");
    expect(asked).toContain("getenv SSH_AUTH_SOCK");
    expect(asked).not.toContain("kickstart");
  });

  function containerFakes(w: ReturnType<typeof world>, published: string) {
    const label = path.join(w.root, "container-label.txt");
    const ports = path.join(w.root, "container-ports.txt");
    const calls = path.join(w.root, "compose-calls.txt");
    const socket = path.join(w.root, "agent.sock");
    const fake = (name: string, body: string) => {
      write(path.join(w.root, "bin", name), `#!/bin/sh\n${body}\n`);
      fs.chmodSync(path.join(w.root, "bin", name), 0o755);
    };
    write(label, w.head(w.live));
    write(ports, published);
    write(socket, "");
    w.env.SSH_AUTH_SOCK = socket;
    write(path.join(w.root, "state", "config.json"), "{}\n");
    fake(
      "docker",
      `case "$1" in
  inspect|image) cat "${label}" ;;
  port) cat "${ports}" ;;
  compose) printf '%s\\n' "$*" >> "${calls}"
    printf 'GH_TOKEN=%s\\nCOLLECTOR_DNS_SEARCH=%s\\nSSH_AUTH_SOCK=%s\\n' "$GH_TOKEN" "$COLLECTOR_DNS_SEARCH" "$SSH_AUTH_SOCK" >> "${calls}"
    printf '127.0.0.1:%s\\n' "$COLLECTOR_HOST_PORT" > "${ports}" ;;
  *) exit 1 ;;
esac`,
    );
    fake("gh", "printf '%s\\n' gho_test");
    fake("tailscale", `printf '%s\\n' '{"MagicDNSSuffix":"tail1.ts.net"}'`);
    fake("launchctl", `printf '%s\\n' "${socket}"`);
    fake("curl", "exit 0");
    return { calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : ""), socket };
  }

  it("moves a current container onto port 4000 at the cutover, with the host's settings (collector#572)", () => {
    const w = world();
    w.withCompose();
    writeStamp(w.live, w.head(w.live));
    const fakes = containerFakes(w, "127.0.0.1:4002\n");
    w.env.COLLECTOR_HOST_PORT = "4000";

    const r = w.run("--container-only");
    expect(r.code).toBe(0);
    const logged = fakes.calls();
    expect(logged).toContain("compose up -d --build collector");
    expect(logged).toContain("GH_TOKEN=gho_test");
    expect(logged).toContain("COLLECTOR_DNS_SEARCH=tail1.ts.net");
    expect(logged).toContain(`SSH_AUTH_SOCK=${fakes.socket}`);
    expect(r.out).toContain("not published on 127.0.0.1:4000");
    expect(r.out).toContain("answers on 127.0.0.1:4000");
  });

  it("leaves a current container alone when it already publishes the port (collector#572)", () => {
    const w = world();
    w.withCompose();
    writeStamp(w.live, w.head(w.live));
    const fakes = containerFakes(w, "127.0.0.1:4000\n[::1]:4000\n");
    w.env.COLLECTOR_HOST_PORT = "4000";

    const r = w.run("--container-only");
    expect(r.code).toBe(0);
    expect(fakes.calls()).toBe("");
    expect(r.out).not.toContain("rebuilding");
  });

  it("never restarts twice within five minutes: a newer main stays staged until a later run puts it in service", () => {
    const w = world();
    writeStamp(w.live, w.head(w.live));
    const second = w.merge("second");
    expect(w.run().code).toBe(0);
    expect(w.restarts()).toBe(1);

    const third = w.merge("third");
    const soon = w.run();
    expect(soon.code).toBe(0);
    expect(soon.out).toContain("stays staged");
    expect(w.stamp()).toBe(second);
    expect(w.stagedStamp()).toBe(third);
    expect(w.restarts()).toBe(1);

    const quiet = w.run();
    expect(quiet.out).not.toContain("rebuilding");
    expect(w.restarts()).toBe(1);
    expect(w.run("--check").out).toContain("would swap it in and restart the page once five minutes have passed");

    markRestart(w.live, new Date(Date.now() - RESTART_GAP_MS - 1000));
    const later = w.run();
    expect(later.code).toBe(0);
    expect(later.out).not.toContain("rebuilding");
    expect(w.stamp()).toBe(third);
    expect(w.staged()).toBeNull();
    expect(w.restarts()).toBe(2);
    expect(w.run().out).toBe("");
    expect(w.restarts()).toBe(2);
  });

  it("puts a build left staged by an older Collector in service with no click", () => {
    const w = world();
    writeStamp(w.live, w.head(w.live));
    const newer = w.merge("second");
    git(w.live, "pull", "--quiet", "origin", "main");
    write(w.file(`${STAGING}/BUILD_ID`), "new\n");
    writeStamp(w.live, newer, new Date(), STAGING);

    const r = w.run();
    expect(r.code).toBe(0);
    expect(w.served()).toBe("new");
    expect(w.stamp()).toBe(newer);
    expect(w.restarts()).toBe(1);
  });

  it("removes a staged build of another commit when the page already serves main", () => {
    const w = world();
    const first = w.head(w.live);
    const newer = w.merge("second");
    writeStamp(w.live, newer);
    write(w.file(`${STAGING}/BUILD_ID`), "older\n");
    writeStamp(w.live, first, new Date(), STAGING);

    const r = w.run();
    expect(r.code).toBe(0);
    expect(r.out).toContain("removed a staged build");
    expect(fs.existsSync(w.file(STAGING))).toBe(false);
    expect(w.served()).toBe("old");
    expect(w.stamp()).toBe(newer);
    expect(w.restarts()).toBe(0);
  });

  it("--check reports what a run would do, from the last fetch, and touches nothing", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    w.merge("second");

    expect(w.run("--check").out).toContain("nothing to do");
    expect(w.head(w.live)).toBe(old);

    git(w.live, "fetch", "--quiet", "origin", "main");
    const r = w.run("--check");
    expect(r.code).toBe(0);
    expect(r.out).toContain("would");
    expect(w.head(w.live)).toBe(old);
    expect(w.built()).toBe(false);
    expect(w.stamp()).toBe(old);
  });

  it("serves main again after a local commit on the serving checkout left it unable to fast-forward", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    write(path.join(w.live, "notes.md"), "a local commit nobody pushed\n");
    git(w.live, "add", "notes.md");
    git(w.live, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "local only");
    const stray = w.head(w.live);
    const newer = w.merge("second");

    const r = w.run();
    expect(r.code).toBe(0);
    expect(r.out).toContain(short(stray));
    expect(w.head(w.live)).toBe(newer);
    expect(w.served()).toBe("new");
    expect(w.stamp()).toBe(newer);
    expect(w.restarts()).toBe(1);
  });

  it("keeps serving the old build when the serving checkout holds changes of its own that a reset would lose", () => {
    const w = world();
    const old = w.head(w.live);
    writeStamp(w.live, old);
    git(w.live, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "--allow-empty", "-m", "local only");
    write(path.join(w.live, "notes.md"), "an edit nobody committed\n");
    w.merge("second");

    const r = w.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("uncommitted");
    expect(w.served()).toBe("old");
    expect(w.stamp()).toBe(old);
    expect(w.restarts()).toBe(0);
  });

  it("refuses a checkout that is not on main rather than building another branch", () => {
    const w = world();
    writeStamp(w.live, w.head(w.live));
    w.merge("second");
    git(w.live, "checkout", "-b", "other");

    const r = w.run();
    expect(r.code).toBe(1);
    expect(r.out).toContain("not main");
    expect(w.built()).toBe(false);
  });
});
