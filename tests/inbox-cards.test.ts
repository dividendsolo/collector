import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = process.cwd();
const STORE = join(ROOT, "store", "server.ts");
const SEED = join(ROOT, "store", "seed.ts");
const REPO = "example-org/collector";
const KEY_NAME = "CARD_STORE_INBOX_KEY";
const KEY = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: KEY });

const dir = mkdtempSync(join(tmpdir(), "collector-inbox-cards-"));
const configPath = join(dir, "config.json");
const db = join(dir, "cards.db");
const envBefore = process.env.COLLECTOR_CONFIG;

const fake = vi.hoisted(() => ({ machines: [] as any[] }));

vi.mock("@/lib/server/machines", () => ({
  snapshot: { get: async () => ({ at: 1_763_000_000, machines: fake.machines }) },
}));

process.env.COLLECTOR_CONFIG = configPath;
process.env[KEY_NAME] = KEY;

let port = 0;
let server: ChildProcess | undefined;
let output = "";
let inboxView: typeof import("@/lib/server/inbox")["inboxView"];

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

const store = (path: string, init: RequestInit = {}) =>
  fetch(`${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", ...init.headers },
  });

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answered = await store("/v1/cards")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

const message = (sender: string, to: string, text: string, replyTo?: string) =>
  store(`/v1/cards/${REPO}/551/comments`, {
    method: "POST",
    body: JSON.stringify({
      who: sender,
      body: `**Message from \`${sender}\` to \`${to}\`** (reply to ${replyTo ?? "none"})\n\n${text}`,
    }),
  });

const read = (by: string, ref: string, note: string) =>
  store(`/v1/cards/${REPO}/551/comments`, {
    method: "POST",
    body: JSON.stringify({ who: by, body: `**Message read** by \`${by}\`: \`${ref}\`. ${note}` }),
  });

beforeAll(async () => {
  port = await freePort();
  writeFileSync(
    configPath,
    JSON.stringify({ machines: [], store: { url: `http://127.0.0.1:${port}`, key: KEY_NAME } }),
  );
  server = spawn("bun", [STORE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: db,
      CARD_STORE_FILES: join(dir, "files"),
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
  spawnSync(
    "bun",
    [
      SEED,
      "--repo",
      REPO,
      "--number",
      "551",
      "--title",
      "A card messages arrive on",
      "--status",
      "needs-triage",
      "--priority",
      "P2",
      "--type",
      "feature",
      "--area",
      "agents",
      "--who",
      "owner",
    ],
    {
      encoding: "utf8",
      env: { ...process.env, CARD_STORE_KEYS: KEYS, CARD_STORE_DB: db },
    },
  );
  inboxView = (await import("@/lib/server/inbox")).inboxView;
}, 40_000);

afterAll(() => {
  server?.kill();
  if (envBefore === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = envBefore;
  delete process.env[KEY_NAME];
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  fake.machines = [
    {
      name: "workmac",
      inbox: [{ id: "signal:1", source: "deploy-watch", text: "deployed situation", at: 1_763_000_000 }],
    },
  ];
});

describe("a message between agents on the Inbox (collector#551)", () => {
  it("is on the page with its sender and its recipient, and never counts as unread for the owner", async () => {
    const before = await inboxView();
    expect(
      (await message("collector-builder", "situation-builder", "[TEST] where is the branch?", "none")).status,
    ).toBe(200);
    const view = await inboxView();
    const row = view.messages.find((one) => one.to === "situation-builder");
    expect(row).toMatchObject({
      source: "collector-builder",
      to: "situation-builder",
      text: "[TEST] where is the branch?",
    });
    expect(row?.id).toMatch(/^collector#551\/\d+$/);
    expect(view.unhandled).toBe(before.unhandled);
  });

  it("is unread for the owner when it is addressed to him, and the message-read comment takes it off his count", async () => {
    const before = await inboxView();
    expect((await message("operator", "owner", "[TEST] it is on main", "collector#551/1")).status).toBe(200);
    const raised = await inboxView();
    const toOwner = raised.messages.find((one) => one.to === "owner");
    expect(toOwner).toMatchObject({ source: "operator", handled: false, replyTo: "collector#551/1" });
    expect(raised.unhandled).toBe(before.unhandled + 1);

    expect((await read("owner", toOwner?.id ?? "", "read it on the page")).status).toBe(200);
    const lowered = await inboxView();
    const readOne = lowered.messages.find((one) => one.id === toOwner?.id);
    expect(readOne).toMatchObject({ handled: true, by: "owner", note: "read it on the page" });
    expect(lowered.unhandled).toBe(before.unhandled);
  });

  it("names a reply with the message it answers", async () => {
    await message("operator", "collector-builder", "[TEST] the branch is agent/551", "collector#551/2");
    const view = await inboxView();
    expect(view.messages.find((one) => one.to === "collector-builder" && one.text.includes("agent/551"))?.replyTo).toBe(
      "collector#551/2",
    );
  });

  it("keeps an unread message between agents out of the rows status inbox claims and handles", async () => {
    expect((await message("collector-builder", "operator", "[TEST] drill, not for the owner", "none")).status).toBe(
      200,
    );
    const route = await import("@/app/api/inbox/route");
    const answer = await route.GET(
      new Request("http://127.0.0.1:4000/api/inbox", {
        headers: { host: "127.0.0.1:4000", "sec-fetch-site": "same-origin" },
      }),
    );
    const body = (await answer.json()) as { rows: { machine: string; text: string }[]; messages: { text: string }[] };
    expect(body.rows.map((one) => one.machine)).toEqual(["workmac"]);
    expect(body.messages.map((one) => one.text)).toContain("[TEST] drill, not for the owner");
  });

  it("refuses a write from the page to a card's row, since its read state is a comment", async () => {
    const route = await import("@/app/api/inbox/route");
    const answer = await route.POST(
      new Request("http://127.0.0.1:4000/api/inbox", {
        method: "POST",
        headers: { host: "127.0.0.1:4000", "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: JSON.stringify({ machine: "card", id: "collector#551/1", handled: true }),
      }),
    );
    expect(answer.status).toBe(400);
  });
});
