import { dirname, join } from "node:path";
import { createHandler } from "./app";
import { DATA, openStore } from "./db";
import { IMPORT_BODY_MAX_BYTES } from "./fields";
import { KEYS_ENV, parseKeys } from "./keys";

const DEFAULT_PORT = 4100;

const port = (raw: string | undefined): number => {
  if (!raw) return DEFAULT_PORT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`CARD_STORE_PORT must be a port number, not ${raw}`);
  }
  return value;
};

const start = () => {
  const keys = parseKeys(Bun.env[KEYS_ENV]);
  const path = Bun.env.CARD_STORE_DB ?? join(DATA, "cards.db");
  const db = openStore(path);
  const filesRoot = Bun.env.CARD_STORE_FILES ?? join(path === ":memory:" ? DATA : dirname(path), "files");
  const hostname = Bun.env.CARD_STORE_HOST ?? "127.0.0.1";
  const server = Bun.serve({
    hostname,
    port: port(Bun.env.CARD_STORE_PORT),
    maxRequestBodySize: IMPORT_BODY_MAX_BYTES,
    fetch: createHandler(db, keys, filesRoot),
  });
  console.log(`[store] listening on http://${hostname}:${server.port}, database ${path}, attachments ${filesRoot}`);
};

try {
  start();
} catch (error) {
  console.error(`[store] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
