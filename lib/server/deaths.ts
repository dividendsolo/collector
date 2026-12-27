import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Side } from "../update";
import { readUpdateRun, updateRunning } from "../update";
import { STATE_DIR } from "./paths";

export const LIFECYCLE_FILE = "lifecycle.json";
export const HEARTBEAT_MS = 5000;
export const MAX_DEATHS = 200;

export type EndKind = "stop" | "update";

export interface EndMark {
  at: string;
  kind: EndKind;
}

export interface RunMark {
  startedAt: string;
  lastAliveAt: string;
  pid: number;
  buildId: string | null;
  commit: string | null;
  ended?: EndMark;
}

export interface DeathRecord {
  lastAliveAt: string;
  cameBackAt: string;
  uptimeSeconds: number;
  buildId: string | null;
  commit: string | null;
  cause: string;
  signal: number | null;
  exitCode: number | null;
}

export interface LifecycleState {
  run: RunMark | null;
  deaths: DeathRecord[];
}

export type Ask = (command: string, ...args: string[]) => string;

const ask: Ask = (command, ...args) => {
  try {
    const r = spawnSync(command, args, { encoding: "utf8", timeout: 5000 });
    return r.status === 0 ? r.stdout || "" : "";
  } catch {
    return "";
  }
};

export const lifecyclePath = (stateDir: string = STATE_DIR) => path.join(stateDir, LIFECYCLE_FILE);

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const textOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);

const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function readRun(v: unknown): RunMark | null {
  if (!isRecord(v)) return null;
  if (typeof v.startedAt !== "string" || typeof v.lastAliveAt !== "string") return null;
  const ended =
    isRecord(v.ended) && typeof v.ended.at === "string" && (v.ended.kind === "stop" || v.ended.kind === "update")
      ? { at: v.ended.at, kind: v.ended.kind as EndKind }
      : undefined;
  return {
    startedAt: v.startedAt,
    lastAliveAt: v.lastAliveAt,
    pid: typeof v.pid === "number" ? v.pid : 0,
    buildId: textOrNull(v.buildId),
    commit: textOrNull(v.commit),
    ...(ended ? { ended } : {}),
  };
}

function readDeath(v: unknown): DeathRecord | null {
  if (!isRecord(v)) return null;
  if (typeof v.lastAliveAt !== "string" || typeof v.cameBackAt !== "string") return null;
  return {
    lastAliveAt: v.lastAliveAt,
    cameBackAt: v.cameBackAt,
    uptimeSeconds: typeof v.uptimeSeconds === "number" ? v.uptimeSeconds : 0,
    buildId: textOrNull(v.buildId),
    commit: textOrNull(v.commit),
    cause: typeof v.cause === "string" && v.cause ? v.cause : "unknown",
    signal: numOrNull(v.signal),
    exitCode: numOrNull(v.exitCode),
  };
}

export function readLifecycle(file = lifecyclePath()): LifecycleState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { run: null, deaths: [] };
  }
  if (!isRecord(parsed)) return { run: null, deaths: [] };
  const deaths = Array.isArray(parsed.deaths)
    ? parsed.deaths.map(readDeath).filter((d): d is DeathRecord => d !== null)
    : [];
  return { run: readRun(parsed.run), deaths };
}

