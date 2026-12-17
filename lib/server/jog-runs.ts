import fs from "node:fs";
import path from "node:path";
import type { JogRun } from "./jog";

export interface JogRunStore {
  since: number | null;
  runs: Record<string, JogRun>;
}

export class JogRunStoreError extends Error {}

export const EMPTY_RUN_STORE: JogRunStore = { since: null, runs: {} };

const runKey = (r: JogRun & { jobId?: unknown }) =>
  r.jobId != null ? String(r.jobId) : `${r.at}|${r.size}|${r.seconds}|${r.cost}`;

export function mergeRuns(store: JogRunStore, runs: JogRun[], coveredFrom: number | null): JogRunStore {
  const next = new Map(Object.entries(store.runs));
  for (const r of runs) next.set(runKey(r), { at: r.at, size: r.size, seconds: r.seconds, cost: r.cost });
  const starts = [store.since, coveredFrom].filter((s): s is number => typeof s === "number" && Number.isFinite(s));
  return { since: starts.length ? Math.min(...starts) : null, runs: Object.fromEntries(next) };
}

export function readRunStore(file: string): JogRunStore {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return EMPTY_RUN_STORE;
    throw new JogRunStoreError(`${file} could not be read (${(e as Error).message})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new JogRunStoreError(`${file} does not parse as JSON (${(e as Error).message}); fix it by hand`);
  }
  const o = parsed as Partial<JogRunStore> | null;
  if (!o || typeof o !== "object" || !o.runs || typeof o.runs !== "object")
    throw new JogRunStoreError(`${file} holds no runs map; fix it by hand`);
  return { since: typeof o.since === "number" ? o.since : null, runs: o.runs };
}

export function writeRunStore(file: string, store: JogRunStore): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(store)}\n`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EROFS") return;
    throw e;
  }
  fs.renameSync(tmp, file);
}
