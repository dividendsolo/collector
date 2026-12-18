import { spawn } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown";
import { bearer } from "@/lib/server/http";

const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collector-ticks-"));
const DB = path.join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = path.join(dir, "config.json");
process.env.CARD_STORE_KEY = WORKMAC;
const STATE = path.join(dir, "briefs.json");
let store: ReturnType<typeof spawn> | undefined;
let port = 0;
let output = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const chosen = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(chosen));
    });
  });

const storeCall = () => fetch(`http://127.0.0.1:${port}/v1/briefs`, { headers: bearer(WORKMAC) });

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const yes = await storeCall()
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (yes) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const clearStore = () => {
  const sqlite = new DatabaseSync(DB);
  sqlite.exec("DELETE FROM brief_marks; DELETE FROM brief_imports;");
  sqlite.close();
};

const LEAD = "2026-11-29T165113Z-lead-watch-f06c25.md";
const BODY = "# Lead Watch\n\n1. first lead\n2. second lead\n\n## More\n\n1. third lead\n";

vi.mock("@/lib/server/machines", () => ({
  snapshot: { get: async () => ({ at: 1, machines: [] }) },
  collect: async (_m: unknown, _c: unknown, [, file]: string[]) => [
    { file, brief: "Lead Watch", subject: "Lead Watch - 3 leads", sent_at: "2026-11-29T16:51:13Z", body: BODY },
    null,
  ],
}));

const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const PHONE = {
  ...PAGE,
  host: "workmac.tail1234.ts.net",
  "tailscale-user-login": "test-user@example.com",
  "x-forwarded-for": "100.64.0.7",
};
let save: (req: Request) => Promise<Response>;
let one: (req: Request) => Promise<Response>;

beforeAll(async () => {
  port = await freePort();
  store = spawn("bun", [path.join(process.cwd(), "store", "server.ts")], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: DB,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  store.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  store.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready();
  fs.writeFileSync(
    process.env.COLLECTOR_CONFIG as string,
    JSON.stringify({
      machines: [{ name: "buildbox", ssh: "buildbox" }],
      serve_devices: ["100.64.0.7"],
      store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" },
    }),
  );
  save = (await import("@/app/api/briefs/route")).POST;
  one = (await import("@/app/api/brief/route")).GET;
});
beforeEach(() => {
  fs.rmSync(STATE, { force: true });
  clearStore();
});
afterAll(() => {
  store?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env.CARD_STORE_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
});

const marks = async () => ((await (await storeCall()).json()) as { marks: unknown }).marks;

const tick = (item: unknown, done: unknown, headers: Record<string, string> = PAGE) =>
  save(
    new Request(`http://${HOST}/api/briefs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ machine: "buildbox", file: LEAD, item, done }),
    }),
  );
const opened = async () =>
  (
    await (
      await one(new Request(`http://${HOST}/api/brief?machine=buildbox&file=${LEAD}`, { headers: { host: HOST } }))
    ).json()
  ).brief;

describe("ticking off a brief's numbered items (the owner, 2026-12-02)", () => {
  it("keeps every tick on this machine and answers them with the brief", async () => {
    expect((await opened()).done).toEqual([]);
    expect((await tick(2, true)).status).toBe(200);
    expect((await tick(0, true)).status).toBe(200);
    expect((await opened()).done).toEqual([0, 2]);
    await tick(2, false);
    expect((await opened()).done).toEqual([0]);
  });

  it("takes a tick from the phone, which the owner works the brief on too", async () => {
    expect((await tick(1, true, PHONE)).status).not.toBe(403);
  });

  it("refuses an item that is not a whole number, or a tick with no on or off", async () => {
    expect((await tick("1", true)).status).toBe(400);
    expect((await tick(-1, true)).status).toBe(400);
    expect((await tick(1, "yes")).status).toBe(400);
    expect(fs.existsSync(STATE)).toBe(false);
  });

  it("leaves the read and archived state as it was", async () => {
    await tick(1, true);
    const state = (await marks()) as { read: string[]; archived: string[] };
    expect(state.read).toEqual([]);
    expect(state.archived).toEqual([]);
  });
});

describe("a brief draws its numbered items as rows to tick", () => {
  const draw = (done: number[]) =>
    renderToStaticMarkup(createElement(Markdown, { text: BODY, ticks: { done, onTick: () => {} } }));

  it("puts one checkbox on every numbered item, counted across the whole brief", () => {
    const html = draw([]);
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Done: item 3"');
  });

  it("crosses a ticked item out and keeps it on the page", () => {
    const html = draw([2]);
    expect(html.match(/<li class="done"/g)).toHaveLength(1);
    expect(html).toContain("third lead");
    expect(html.match(/checked=""/g)).toHaveLength(1);
  });

  it("draws no checkbox where no ticks are kept: a card or a roast", () => {
    expect(renderToStaticMarkup(createElement(Markdown, { text: BODY }))).not.toContain("checkbox");
  });
});
