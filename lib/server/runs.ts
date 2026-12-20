import { mergeRuns, type RunFile, type RunLine, type RunRow, runRows, runWhat } from "../runs";
import { boardRows } from "./board";
import { card } from "./card";
import { type Config, config, type Machine } from "./config";
import { ghCli } from "./gh";
import { pythonOver } from "./machines";
import { COLLECT } from "./paths";
import { run } from "./run";
import { once } from "./store";

export const RUNS_SECONDS = 60;
const TITLE_SECONDS = 600;

async function collectRuns(
  machine: Machine,
  cfg: Config,
  profile: string,
): Promise<{ runs: RunFile[]; lines: RunLine[] } | null> {
  const remote = JSON.stringify({ foreman_dir: cfg.foreman_dir });
  const { cmd, input } = pythonOver(machine, COLLECT, [remote, "runs", profile]);
  const [data] = await run<{ runs: RunFile[]; lines: RunLine[] }>(cmd, { input, timeout: 40 });
  return data;
}

const prNames = once("run-pr-titles", () => new Map<string, { at: number; title: string | null }>());

export async function prTitle(url: string): Promise<string | null> {
  const hit = prNames.get(url);
  if (hit && Date.now() - hit.at < TITLE_SECONDS * 1000) return hit.title;
  const res = await ghCli<{ title?: string }>(["pr", "view", url, "--json", "title"], { json: true, timeout: 20 });
  const title = res.ok ? (res.data.title ?? null) : null;
  prNames.set(url, { at: Date.now(), title });
  return title;
}

export async function cardTitle(repo: string | null, number: number | null): Promise<string | null> {
  if (!repo || number == null) return null;
  const open = (boardRows() ?? []).find((r) => r.repo === repo && r.number === number);
  if (open) return open.title;
  const found = await card(repo, number);
  return found?.title ?? null;
}

const reads = once("runs", () => new Map<string, { at: number; value: { profile: string; runs: RunRow[] } }>());

export async function runs(profile: string): Promise<{ profile: string; runs: RunRow[] }> {
  const hit = reads.get(profile);
  if (hit && Date.now() - hit.at < RUNS_SECONDS * 1000) return hit.value;
  const cfg = config();
  const targets = cfg.machines?.length ? cfg.machines : [{ name: "this machine" }];
  const answered = await Promise.all(targets.map((t) => collectRuns(t, cfg, profile)));
  const rows = mergeRuns(
    targets.map((t, i) => ({
      name: t.name ?? "this machine",
      rows: runRows(answered[i]?.runs ?? [], answered[i]?.lines ?? [], t.name ?? ""),
    })),
  );
  const value = {
    profile,
    runs: await Promise.all(
      rows.map(async (r) => {
        const title = await cardTitle(r.repo, r.card);
        const pr = r.what ? null : r.pr;
        return { ...r, title, what: runWhat(r.what, pr ? await prTitle(pr) : null, title) };
      }),
    ),
  };
  reads.set(profile, { at: Date.now(), value });
  return value;
}
