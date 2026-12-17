import type { Row } from "./board";
import { boardSource } from "./board-source";
import type { CardSource, StoreHealth } from "./card-source";
import { githubRepos, readStore, storeSource } from "./card-store";
import type { Config, StoreSource } from "./config";

export interface ComposeOptions {
  lanes: Set<string>;
  commandLanes: string[];
  roster: string[] | null;
  rows: Row[] | null;
  storeLast: Row[];
  store: StoreHealth;
  storeRepos: Set<string> | null;
}

export interface Composed {
  sources: CardSource[];
  storeLast: Row[];
  store: StoreHealth;
  storeRepos: Set<string> | null;
}

export async function cardSources(cfg: Config, o: ComposeOptions): Promise<Composed> {
  const read = cfg.store ? await readStore(cfg.store as StoreSource, o.store) : null;
  const storeRepos = read?.repos ?? o.storeRepos;
  const board = cfg.board ? { ...cfg.board, label_repos: githubRepos(o.roster || [], storeRepos) } : undefined;
  const sources: CardSource[] = [];
  if (board || cfg.tickets?.command?.length)
    sources.push(
      boardSource({
        board,
        command: cfg.tickets?.command,
        commandLanes: o.commandLanes,
        lanes: o.lanes,
        prev: o.rows,
      }),
    );
  const store = cfg.store ? storeSource(o.lanes, board, read?.cards ?? null, o.storeLast) : null;
  if (store) sources.push(store.source);
  return {
    sources,
    storeLast: store ? store.rows : o.storeLast,
    store: read?.store ?? o.store,
    storeRepos,
  };
}
