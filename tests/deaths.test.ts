import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Ask,
  classifyExit,
  closeRun,
  endKind,
  heartbeat,
  lifecyclePath,
  openRun,
  readDeaths,
  readLifecycle,
} from "@/lib/server/deaths";
import { deathWarning, warnings } from "@/lib/server/warnings";

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "collector-deaths-"));
const build = { id: "build-1", commit: "c775ff20000" };

const askWith =
  (status: number): Ask =>
  (_command, ...args) =>
    args[0] === "list" && args[1] === "job" ? `{\n\t"LastExitStatus" = ${status};\n};` : "";

describe("collector death records", () => {
  it("classifies launchd's last exit status as a force-kill, an exit code or unknown", () => {
    expect(classifyExit(9)).toEqual({ cause: "force-killed", signal: 9, exitCode: null });
    expect(classifyExit(15)).toEqual({ cause: "killed by SIGTERM", signal: 15, exitCode: null });
    expect(classifyExit(768)).toEqual({ cause: "exit code 3", signal: null, exitCode: 3 });
    expect(classifyExit(null)).toEqual({ cause: "unknown", signal: null, exitCode: null });
  });

  it("writes no death on the first start", () => {
    const stateDir = dir();
    const started = new Date("2026-12-27T11:00:00.000Z");
    const opened = openRun({ build, stateDir, now: started, pid: 10 });
    expect(opened.death).toBeNull();
    expect(readDeaths(stateDir)).toEqual([]);
    expect(readLifecycle(lifecyclePath(stateDir)).run).toMatchObject({
      startedAt: started.toISOString(),
      lastAliveAt: started.toISOString(),
      pid: 10,
      commit: build.commit,
    });
  });

  it("writes no death when the run ended with a SIGTERM stop or an update", () => {
    const stateDir = dir();
    const t0 = new Date("2026-12-27T11:00:00.000Z");
    openRun({ build, stateDir, now: t0, pid: 10 });
    expect(closeRun("stop", new Date("2026-12-27T11:10:00.000Z"), stateDir, 10)).toBe(true);
    openRun({ build, stateDir, now: new Date("2026-12-27T11:11:00.000Z"), pid: 20 });
    expect(readDeaths(stateDir)).toEqual([]);

    fs.writeFileSync(
      path.join(stateDir, "update.json"),
      JSON.stringify({ phase: "updating", why: "an update started", at: "2026-12-27T11:12:00.000Z" }),
    );
    expect(endKind(stateDir)).toBe("update");
    closeRun(endKind(stateDir), new Date("2026-12-27T11:12:05.000Z"), stateDir, 20);
    openRun({ build, stateDir, now: new Date("2026-12-27T11:13:00.000Z"), pid: 30 });
    expect(readDeaths(stateDir)).toEqual([]);
  });

  it("records a death when a run ends with no stop and no update, with unknown when launchd reports nothing", () => {
    const stateDir = dir();
    openRun({ build, stateDir, now: new Date("2026-12-27T10:00:00.000Z"), pid: 10 });
    heartbeat(new Date("2026-12-27T10:05:00.000Z"), stateDir, 10);
    const back = new Date("2026-12-27T10:06:00.000Z");
    const opened = openRun({ build, stateDir, now: back, pid: 20, label: null });
    expect(opened.death).toEqual({
      lastAliveAt: "2026-12-27T10:05:00.000Z",
      cameBackAt: back.toISOString(),
      uptimeSeconds: 300,
      buildId: "build-1",
      commit: "c775ff20000",
      cause: "unknown",
      signal: null,
      exitCode: null,
    });
    expect(readDeaths(stateDir)).toHaveLength(1);
  });

  it("reads the exit cause launchd reports for the job and writes force-killed", () => {
    const stateDir = dir();
    openRun({ build, stateDir, now: new Date("2026-12-27T11:00:00.000Z"), pid: 10 });
    const opened = openRun({
      build,
      stateDir,
      now: new Date("2026-12-27T11:05:00.000Z"),
      pid: 20,
      label: "job",
      ask: askWith(9),
    });
    expect(opened.death?.cause).toBe("force-killed");
    expect(opened.death?.signal).toBe(9);
  });

  it("writes no death when an update is in flight or launchd reports a SIGTERM stop without a handler mark", () => {
    const stateDir = dir();
    openRun({ build, stateDir, now: new Date("2026-12-27T11:00:00.000Z"), pid: 10 });
    const stopped = openRun({
      build,
      stateDir,
      now: new Date("2026-12-27T11:05:00.000Z"),
      pid: 20,
      label: "job",
      ask: askWith(15),
    });
    expect(stopped.death).toBeNull();

    closeRun("stop", new Date("2026-12-27T11:05:30.000Z"), stateDir, 20);
    openRun({ build, stateDir, now: new Date("2026-12-27T11:06:00.000Z"), pid: 30 });
    fs.writeFileSync(
      path.join(stateDir, "update.json"),
      JSON.stringify({ phase: "updating", why: "an update started", at: new Date().toISOString() }),
    );
    const updated = openRun({
      build,
      stateDir,
      now: new Date("2026-12-27T11:07:00.000Z"),
      pid: 40,
      label: "job",
      ask: askWith(9),
    });
    expect(updated.death).toBeNull();
    expect(readDeaths(stateDir)).toEqual([]);
  });

  it("counts every death when a server dies again and again", () => {
    const stateDir = dir();
    openRun({ build, stateDir, now: new Date("2026-12-27T11:00:00.000Z"), pid: 10 });
    openRun({ build, stateDir, now: new Date("2026-12-27T11:00:20.000Z"), pid: 20, label: null });
    openRun({ build, stateDir, now: new Date("2026-12-27T11:00:40.000Z"), pid: 30, label: null });
    openRun({ build, stateDir, now: new Date("2026-12-27T11:01:00.000Z"), pid: 40, label: null });
    expect(readDeaths(stateDir)).toHaveLength(3);
  });

  it("shows one warning for today's deaths with the last time and cause, and none when today had no death", () => {
    const now = new Date("2026-12-27T15:00:00.000Z").getTime();
    const death = {
      lastAliveAt: "2026-12-27T11:02:00.000Z",
      cameBackAt: "2026-12-27T11:03:00.000Z",
      uptimeSeconds: 120,
      buildId: "b1",
      commit: "c775ff2",
      cause: "force-killed",
      signal: 9,
      exitCode: null,
    };
    const row = deathWarning([death], now);
    expect(row?.group).toBe("cant-work");
    expect(row?.level).toBe("warn");
    expect(row?.text).toMatch(/^Collector restarted 1 time today, last at \d\d:\d\d, force-killed$/);
    expect(row?.tip?.facts).toHaveLength(1);
    expect(row?.tip?.facts[0][1]).toContain("up 2 min");
    expect(row?.tip?.facts[0][1]).toContain("c775ff2");
    expect(deathWarning([death], new Date("2026-12-28T15:00:00.000Z").getTime())).toBeNull();
    expect(deathWarning([death, death], now)?.text).toMatch(/^Collector restarted 2 times today/);
  });

  it("puts the death warning into Collector's warning list only when there are deaths today", () => {
    const base = { github: {}, services: [], domains: [], ticketsError: null, x: null, ai: [] } as any;
    const now = new Date("2026-12-27T15:00:00.000Z").getTime();
    const death = {
      lastAliveAt: "2026-12-27T11:02:00.000Z",
      cameBackAt: "2026-12-27T11:03:00.000Z",
      uptimeSeconds: 120,
      buildId: null,
      commit: null,
      cause: "unknown",
      signal: null,
      exitCode: null,
    };
    expect(warnings({ ...base, cfg: {}, machines: [], now, deaths: [] })).toEqual([]);
    expect(warnings({ ...base, cfg: {}, machines: [], now, deaths: [death] })[0].text).toContain(
      "Collector restarted 1 time today",
    );
  });
});
