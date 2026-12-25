import {
  archived,
  type Brief,
  type BriefFilterOption,
  type BriefMarks,
  briefFilters,
  cleanBriefMarks,
  emptyBriefMarks,
  inbox,
  isBriefItem,
  keyOf,
  walkSkill,
} from "../briefs";
import { isRead } from "../snapshot";
import { BriefsStoreError, briefsSnapshot, importBriefMarks, setBriefItemMark, setBriefMark } from "./briefs-store";
import { config, machinesOf } from "./config";
import { collect, snapshot } from "./machines";
import { BRIEFS_PATH } from "./paths";
import { readStateFile } from "./state-file";

export { BriefsStoreError };

export const isItem = isBriefItem;

function loadFile(): BriefMarks | null {
  const read = readStateFile(BRIEFS_PATH);
  return read.found ? cleanBriefMarks(read.value) : null;
}

async function loadMarks(): Promise<BriefMarks> {
  const snap = await briefsSnapshot();
  if (snap.imported) return snap.marks;
  const fileMarks = loadFile();
  if (!fileMarks) return snap.marks;
  return (await importBriefMarks(fileMarks)).marks;
}

export async function setBriefState(key: string, change: { read?: boolean; archived?: boolean }): Promise<BriefMarks> {
  await loadMarks();
  return setBriefMark(key, change);
}

export async function setItemDone(key: string, item: number, done: boolean): Promise<BriefMarks> {
  await loadMarks();
  return setBriefItemMark(key, item, done);
}

async function stateForPage(): Promise<{ state: BriefMarks; why?: string }> {
  try {
    return { state: await loadMarks() };
  } catch (e) {
    return { state: emptyBriefMarks(), why: (e as Error).message };
  }
}

export interface BriefsView {
  at: number;
  inbox: Brief[];
  archived: Brief[];
  filters: BriefFilterOption[];
  why?: string;
}

export async function briefsView(): Promise<BriefsView> {
  const snap = await snapshot.get();
  const cfg = config();
  const { state, why } = await stateForPage();
  const rows: Brief[] = [];
  const problems: string[] = why ? [why] : [];
  for (const machine of snap.machines || []) {
    if (machine.error) problems.push(`${machine.name} could not be read: ${machine.error}`);
    for (const file of isRead(machine) ? machine.briefs : []) {
      const key = keyOf({ machine: machine.name, file: file.file });
      rows.push({
        machine: machine.name,
        file: file.file,
        brief: file.brief ?? null,
        subject: file.subject ?? null,
        sent_at: file.sent_at ?? null,
        read: state.read.includes(key),
        archived: state.archived.includes(key),
        walk: Boolean(walkSkill(file.brief ?? null, cfg.briefs)),
      });
    }
  }
  return {
    at: snap.at,
    inbox: inbox(rows),
    archived: archived(rows),
    filters: briefFilters(cfg.briefs),
    ...(problems.length ? { why: problems.join("; ") } : {}),
  };
}

export async function briefBody(
  machineName: string,
  file: string,
): Promise<{ brief?: Record<string, any>; why?: string }> {
  const cfg = config();
  const machine = machinesOf(cfg).find((t) => t.name === machineName);
  if (!machine) return { why: `config.json has no machine named ${machineName}` };
  const [row, error] = await collect(machine, cfg, ["brief", file]);
  if (error) return { why: `${machineName} could not be read: ${error}` };
  if (!row) return { why: `${machineName} has no brief ${file}` };
  const { state } = await stateForPage();
  const key = keyOf({ machine: machineName, file });
  return {
    brief: {
      ...row,
      machine: machineName,
      read: state.read.includes(key),
      archived: state.archived.includes(key),
      done: state.done[key] || [],
      walk: Boolean(walkSkill(typeof row.brief === "string" ? row.brief : null, cfg.briefs)),
    },
  };
}

export async function briefImage(
  machineName: string,
  file: string,
  index: number,
): Promise<{ image?: string; why?: string }> {
  const cfg = config();
  const machine = machinesOf(cfg).find((t) => t.name === machineName);
  if (!machine) return { why: `config.json has no machine named ${machineName}` };
  const [row, error] = await collect(machine, cfg, ["brief-image", file, String(index)]);
  if (error) return { why: `${machineName} could not be read: ${error}` };
  if (typeof row !== "string" || !row.startsWith("data:image/")) {
    return { why: `${machineName} has no image ${index} in ${file}` };
  }
  return { image: row };
}
