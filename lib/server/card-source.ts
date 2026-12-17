import type { Blocker, Hold, Row } from "./board";
import type { Reason } from "./text";

export const BLOCKED = "blocked";

export interface ReadUsage {
  cost: number;
  remaining: number | null;
}

export interface CardSource {
  rows(): Promise<Row[]>;
  holds(rows: Row[]): Map<string, Hold | null>;
  reasons(rows: Row[]): Promise<Map<string, Reason | null>>;
  blockers(rows: Row[]): Promise<Map<string, Blocker[]>>;
  usage?(): ReadUsage | null;
}

export interface StoreHealth {
  host: string | null;
  ok: boolean;
  since: number | null;
  error: string | null;
}

export const STORE_OK: StoreHealth = { host: null, ok: true, since: null, error: null };
