import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readStamp, SERVED, STAGING, writeStamp } from "@/lib/rebuild";
import { listenerPids, readVersion, stopServer } from "@/lib/restart";
import { pendingCommit, readRunFile, rememberServed, restartCommand, servedSide, stagedSide } from "@/lib/update";

const ROOT = process.cwd();
const APPLY = path.join(ROOT, "scripts", "apply-update.ts");
const FAKE_SERVER = path.join(ROOT, "tests", "fixtures", "fake-server.ts");

const write = (p: string, body: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};

function world(served: { id: string; commit: string }, staged?: { id: string; commit: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-update-"));
  write(path.join(dir, SERVED, "BUILD_ID"), `${served.id}\n`);
  writeStamp(dir, served.commit);
  if (staged) {
    write(path.join(dir, STAGING, "BUILD_ID"), `${staged.id}\n`);
    writeStamp(dir, staged.commit, new Date(), STAGING);
  }
  const id = (folder: string) =>
    fs.existsSync(path.join(dir, folder, "BUILD_ID"))
      ? fs.readFileSync(path.join(dir, folder, "BUILD_ID"), "utf8").trim()
      : null;
  const apply = () =>
    spawnSync("bun", [APPLY, "--dir", dir, "--restart", "echo restarted > restarted.txt"], {
      cwd: dir,
      encoding: "utf8",
    });
  return {
    dir,
    id,
    apply,
    restarted: () => fs.existsSync(path.join(dir, "restarted.txt")),
    stagedStamp: () => readStamp(dir, STAGING)?.commit ?? null,
    stamp: () => readStamp(dir)?.commit ?? null,
  };
}

describe("the two builds", () => {
  it("finds no staged build when none waits, and the staged one when it does", () => {
    expect(stagedSide(world({ id: "old", commit: "a1b2c3d4" }).dir)).toBeNull();
    const w = world({ id: "old", commit: "a1b2c3d4" }, { id: "new", commit: "e5f6a7b8" });
    expect(stagedSide(w.dir)).toEqual({ id: "new", commit: "e5f6a7b8" });
  });

  it("reads the running build from boot, not from the folder a swap has already moved", () => {
    const before = readStamp(ROOT)?.commit ?? null;
    const w = world({ id: "new", commit: "e5f6a7b8" });
    try {
      rememberServed({ id: "old", commit: "a1b2c3d4" });
      expect(servedSide(w.dir)).toEqual({ id: "old", commit: "a1b2c3d4" });
    } finally {
      rememberServed({ id: null, commit: null });
    }
    expect(servedSide(w.dir)).toEqual({ id: "new", commit: "e5f6a7b8" });
    expect(readStamp(ROOT)?.commit ?? null).toBe(before);
  });
});

describe("pendingCommit", () => {
  it("is the staged build's commit while one waits, and the served one's otherwise", () => {
    const waiting = world({ id: "old", commit: "a1b2c3d4" }, { id: "new", commit: "e5f6a7b8" });
    expect(pendingCommit(waiting.dir)).toBe("e5f6a7b8");
    const current = world({ id: "old", commit: "a1b2c3d4" });
    expect(pendingCommit(current.dir)).toBe("a1b2c3d4");
  });
});

describe("restartCommand", () => {
  it("is the launchd job the page is served by, whole", () => {
    expect(restartCommand("com.example.collector")).toBe(
      `launchctl kickstart -k gui/${process.getuid ? process.getuid() : ""}/com.example.collector`,
    );
  });
});

describe("scripts/apply-update.ts", () => {
  it("moves the staged build into the served folder and restarts on it, once", () => {
    const w = world({ id: "old", commit: "a1b2c3d4" }, { id: "new", commit: "e5f6a7b8" });
    const r = w.apply();
    expect(r.status).toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain("[update]");
    expect(w.id(SERVED)).toBe("new");
    expect(w.stamp()).toBe("e5f6a7b8");
    expect(fs.existsSync(path.join(w.dir, STAGING))).toBe(false);
    expect(fs.existsSync(path.join(w.dir, ".next-previous"))).toBe(false);
    expect(w.restarted()).toBe(true);

    const again = w.apply();
    expect(again.status).toBe(0);
    expect(`${again.stdout}${again.stderr}`).toContain("nothing staged");
    expect(w.id(SERVED)).toBe("new");
  });

  it("leaves the served build alone, and never restarts, when nothing is staged", () => {
    const w = world({ id: "old", commit: "a1b2c3d4" });
    const r = w.apply();
    expect(r.status).toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain("nothing staged");
    expect(w.id(SERVED)).toBe("old");
    expect(w.stamp()).toBe("a1b2c3d4");
    expect(w.restarted()).toBe(false);
  });

  it("keeps the staged build and says so when the restart itself fails", () => {
    const w = world({ id: "old", commit: "a1b2c3d4" }, { id: "new", commit: "e5f6a7b8" });
    const r = spawnSync("bun", [APPLY, "--dir", w.dir, "--restart", "exit 3"], { cwd: w.dir, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(`${r.stdout}${r.stderr}`).toContain("could not restart");
    expect(w.id(SERVED)).toBe("new");
    expect(w.id(STAGING)).toBeNull();
    expect(w.stagedStamp()).toBeNull();
  });
});

const freePort = () =>
  new Promise<number>((done, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close(() => done(port));
    });
  });

const waitVersion = async (port: number, id: string, ms = 10_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if ((await readVersion("127.0.0.1", port, 500)) === id) return true;
    await new Promise((done) => setTimeout(done, 100));
  }
  return (await readVersion("127.0.0.1", port, 500)) === id;
};

