import fs from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as probeServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { StoreHealth } from "@/lib/server/card-store";
import { storeBar } from "@/lib/toasts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-cards-bar-"));
const envBefore = process.env.COLLECTOR_CONFIG;
const keyBefore = process.env.CARD_STORE_KEY;
const CONFIG = path.join(dir, "config.json");
process.env.COLLECTOR_CONFIG = CONFIG;
process.env.CARD_STORE_KEY = "the-key-the-stand-in-never-reads";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = probeServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

let port = 0;
let serving: Server | null = null;
let board: typeof import("@/lib/server/board");
let cards: typeof import("@/lib/server/card-store");

const up = () =>
  new Promise<void>((resolve) => {
    serving = createServer((_request, answer) => {
      answer.writeHead(200, { "content-type": "application/json" });
      answer.end(JSON.stringify({ cards: [] }));
    });
    serving.listen(port, "127.0.0.1", () => resolve());
  });

const down = () =>
  new Promise<void>((resolve) => {
    const closing = serving;
    serving = null;
    if (!closing) return resolve();
    closing.close(() => resolve());
  });

beforeAll(async () => {
  port = await freePort();
  fs.writeFileSync(CONFIG, JSON.stringify({ store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" } }));
  board = await import("@/lib/server/board");
  cards = await import("@/lib/server/card-store");
}, 30_000);

afterAll(async () => {
  await down();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  if (keyBefore === undefined) delete process.env.CARD_STORE_KEY;
  else process.env.CARD_STORE_KEY = keyBefore;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("storeHost", () => {
  it("names the machine the store runs on, and only when the address names one", () => {
    expect(cards.storeHost("http://buildbox:4100")).toBe("buildbox");
    expect(cards.storeHost("https://store.tailnet.ts.net:4100")).toBe("store.tailnet.ts.net");
    expect(cards.storeHost("http://127.0.0.1:4100")).toBeNull();
    expect(cards.storeHost("http://localhost:4100")).toBeNull();
    expect(cards.storeHost("http://[::1]:4100")).toBeNull();
    expect(cards.storeHost("not an address")).toBeNull();
  });
});

const store = { url: "http://buildbox:4100", key: "CARD_STORE_KEY" };
const answered: StoreHealth = {
  host: null,
  ok: true,
  since: null,
  error: null,
};

describe("storeReading", () => {
  it("keeps the first failure's time while the outage lasts, and clears it on a good read", () => {
    const first = cards.storeReading(answered, store, "the card store at http://buildbox:4100 answered 502", 1_000);
    expect(first).toEqual({
      host: "buildbox",
      ok: false,
      since: 1_000,
      error: "the card store at http://buildbox:4100 answered 502",
    });
    expect(cards.storeReading(first, store, "again", 9_000).since).toBe(1_000);
    expect(cards.storeReading(first, store, null, 9_000)).toEqual({
      host: "buildbox",
      ok: true,
      since: null,
      error: null,
    });
  });
});

describe("storeBar", () => {
  const now = new Date("2026-12-02T20:15:00-05:00").getTime();

  it("draws nothing while the store answers, or with no store at all", () => {
    expect(storeBar(null, now)).toBeNull();
    expect(storeBar(answered, now)).toBeNull();
    expect(storeBar({ ok: true, host: "buildbox", since: null }, now)).toBeNull();
  });

  it("says which machine is unreachable, since when, and what it costs", () => {
    const bar = storeBar({ ok: false, host: "buildbox", since: now - 600_000 }, now);
    expect(bar?.text).toMatch(
      /^Card store on buildbox unreachable since \d{1,2}:\d{2} \S+\. No agent can claim work\.$/,
    );
  });

  it("leaves the machine out when the address names none", () => {
    const bar = storeBar({ ok: false, host: null, since: now - 600_000 }, now);
    expect(bar?.text).toMatch(/^Card store unreachable since \d{1,2}:\d{2} \S+\. No agent can claim work\.$/);
  });

  it("leaves the time out when the time it was handed is not one", () => {
    expect(storeBar({ ok: false, host: "buildbox", since: 1e21 }, now)?.text).toBe(
      "Card store on buildbox unreachable. No agent can claim work.",
    );
    expect(storeBar({ ok: false, host: null, since: Number.NaN }, now)?.text).toBe(
      "Card store unreachable. No agent can claim work.",
    );
  });
});

describe("the board's read of the store (collector#429)", () => {
  it("shows the bar while the store does not answer, and takes it away when it does", async () => {
    await up();
    await board.poll("store up");
    expect(board.view().store).toMatchObject({ ok: true, since: null });
    expect(storeBar(board.view().store)).toBeNull();

    const before = Date.now();
    await down();
    await board.poll("store down");
    const health = board.view().store;
    expect(health).toMatchObject({ ok: false });
    expect(health?.since).toBeGreaterThanOrEqual(before);
    expect(health?.error).toBeTruthy();
    expect(storeBar(health)?.text).toMatch(
      /^Card store unreachable since \d{1,2}:\d{2} \S+\. No agent can claim work\.$/,
    );

    await board.poll("store still down");
    expect(board.view().store?.since).toBe(health?.since);

    await up();
    await board.poll("store up again");
    expect(board.view().store).toMatchObject({ ok: true, since: null });
    expect(storeBar(board.view().store)).toBeNull();
  }, 30_000);

  it("keeps the health where a route loaded apart from the poller still reads it", async () => {
    await down();
    await board.poll("store down");
    vi.resetModules();
    const route = await import("@/lib/server/board");
    expect(route.view().store).toMatchObject({ ok: false });
    await up();
    await route.poll("store up");
    expect(route.view().store).toMatchObject({ ok: true });
  }, 30_000);
});
