import { isRead, type MachineRecord } from "../snapshot";
import { FIXED_JOBS_PATH } from "./paths";
import { readStateFile, refuseStateFile, saveStateFile } from "./state-file";

export type FixedJobs = Record<string, string>;

const jobKey = (machine: string, id: string) => `${machine}|${id}`;

export function readFixedJobs(file: string = FIXED_JOBS_PATH): FixedJobs {
  const read = readStateFile(file);
  if (!read.found) return {};
  if (!read.value || typeof read.value !== "object" || Array.isArray(read.value))
    refuseStateFile(file, "holds no map of fixed jobs; fix it by hand");
  return read.value as FixedJobs;
}

export function fixedJobsOrNone(file: string = FIXED_JOBS_PATH): FixedJobs {
  try {
    return readFixedJobs(file);
  } catch {
    return {};
  }
}

export function withFixedJobs(machines: MachineRecord[], fixed: FixedJobs): MachineRecord[] {
  for (const m of machines) {
    if (!isRead(m)) continue;
    for (const j of m.jobs || [])
      if (j.id && j.last_run_at && fixed[jobKey(m.name, j.id)] === j.last_run_at) j.fixed = true;
  }
  return machines;
}

export type FixedMark = { ok: true } | { ok: false; why: string };

export function markJobFixed(
  machines: MachineRecord[],
  mark: { machine: string; id: string; run: string },
  file: string = FIXED_JOBS_PATH,
): FixedMark {
  const j = machines
    .filter(isRead)
    .find((m) => m.name === mark.machine)
    ?.jobs?.find((x) => x.id === mark.id);
  if (!j) return { ok: false, why: `no job ${mark.id} on ${mark.machine}` };
  if (j.last_run_at !== mark.run)
    return {
      ok: false,
      why: `${j.name ?? mark.id} ran again at ${j.last_run_at ?? "an unknown time"}: check that run`,
    };
  if (!j.last_status || j.last_status.startsWith("ok"))
    return { ok: false, why: `${j.name ?? mark.id}'s last run did not fail` };
  saveStateFile(file, { ...readFixedJobs(file), [jobKey(mark.machine, mark.id)]: mark.run });
  return { ok: true };
}
