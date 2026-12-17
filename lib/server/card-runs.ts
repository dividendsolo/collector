import { type CardRun, newestRunByCard, type RunFile, type RunLine, runRows } from "../runs";
import { type Config, config, type Machine } from "./config";
import { pythonOver } from "./machines";
import { COLLECT } from "./paths";
import { run } from "./run";
import { once } from "./store";

export const CARD_RUNS_SECONDS = 60;

interface CardRuns {
  at: number;
  ok: boolean;
  busy: boolean;
  byCard: Map<string, CardRun>;
}

const S = once<CardRuns>("card-runs", () => ({ at: 0, ok: false, busy: false, byCard: new Map() }));

export const cardRuns = (): CardRuns => S;

async function readMachine(machine: Machine, cfg: Config): Promise<{ runs: RunFile[]; lines: RunLine[] } | null> {
  const remote = JSON.stringify({ foreman_dir: cfg.foreman_dir });
  const { cmd, input } = pythonOver(machine, COLLECT, [remote, "card-runs"]);
  const [data] = await run<{ runs: RunFile[]; lines: RunLine[] }>(cmd, { input, timeout: 45 });
  return data;
}

export async function refreshCardRuns(now = Date.now()): Promise<boolean> {
  if (S.busy || (S.at > 0 && now - S.at < CARD_RUNS_SECONDS * 1000)) return false;
  S.busy = true;
  try {
    const cfg = config();
    const targets = (cfg.machines?.length ? cfg.machines : [{ name: "this machine" }]) as Machine[];
    const answers = await Promise.all(targets.map((m) => readMachine(m, cfg)));
    if (answers.some((a) => a === null)) return false;
    const rows = answers.flatMap((a, i) =>
      runRows(
        (a?.runs ?? []).map((f) => ({ ...f, text: "" })),
        a?.lines ?? [],
        targets[i].name ?? "this machine",
      ),
    );
    S.byCard = newestRunByCard(rows);
    S.ok = true;
    S.at = Date.now();
    return true;
  } finally {
    S.busy = false;
  }
}
