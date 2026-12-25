import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Proposal } from "@/lib/proposals";
import { bearer } from "@/lib/server/http";

const ROOT = process.cwd();
const ROUTE = join(ROOT, "store", "server.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const AUTH = bearer(WORKMAC);
const HOST = "127.0.0.1:4000";
const PAGE = { host: HOST, "sec-fetch-site": "same-origin", "content-type": "application/json" };

type Handler = (req: Request) => Response | Promise<Response>;
let GET: Handler;
let POST: Handler;
let PUT: Handler;
let DELETE: Handler;
let SOURCE: Handler;

let dir = "";
let store: ChildProcess | undefined;
let port = 0;
let output = "";
let configEnv: string | undefined;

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

const storeCall = (init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${port}/v1/proposals`, {
    ...init,
    headers: { ...AUTH, "content-type": "application/json" },
  });

const storeRows = async (): Promise<Proposal[]> =>
  ((await (await storeCall()).json()) as { proposals: Proposal[] }).proposals;

const ready = async (): Promise<boolean> => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const yes = await storeCall()
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (yes) return true;
    await new Promise((done) => setTimeout(done, 250));
  }
  return false;
};

const valid = {
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "USD",
  status: "pending",
  sent_at: "2026-11-01",
  decided_at: null,
  inquiry_at: null,
  notes: "",
};

const post = (body: unknown) =>
  POST(new Request(`http://${HOST}/api/proposals`, { method: "POST", headers: PAGE, body: JSON.stringify(body) }));
const put = (body: unknown) =>
  PUT(new Request(`http://${HOST}/api/proposals`, { method: "PUT", headers: PAGE, body: JSON.stringify(body) }));
const del = (id: string) =>
  DELETE(new Request(`http://${HOST}/api/proposals?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: PAGE }));
const read = () => GET(new Request(`http://${HOST}/api/proposals`, { headers: { host: HOST } }));
const saveSource = (body: unknown) =>
  SOURCE(
    new Request(`http://${HOST}/api/proposals/source`, { method: "PUT", headers: PAGE, body: JSON.stringify(body) }),
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-proposals-page-"));
  port = await freePort();
  store = spawn("bun", [ROUTE], {
    env: {
      ...process.env,
      CARD_STORE_KEYS: KEYS,
      CARD_STORE_DB: join(dir, "cards.db"),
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
  if (!(await ready())) throw new Error(`the store did not answer: ${output}`);

  configEnv = process.env.COLLECTOR_CONFIG;
  process.env.COLLECTOR_CONFIG = join(dir, "config.json");
  process.env.CARD_STORE_KEY = WORKMAC;
  writeFileSync(
    process.env.COLLECTOR_CONFIG,
    JSON.stringify({ store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" } }),
  );

  const route = await import("@/app/api/proposals/route");
  GET = route.GET;
  POST = route.POST;
  PUT = route.PUT;
  DELETE = route.DELETE;
  SOURCE = (await import("@/app/api/proposals/source/route")).PUT;
});

afterAll(() => {
  store?.kill();
  if (configEnv === undefined) delete process.env.COLLECTOR_CONFIG;
  else process.env.COLLECTOR_CONFIG = configEnv;
  delete process.env.CARD_STORE_KEY;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("the Proposals page reads and writes the card store (collector#631)", () => {
  it("adds a proposal into the store and says where the rows are kept", async () => {
    const written = await post(valid);
    expect(written.status).toBe(200);
    const body = (await written.json()) as { proposals: Proposal[]; kept: string };
    expect(body.kept).toBe("the card store");
    expect(body.proposals).toHaveLength(1);

    const held = await storeRows();
    expect(held.map((one) => one.title)).toEqual(["Website rebuild"]);
    expect(readdirSync(dir).filter((name) => name === "proposals.json")).toEqual([]);

    const readBack = (await (await read()).json()) as { proposals: Proposal[]; kept: string };
    expect(readBack.proposals).toEqual(held);
    expect(readBack.kept).toBe("the card store");
  });

  it("edits the row in the store, and deletes it from the store", async () => {
    const [one] = await storeRows();
    const edited = await put({ ...valid, id: one.id, amount: 7_500, status: "approved" });
    expect(edited.status).toBe(200);
    expect((await storeRows())[0]).toMatchObject({ amount: 7_500, status: "approved" });

    expect((await del(one.id)).status).toBe(200);
    expect(await storeRows()).toEqual([]);
    expect((await del(one.id)).status).toBe(404);
  });

  it("keeps the repo and the sites, counts the repo's cards, and an edit that does not name them keeps them", async () => {
    const work = { repo: "acme/site", live_url: "https://example.com", stage_url: "https://stage.example.com" };
    const makeCard = (title: string, repo: string) =>
      fetch(`http://127.0.0.1:${port}/v1/cards`, {
        method: "POST",
        headers: { ...AUTH, "content-type": "application/json" },
        body: JSON.stringify({
          repo,
          title,
          status: "ready-for-agent",
          priority: "P3",
          type: "feature",
          area: "agents",
          who: "test",
        }),
      });
    expect((await makeCard("One", "acme/site")).status).toBe(201);
    expect((await makeCard("Two", "acme/other")).status).toBe(201);

    const added = (await (await post({ ...valid, title: "with sites", ...work })).json()) as {
      proposals: Proposal[];
      work: Record<string, unknown>;
    };
    const one = added.proposals.find((row) => row.title === "with sites");
    expect(added.work[one?.id ?? ""]).toEqual({ total: 1, open: 1, last: 1 });

    expect((await put({ ...valid, id: one?.id, status: "approved" })).status).toBe(200);
    expect((await storeRows()).find((row) => row.id === one?.id)).toMatchObject({ ...work, status: "approved" });
    expect((await del(one?.id ?? "")).status).toBe(200);
  });

  it("keeps a client's brief in the notes, and refuses a row the page refuses", async () => {
    const brief = `> A quoted line\n\n* **Diagram:** Lead \u2192 Close\n${"x".repeat(12_000)}`;
    expect((await post({ ...valid, title: "with a brief", notes: brief })).status).toBe(200);
    expect((await storeRows())[0].notes).toBe(brief);
    expect((await post({ ...valid, notes: "n".repeat(20_001) })).status).toBe(400);
    expect((await post({ ...valid, notes: "see www.evil.com" })).status).toBe(400);
  });

  it("keeps the written email in the store, and an edit that does not name it keeps it (collector#633)", async () => {
    const letter = "Subject: Proposal for Acme Corp: Website rebuild\n\nHi Acme Corp,\n\nTBD: the scope.\n\nAda";
    expect((await post({ ...valid, title: "with an email", letter })).status).toBe(200);
    const held = await storeRows();
    const one = held.find((row) => row.title === "with an email");
    expect(one?.letter).toBe(letter);

    const readBack = (await (await read()).json()) as { proposals: Proposal[] };
    expect(readBack.proposals.find((row) => row.id === one?.id)?.letter).toBe(letter);

    expect((await put({ ...valid, id: one?.id, status: "approved" })).status).toBe(200);
    expect((await storeRows()).find((row) => row.id === one?.id)).toMatchObject({ letter, status: "approved" });

    expect((await post({ ...valid, title: "past the limit", letter: "x".repeat(24_001) })).status).toBe(400);
    expect((await del(one?.id ?? "")).status).toBe(200);
  });

  it("keeps the client's email in the store, and an edit that does not name it keeps it (collector#634)", async () => {
    expect((await post({ ...valid, title: "with a client", email: "ada@example.com" })).status).toBe(200);
    const one = (await storeRows()).find((row) => row.title === "with a client");
    expect(one?.email).toBe("ada@example.com");

    expect((await put({ ...valid, id: one?.id, status: "approved" })).status).toBe(200);
    expect((await storeRows()).find((row) => row.id === one?.id)).toMatchObject({
      email: "ada@example.com",
      status: "approved",
    });

    expect((await post({ ...valid, title: "not an address", email: "ada at example" })).status).toBe(400);
    expect((await del(one?.id ?? "")).status).toBe(200);
  });

  it("keeps the client's whole email as a file and the path on the store's row (collector-private#641)", async () => {
    const spec = `# Build specification\n\n> a quoted line\n\n${"x".repeat(20_000)}\n\nAda Lovelace`;
    expect((await post({ ...valid, title: "with the email" })).status).toBe(200);
    const one = (await storeRows()).find((row) => row.title === "with the email");

    expect((await saveSource({ id: one?.id, text: spec })).status).toBe(200);
    const at = `proposals/${one?.id}.md`;
    expect((await storeRows()).find((row) => row.id === one?.id)?.source).toBe(at);
    expect(readFileSync(join(dir, at), "utf8")).toBe(spec);

    expect((await del(one?.id ?? "")).status).toBe(200);
    expect(readdirSync(join(dir, "proposals"))).toEqual([]);
  });

  it("shows one line and writes nothing when the store stops", async () => {
    store?.kill();
    for (let attempt = 0; attempt < 40 && store?.exitCode === null; attempt++)
      await new Promise((done) => setTimeout(done, 100));

    const body = (await (await read()).json()) as { proposals: Proposal[]; why?: string };
    expect(body.proposals).toEqual([]);
    expect(body.why).toContain("card store");

    const refused = await post({ ...valid, title: "never stored" });
    expect(refused.status).toBe(503);
    expect(((await refused.json()) as { why: string }).why).toContain("card store");
  });
});
