import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const REPO = "example-org/collector";
const KEY_NAME = "CARD_STORE_TEST_KEY";
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const MAC = "127.0.0.1:4000";
const TAILNET = "workmac.tailnet.ts.net";

const dir = mkdtempSync(join(tmpdir(), "collector-card-store-"));
const configPath = join(dir, "config.json");
const db = join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;
process.env.COLLECTOR_CONFIG = configPath;
process.env[KEY_NAME] = WORKMAC;

let port = 0;
let server: ChildProcess | undefined;
let output = "";

const base = () => `http://127.0.0.1:${port}`;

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

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answered = await fetch(`${base()}/v1/cards`, { headers: { authorization: `Bearer ${WORKMAC}` } })
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const seed = (...args: string[]) =>
  spawnSync("bun", [SEED, ...args], {
    encoding: "utf8",
    env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db },
  });

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${WORKMAC}`, "content-type": "application/json", ...init.headers },
  });

const patchBody = (body: unknown) => store(`/v1/cards/${REPO}/1`, { method: "PATCH", body: JSON.stringify(body) });

const macWrite = (body: unknown) =>
  PATCH(
    new Request(`http://${MAC}/api/card-store`, {
      method: "PATCH",
      headers: { host: MAC, "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const phoneWrite = (body: unknown) =>
  PATCH(
    new Request(`http://${TAILNET}/api/card-store`, {
      method: "PATCH",
      headers: {
        host: TAILNET,
        "tailscale-user-login": "someone@example.com",
        "x-forwarded-for": "100.64.0.7",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );

let GET: (req: Request) => Response | Promise<Response>;
let PATCH: (req: Request) => Response | Promise<Response>;
let client: typeof import("@/lib/server/card-store");

beforeAll(async () => {
  port = await freePort();
  writeFileSync(
    configPath,
    JSON.stringify({ projects: [REPO], store: { url: base(), key: KEY_NAME }, serve_devices: ["100.64.0.7"] }),
  );
  server = spawn("bun", [STORE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
      CARD_STORE_PORT: String(port),
      CARD_STORE_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  server.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  await ready();
  client = await import("@/lib/server/card-store");
  const route = await import("@/app/api/card-store/route");
  GET = route.GET;
  PATCH = route.PATCH;
  seed(
    "--repo",
    REPO,
    "--number",
    "1",
    "--title",
    "A card the store holds",
    "--status",
    "needs-triage",
    "--priority",
    "P2",
    "--type",
    "feature",
    "--area",
    "ui",
    "--who",
    "owner",
  );
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

describe("the store's two calls for one card's history and its fields (collector#422)", () => {
  it("reads the creation as the card's first event", async () => {
    const read = await store(`/v1/cards/${REPO}/1/events`);
    expect(read.status).toBe(200);
    const { events } = await read.json();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ who: "owner", field: "card", oldValue: null, newValue: null });
    expect(Number.isNaN(Date.parse(events[0].at))).toBe(false);
  });

  it("writes the changed fields and one event each, and answers the card with its history", async () => {
    const written = await patchBody({ who: "owner", status: "ready-for-agent", priority: "P1" });
    expect(written.status).toBe(200);
    const { card, events } = await written.json();
    expect(card).toMatchObject({ repo: REPO, number: 1, status: "ready-for-agent", priority: "P1" });
    expect(events.map((event: { field: string }) => event.field)).toEqual(["card", "status", "priority"]);
    expect(events[1]).toMatchObject({
      who: "owner",
      field: "status",
      oldValue: "needs-triage",
      newValue: "ready-for-agent",
    });
  });

  it("keeps the field and its event together: a body with one bad value writes neither", async () => {
    const refused = await patchBody({ who: "owner", status: "needs-info", type: "nonsense" });
    expect(refused.status).toBe(400);
    const read = await store(`/v1/cards/${REPO}/1`);
    expect((await read.json()).card.status).toBe("ready-for-agent");
    const history = await store(`/v1/cards/${REPO}/1/events`);
    expect((await history.json()).events).toHaveLength(3);
  });

  it("records nothing for a value that is already the card's", async () => {
    const before = (await (await store(`/v1/cards/${REPO}/1`)).json()).card;
    const same = await patchBody({ who: "owner", status: "ready-for-agent" });
    expect(same.status).toBe(200);
    const { card, events } = await same.json();
    expect(card.updatedAt).toBe(before.updatedAt);
    expect(events).toHaveLength(3);
  });

  it("refuses to clear an area, since every card keeps one", async () => {
    const cleared = await patchBody({ who: "owner", area: null });
    expect(cleared.status).toBe(400);
    const read = await store(`/v1/cards/${REPO}/1`);
    expect((await read.json()).card.area).toBe("ui");
  });

  it("sets the area to idea, the way it sets any other (collector#472)", async () => {
    const written = await patchBody({ who: "owner", area: "idea" });
    expect(written.status).toBe(200);
    const { card, events } = await written.json();
    expect(card.area).toBe("idea");
    expect(events.at(-1)).toMatchObject({ field: "area", oldValue: "ui", newValue: "idea" });
  });

  it("refuses an area it does not know, and the refusal lists idea", async () => {
    const refused = await patchBody({ who: "owner", area: "ideas" });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(await refused.json())).toContain("idea");
  });

  it("wants who made the change, and at least one field", async () => {
    expect((await patchBody({ status: "needs-info" })).status).toBe(400);
    expect((await patchBody({ who: "owner" })).status).toBe(400);
    const noWho = await (await patchBody({ status: "needs-info" })).json();
    expect(noWho.error).toContain("who");
  });

  it("names a card it does not hold, an unknown call, an unknown method, and a call with no key", async () => {
    expect((await store(`/v1/cards/${REPO}/99`)).status).toBe(404);
    expect((await store(`/v1/cards/${REPO}/99/events`)).status).toBe(404);
    expect((await store("/v1/nothing")).status).toBe(404);
    expect((await store(`/v1/cards/${REPO}/1`, { method: "DELETE" })).status).toBe(405);
    expect((await fetch(`${base()}/v1/cards/${REPO}/1/events`)).status).toBe(401);
  });
});

describe("Collector reads the store's card, and writes a field from the page (collector#422)", () => {
  it("finds the store's card from the page's short repo name", async () => {
    const found = await client.readStoreCardFor("collector", 1);
    expect(found?.card.repo).toBe(REPO);
    expect(found?.card.title).toBe("A card the store holds");
    expect(found?.events.length).toBeGreaterThan(1);
  });

  it("answers no card for one the store does not hold, so the page falls back to GitHub", async () => {
    expect(await client.readStoreCardFor("collector", 99)).toBeNull();
    const read = await GET(new Request(`http://${MAC}/api/card-store?repo=collector&n=99`));
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ card: null, events: [] });
  });

  it("answers the card and its history over /api/card-store", async () => {
    const read = await GET(new Request(`http://${MAC}/api/card-store?repo=collector&n=1`, { headers: { host: MAC } }));
    expect(read.status).toBe(200);
    const { card, events } = await read.json();
    expect(card).toMatchObject({ number: 1, status: "ready-for-agent" });
    expect(events.at(-1).field).toBe("area");
  });

  it("writes a status from the page as the owner, and answers the event with its time", async () => {
    const written = await macWrite({ repo: REPO, number: 1, status: "needs-info" });
    expect(written.status).toBe(200);
    const { card, events } = await written.json();
    expect(card.status).toBe("needs-info");
    const event = events.at(-1);
    expect(event).toMatchObject({ who: "owner", field: "status", oldValue: "ready-for-agent", newValue: "needs-info" });
    expect(Number.isNaN(Date.parse(event.at))).toBe(false);
  });

  it("refuses a body that names no field, before it writes anything", async () => {
    const refused = await macWrite({ repo: REPO, number: 1 });
    expect(refused.status).toBe(400);
    expect((await refused.json()).why).toContain("sets a status");
  });

  it("lets the phone change a status and refuses a done one", async () => {
    expect((await phoneWrite({ repo: REPO, number: 1, status: "needs-triage" })).status).toBe(200);
    const closing = await phoneWrite({ repo: REPO, number: 1, status: "closed" });
    expect(closing.status).toBe(403);
    expect((await closing.json()).why).toBe("closing a card stays on the Mac");
  });

  it("gives the board's read and the card page's read one answer while the key is missing", async () => {
    delete process.env[KEY_NAME];
    try {
      const board = await client.readStoreCards({ url: base(), key: KEY_NAME }).catch((error: Error) => error.message);
      expect(board).toBe(`the card store's key is not set: ${KEY_NAME} in .env`);
      const page = await GET(
        new Request(`http://${MAC}/api/card-store?repo=collector&n=1`, { headers: { host: MAC } }),
      );
      expect(page.status).toBe(503);
      expect((await page.json()).why).toBe(board);
    } finally {
      process.env[KEY_NAME] = WORKMAC;
    }
  });

  it("says why when the store is unreachable, instead of falling back to GitHub", async () => {
    writeFileSync(
      configPath,
      JSON.stringify({ projects: [REPO], store: { url: "http://127.0.0.1:1", key: KEY_NAME } }),
    );
    utimesSync(configPath, new Date(), new Date(Date.now() + 5_000));
    const read = await GET(new Request(`http://${MAC}/api/card-store?repo=collector&n=1`, { headers: { host: MAC } }));
    expect(read.status).toBe(502);
    expect((await read.json()).why).toContain("did not answer");
  });
});