const startFake = (dir: string, port: number) => {
  const child = spawn("bun", ["run", "start"], {
    cwd: dir,
    env: { ...process.env, COLLECTOR_PORT: String(port) },
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return child;
};

const stopPort = async (port: number) => {
  for (const pid of listenerPids(port)) stopServer(pid, 2000);
  await new Promise((done) => setTimeout(done, 100));
};

function serverWorld(stagedId: string, stagedCommit: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-self-"));
  write(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name: "live", scripts: { start: `bun ${FAKE_SERVER}` } })}\n`,
  );
  write(path.join(dir, SERVED, "BUILD_ID"), "old\n");
  writeStamp(dir, "a1b2c3d4");
  write(path.join(dir, STAGING, "BUILD_ID"), `${stagedId}\n`);
  writeStamp(dir, stagedCommit, new Date(), STAGING);
  const status = path.join(dir, "status.json");
  const id = (folder = SERVED) => fs.readFileSync(path.join(dir, folder, "BUILD_ID"), "utf8").trim();
  const run = (port: number, oldPid: number, wait = "1500") =>
    spawnSync(
      "bun",
      [
        APPLY,
        "--dir",
        dir,
        "--self",
        "--port",
        String(port),
        "--serve-pid",
        String(oldPid),
        "--wait",
        wait,
        "--status",
        status,
      ],
      { cwd: dir, encoding: "utf8", timeout: 20_000 },
    );
  return { dir, status, id, run };
}

describe("scripts/apply-update.ts restarting a Collector started by hand", () => {
  it("swaps the build in, stops the old server and starts the new one on the same port", async () => {
    const w = serverWorld("new", "e5f6a7b8");
    const port = await freePort();
    startFake(w.dir, port);
    try {
      expect(await waitVersion(port, "old")).toBe(true);
      const oldPid = listenerPids(port)[0];
      const r = w.run(port, oldPid);
      expect(r.status).toBe(0);
      expect(`${r.stdout}${r.stderr}`).toContain("restarted on");
      expect(w.id()).toBe("new");
      expect(readStamp(w.dir)?.commit).toBe("e5f6a7b8");
      expect(fs.existsSync(path.join(w.dir, STAGING))).toBe(false);
      expect(fs.existsSync(path.join(w.dir, ".next-previous"))).toBe(false);
      expect(await waitVersion(port, "new", 5000)).toBe(true);
      expect(listenerPids(port)).not.toContain(oldPid);
      expect(listenerPids(port).length).toBeGreaterThan(0);
    } finally {
      await stopPort(port);
    }
  });

  it("puts the old build back and starts it when the new server does not answer, and says why", async () => {
    const w = serverWorld("mute", "e5f6a7b8");
    const port = await freePort();
    startFake(w.dir, port);
    try {
      expect(await waitVersion(port, "old")).toBe(true);
      const oldPid = listenerPids(port)[0];
      const r = w.run(port, oldPid, "800");
      expect(r.status).toBe(1);
      const run = readRunFile(w.status);
      expect(run?.phase).toBe("failed");
      expect(run?.why).toContain("did not answer");
      expect(run?.why).toContain("old build was put back and started");
      expect(w.id()).toBe("old");
      expect(readStamp(w.dir)?.commit).toBe("a1b2c3d4");
      expect(fs.existsSync(path.join(w.dir, STAGING))).toBe(false);
      expect(fs.existsSync(path.join(w.dir, ".next-previous"))).toBe(false);
      expect(await waitVersion(port, "old", 5000)).toBe(true);
      expect(listenerPids(port)).not.toContain(oldPid);
    } finally {
      await stopPort(port);
    }
  });

  it("puts the old build back when the new server exits at once", async () => {
    const w = serverWorld("exit", "e5f6a7b8");
    const port = await freePort();
    startFake(w.dir, port);
    try {
      expect(await waitVersion(port, "old")).toBe(true);
      const oldPid = listenerPids(port)[0];
      const r = w.run(port, oldPid);
      expect(r.status).toBe(1);
      const run = readRunFile(w.status);
      expect(run?.phase).toBe("failed");
      expect(run?.why).toContain("exited (code 7)");
      expect(run?.why).toContain("old build was put back and started");
      expect(w.id()).toBe("old");
      expect(await waitVersion(port, "old", 5000)).toBe(true);
    } finally {
      await stopPort(port);
    }
  });

  it("never stops a server on the port that is serving another checkout", async () => {
    const other = serverWorld("new", "e5f6a7b8");
    const target = serverWorld("new", "e5f6a7b8");
    const port = await freePort();
    startFake(other.dir, port);
    try {
      expect(await waitVersion(port, "old")).toBe(true);
      const decoy = listenerPids(port)[0];
      const r = spawnSync("bun", [APPLY, "--dir", target.dir, "--self", "--port", String(port), "--wait", "800"], {
        cwd: target.dir,
        encoding: "utf8",
        timeout: 20_000,
      });
      expect(r.status).toBe(1);
      expect(`${r.stdout}${r.stderr}`).toContain("not serving");
      expect(listenerPids(port)).toContain(decoy);
      expect(await waitVersion(port, "old", 5000)).toBe(true);
      expect(target.id()).toBe("old");
      expect(target.id(STAGING)).toBe("new");
    } finally {
      await stopPort(port);
    }
  });
});
