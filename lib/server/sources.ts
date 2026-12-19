import type { Row } from "./board";
import { boardSource } from "./board-source";
import type { CardSource, StoreHealth } from "./card-source";
import { githubRepos, readStore, storeSource } from "./card-store";
import type { Board, Config, StoreSource } from "./config";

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

export function labelReposFrom(board: Board, fromStatus: string[] | null): string[] {
  return fromStatus?.length ? fromStatus : board.label_repos || [];
}

export async function cardSources(cfg: Config, o: ComposeOptions): Promise<Composed> {
  const githubCards = cfg.cards !== "local" && cfg.cards !== "server";
  const named = cfg.cards !== "github" ? cfg.store : undefined;
  const read = named ? await readStore(named as StoreSource, o.store) : null;
  const storeRepos = read?.repos ?? o.storeRepos;
  const board: Board | undefined =
    githubCards && cfg.board
      ? { ...cfg.board, label_repos: githubRepos(labelReposFrom(cfg.board, o.roster), storeRepos) }
      : undefined;
  const sources: CardSource[] = [];
  if (board || (githubCards && cfg.tickets?.command?.length))
    sources.push(
      boardSource({
        board,
        command: cfg.tickets?.command,
        commandLanes: o.commandLanes,
        lanes: o.lanes,
        prev: o.rows,
      }),
    );
  const store = named ? storeSource(o.lanes, board, read?.cards ?? null, o.storeLast) : null;
  if (store) sources.push(store.source);
  return {
    sources,
    storeLast: store ? store.rows : o.storeLast,
    store: read?.store ?? o.store,
    storeRepos,
  };
}
