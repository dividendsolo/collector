import fs from "node:fs";
import path from "node:path";
import { ROOT, STATE_DIR } from "./paths";

export const STATE_FILES = [
  "config.json",
  "inbox.json",
  "proposals.json",
  "briefs.json",
  "jog-runs.json",
  "full-roasts.json",
  "session-cards.json",
];

const OLD_LOGIN_COPY = "claude-login.json";

export function retireLoginCopy(stateDir: string = STATE_DIR): boolean {
  const file = path.join(stateDir, OLD_LOGIN_COPY);
  if (!fs.existsSync(file)) return false;
  try {
    fs.rmSync(file);
    return true;
  } catch {
    return false;
  }
}

function move(from: string, to: string, stateDir: string) {
  fs.mkdirSync(stateDir, { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    fs.copyFileSync(from, to);
    fs.rmSync(from, { force: true });
  }
}

export function adoptStateDir(stateDir: string = STATE_DIR, legacyDir: string = ROOT): string[] {
  if (path.resolve(stateDir) === path.resolve(legacyDir)) return [];
  const moved: string[] = [];
  for (const name of STATE_FILES) {
    const from = path.join(legacyDir, name);
    const to = path.join(stateDir, name);
    if (!fs.existsSync(from) || fs.existsSync(to)) continue;
    try {
      move(from, to, stateDir);
    } catch {
      continue;
    }
    moved.push(name);
  }
  return moved;
}

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const held = (v: unknown) => (Array.isArray(v) ? v.length : isRecord(v) ? Object.keys(v).length : 0);

const records = (state: unknown) =>
  isRecord(state) ? Object.values(state).reduce((n: number, item) => n + held(item), 0) : 0;

export const counts = (name: string, state: unknown): string => {
  if (name === "briefs.json") {
    const briefs = (state ?? {}) as { archived?: unknown; read?: unknown };
    return `${held(briefs.archived)} archived, ${held(briefs.read)} read`;
  }
  return `${records(state)} entries`;
};

export interface StrayState {
  path: string;
  counts: string;
  line: string;
}

export function strayStateFiles(legacyDir: string = ROOT, stateDir: string = STATE_DIR): StrayState[] {
  if (path.resolve(legacyDir) === path.resolve(stateDir)) return [];
  const strays: StrayState[] = [];
  for (const name of STATE_FILES) {
    const file = path.join(legacyDir, name);
    if (!fs.existsSync(file)) continue;
    const state = readJson(file);
    const found = state === undefined ? "not JSON" : counts(name, state);
    strays.push({
      path: file,
      counts: found,
      line: `${file} is in the checkout, not in ${stateDir}: ${found}. Merge it with: bun scripts/merge-state.ts ${file}`,
    });
  }
  return strays;
}

export const mergeState = (current: unknown, stray: unknown): unknown => {
  if (Array.isArray(current) && Array.isArray(stray)) {
    const seen = new Set<string>();
    const merged = [];
    for (const item of [...current, ...stray]) {
      const key = JSON.stringify(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }
  if (isRecord(current) && isRecord(stray)) {
    const merged: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(stray))
      merged[key] = key in merged ? mergeState(merged[key], value) : value;
    return merged;
  }
  return current;
};

export interface MergeResult {
  to: string;
  before: string;
  after: string;
}

export function mergeStateFile(from: string, stateDir: string = STATE_DIR): MergeResult {
  const source = path.resolve(from);
  const name = path.basename(source);
  if (!STATE_FILES.includes(name)) {
    throw new Error(`${source} is not one of Collector's state files (${STATE_FILES.join(", ")}); nothing was written`);
  }
  const to = path.join(stateDir, name);
  if (to === source) throw new Error(`${source} is already in the state folder; nothing to merge`);
  const stray = readJson(source);
  if (stray === undefined) throw new Error(`${source} is not JSON; nothing was written`);
  const exists = fs.existsSync(to);
  const current = exists ? readJson(to) : {};
  if (current === undefined) throw new Error(`${to} is not JSON; nothing was written`);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  if (exists) fs.copyFileSync(to, `${to}.bak-${stamp}`);
  const merged = mergeState(current, stray);
  fs.mkdirSync(stateDir, { recursive: true });
  const tmp = `${to}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(merged, null, 2)}\n`);
  fs.renameSync(tmp, to);
  move(source, `${to}.merged-${stamp}`, stateDir);
  return { to, before: counts(name, current), after: counts(name, merged) };
}