export function writeLifecycle(state: LifecycleState, file = lifecyclePath()): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`);
  fs.renameSync(tmp, file);
}

const SIGNAL_NAMES: Record<number, string> = {
  1: "SIGHUP",
  2: "SIGINT",
  3: "SIGQUIT",
  6: "SIGABRT",
  9: "SIGKILL",
  11: "SIGSEGV",
  13: "SIGPIPE",
  14: "SIGALRM",
  15: "SIGTERM",
};

export function signalName(signal: number): string {
  return SIGNAL_NAMES[signal] ?? `signal ${signal}`;
}

export function classifyExit(status: number | null | undefined): {
  cause: string;
  signal: number | null;
  exitCode: number | null;
} {
  if (status === null || status === undefined) return { cause: "unknown", signal: null, exitCode: null };
  const signal = status & 0x7f;
  if (signal) {
    const cause = signal === 9 ? "force-killed" : `killed by ${signalName(signal)}`;
    return { cause, signal, exitCode: null };
  }
  const exitCode = (status >> 8) & 0xff;
  return { cause: `exit code ${exitCode}`, signal: null, exitCode };
}

export function lastExitStatus(label: string, run: Ask = ask): number | null {
  if (!label) return null;
  const out = run("launchctl", "list", label);
  const m = /"LastExitStatus"\s*=\s*(-?\d+)/.exec(out);
  return m ? Number(m[1]) : null;
}

export function exitCauseOf(label: string | null, run: Ask = ask) {
  if (!label) return classifyExit(null);
  return classifyExit(lastExitStatus(label, run));
}

export interface OpenOptions {
  build: Side;
  pid?: number;
  now?: Date;
  stateDir?: string;
  label?: string | null;
  ask?: Ask;
  cause?: { cause: string; signal: number | null; exitCode: number | null };
}

export function openRun(options: OpenOptions): { state: LifecycleState; death: DeathRecord | null } {
  const dir = options.stateDir ?? STATE_DIR;
  const file = lifecyclePath(dir);
  const state = readLifecycle(file);
  const now = options.now ?? new Date();
  let death: DeathRecord | null = null;
  const previous = state.run;
  if (previous && !previous.ended) {
    const cause = options.cause ?? exitCauseOf(options.label === undefined ? null : options.label, options.ask);
    const updating = updateRunning(readUpdateRun(dir));
    if (!updating && cause.signal !== 15) {
      const started = Date.parse(previous.startedAt);
      const alive = Date.parse(previous.lastAliveAt);
      const uptimeSeconds =
        Number.isFinite(started) && Number.isFinite(alive) ? Math.max(0, Math.round((alive - started) / 1000)) : 0;
      death = {
        lastAliveAt: previous.lastAliveAt,
        cameBackAt: now.toISOString(),
        uptimeSeconds,
        buildId: previous.buildId,
        commit: previous.commit,
        ...cause,
      };
      state.deaths = [...state.deaths, death].slice(-MAX_DEATHS);
    }
  }
  state.run = {
    startedAt: now.toISOString(),
    lastAliveAt: now.toISOString(),
    pid: options.pid ?? process.pid,
    buildId: options.build.id,
    commit: options.build.commit,
  };
  writeLifecycle(state, file);
  return { state, death };
}

export function heartbeat(now: Date = new Date(), stateDir?: string, pid?: number): boolean {
  const file = lifecyclePath(stateDir);
  const state = readLifecycle(file);
  if (!state.run || state.run.ended) return false;
  if (pid !== undefined && state.run.pid !== pid) return false;
  state.run.lastAliveAt = now.toISOString();
  writeLifecycle(state, file);
  return true;
}

export function endKind(stateDir?: string, run = readUpdateRun(stateDir)): EndKind {
  return run && (updateRunning(run) || run.phase === "updating") ? "update" : "stop";
}

export function closeRun(kind: EndKind, now: Date = new Date(), stateDir?: string, pid?: number): boolean {
  const file = lifecyclePath(stateDir);
  const state = readLifecycle(file);
  if (!state.run || state.run.ended) return false;
  if (pid !== undefined && state.run.pid !== pid) return false;
  const at = now.toISOString();
  state.run.ended = { at, kind };
  state.run.lastAliveAt = at;
  writeLifecycle(state, file);
  return true;
}

export function readDeaths(stateDir?: string): DeathRecord[] {
  return readLifecycle(lifecyclePath(stateDir)).deaths;
}

export function deathLine(death: DeathRecord): string {
  return `[server] previous run died: last alive ${death.lastAliveAt}, came back ${death.cameBackAt}, up ${death.uptimeSeconds} s, build ${death.commit?.slice(0, 7) ?? "none"}, cause ${death.cause}`;
}
