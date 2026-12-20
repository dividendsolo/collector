import type { JogRun } from "./jog";
import { readStateFile, refuseStateFile, saveStateFile } from "./state-file";

export interface JogRunStore {
  since: number | null;
  runs: Record<string, JogRun>;
}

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
  const read = readStateFile(file);
  if (!read.found) return EMPTY_RUN_STORE;
  const o = read.value as Partial<JogRunStore> | null;
  if (!o || typeof o !== "object" || !o.runs || typeof o.runs !== "object")
    refuseStateFile(file, "holds no runs map; fix it by hand");
  return { since: typeof o.since === "number" ? o.since : null, runs: o.runs };
}

export function writeRunStore(file: string, store: JogRunStore): void {
  try {
    saveStateFile(file, store);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EROFS") throw e;
  }
}
