import { type ReplayRun, type ReplayWindow, replayFrames, runFromFile } from "../crew-replay";
import { type Config, config, foremanDirOf, type Machine } from "./config";
import { pythonOver } from "./machines";
import { COLLECT } from "./paths";
import { run } from "./run";
import { once } from "./store";

export const REPLAY_SECONDS = 60;

export type ReplayRead = ReplayWindow;

interface Listing {
  present: boolean;
  offset?: number;
  files: { file: string; ended: number }[];
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const reason = (text: string | null) => (text ?? "no answer").split("\n")[0].slice(0, 160);

export function dayBounds(day: string): { from: number; to: number } | null {
  const m = DAY.exec(day);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const date = Number(m[3]);
  const from = new Date(year, month - 1, date);
  if (from.getFullYear() !== year || from.getMonth() !== month - 1 || from.getDate() !== date) return null;
  const to = new Date(year, month - 1, date + 1);
  return { from: Math.floor(from.getTime() / 1000), to: Math.floor(to.getTime() / 1000) };
}

async function readRuns(
  machine: Machine,
  cfg: Config,
  from: number,
  to: number,
): Promise<{ runs: ReplayRun[]; why?: string }> {
  const remote = JSON.stringify({ foreman_dir: cfg.foreman_dir });
  const { cmd, input } = pythonOver(machine, COLLECT, [remote, "crew-runs", String(from), String(to)]);
  const [data, error] = await run<Listing>(cmd, { input, timeout: 40 });
  if (!data) return { why: reason(error), runs: [] };
  if (!data.present) {
    const dir = foremanDirOf(cfg);
    return { why: dir ? `no ${dir} folder` : "no foreman_dir set", runs: [] };
  }
  const offset = typeof data.offset === "number" ? data.offset : -new Date(from * 1000).getTimezoneOffset() * 60;
  const runs: ReplayRun[] = [];
  for (const file of Array.isArray(data.files) ? data.files : []) {
    const named = runFromFile(file.file, file.ended, offset);
    if (named) runs.push(named);
  }
  return { runs };
}

const reads = once("crew-replay", () => new Map<string, { at: number; value: ReplayRead }>());

export async function replay(day: string): Promise<ReplayRead | null> {
  const bounds = dayBounds(day);
  if (!bounds) return null;
  const hit = reads.get(day);
  if (hit && Date.now() - hit.at < REPLAY_SECONDS * 1000) return hit.value;
  const cfg = config();
  const targets = cfg.machines?.length ? cfg.machines : [{ name: "this machine" }];
  const answers = await Promise.all(targets.map((machine) => readRuns(machine, cfg, bounds.from, bounds.to)));
  const plan = replayFrames(
    targets.map((machine, i) => ({ name: machine.name, runs: answers[i].runs })),
    bounds.from,
    bounds.to,
  );
  const value: ReplayRead = {
    day,
    from: bounds.from,
    to: bounds.to,
    frames: plan.frames,
    machines: targets.map((machine, i) => ({
      name: machine.name,
      ...(answers[i].why ? { why: answers[i].why } : {}),
    })),
    runs: answers.reduce((total, answer) => total + answer.runs.length, 0),
    unplaced: plan.unplaced,
    undated: plan.undated,
  };
  reads.set(day, { at: Date.now(), value });
  return value;
}
