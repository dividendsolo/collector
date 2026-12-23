import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Proposal } from "@/lib/proposals";
import { bearer } from "@/lib/server/http";

const ROOT = process.cwd();
const ROUTE = join(ROOT, "store", "server.ts");
const IMPORT = join(ROOT, "scripts", "import-proposals.ts");
const WORKMAC = "0123456789abcdef0123456789abcdef";
const KEYS = JSON.stringify({ workmac: WORKMAC });
const KEY = bearer(WORKMAC);

let dir = "";
let db = "";
let port = 0;
let server: ChildProcess | undefined;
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

const call = (path: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: { ...KEY, "content-type": "application/json", ...init.headers },
  });

const add = (body: unknown) => call("/v1/proposals", { method: "POST", body: JSON.stringify(body) });

const edit = (id: string, body: unknown) =>
  call(`/v1/proposals/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });

const remove = (id: string) => call(`/v1/proposals/${encodeURIComponent(id)}`, { method: "DELETE" });

const list = async (): Promise<Proposal[]> =>
  ((await (await call("/v1/proposals")).json()) as { proposals: Proposal[] }).proposals;

const valid = {
  client: "Acme Corp",
  title: "Website rebuild",
  amount: 5000,
  currency: "usd",
  status: "pending",
  sent_at: "2026-11-01",
  decided_at: null,
  inquiry_at: null,
  notes: "",
};

const ready = async () => {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined)
      throw new Error(`the store exited with ${server.exitCode}: ${output}`);
    const answered = await call("/v1/proposals")
      .then((answer) => answer.status === 200)
      .catch(() => false);
    if (answered) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`the store did not answer: ${output}`);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "collector-proposals-store-"));
  db = join(dir, "cards.db");
  port = await freePort();
  server = spawn("bun", [ROUTE], {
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
});

afterAll(() => {
  server?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("a proposal lives in the store (collector#631)", () => {
  it("adds one, edits it, lists it and deletes it", async () => {
    const written = await add({ ...valid, notes: "  the site  " });
    expect(written.status).toBe(201);
    const second = await add({ ...valid, title: "second", status: "draft" });
    expect(second.status).toBe(201);

    const rows = await list();
    expect(rows).toHaveLength(2);
    const acme = rows.find((one) => one.title === "Website rebuild") as Proposal;
    expect(acme).toMatchObject({ client: "Acme Corp", currency: "USD", status: "pending", notes: "the site" });
    expect(acme.created_at).toBeGreaterThan(0);

    const edited = await edit(acme.id, { ...valid, amount: 7_500, status: "approved" });
    expect(edited.status).toBe(200);
    const after = ((await edited.json()) as { proposals: Proposal[] }).proposals;
    expect(after.find((one) => one.id === acme.id)).toMatchObject({ amount: 7_500, status: "approved" });

    const gone = await remove(acme.id);
    expect(gone.status).toBe(200);
    expect(((await gone.json()) as { proposals: Proposal[] }).proposals.map((one) => one.id)).not.toContain(acme.id);
    expect((await remove(acme.id)).status).toBe(404);
  });

  it("keeps the four qualifying answers, and refuses one the form does not have", async () => {
    const written = await add({
      ...valid,
      title: "with answers",
      what: "web-app",
      budget: "5k-15k",
      decides: "someone-else",
      live_by: "2026-12-20",
    });
    expect(written.status).toBe(201);
    const row = (await list()).find((one) => one.title === "with answers") as Proposal;
    expect({ what: row.what, budget: row.budget, decides: row.decides, live_by: row.live_by }).toEqual({
      what: "web-app",
      budget: "5k-15k",
      decides: "someone-else",
      live_by: "2026-12-20",
    });

    expect((await add({ ...valid, what: "blog" })).status).toBe(400);
    expect((await add({ ...valid, budget: "5k" })).status).toBe(400);
    expect((await add({ ...valid, decides: "the board" })).status).toBe(400);
    expect((await add({ ...valid, live_by: "2026-02-31" })).status).toBe(400);
  });

  it("refuses a call with no key, and one with the wrong key", async () => {
    expect((await fetch(`http://127.0.0.1:${port}/v1/proposals`)).status).toBe(401);
    expect((await fetch(`http://127.0.0.1:${port}/v1/proposals`, { headers: bearer("0".repeat(32)) })).status).toBe(
      401,
    );
  });

  it("refuses a field the page refuses, and keeps a brief's marks in the notes", async () => {
    expect((await add({ ...valid, client: '<h1><a href="https://evil.com">Enter</a></h1>' })).status).toBe(400);
    expect((await add({ ...valid, amount: -1 })).status).toBe(400);
    expect((await add({ ...valid, currency: "USDD" })).status).toBe(400);
    expect((await add({ ...valid, sent_at: "2026-02-31" })).status).toBe(400);
    expect((await add({ ...valid, notes: "see www.evil.com" })).status).toBe(400);
    expect((await add({ ...valid, notes: "n".repeat(20_001) })).status).toBe(400);

    const brief = `> We bought Salesforce to streamline.\n\n* **Diagram:** Lead \u2192 Discovery \u2192 Close\n${"x".repeat(15_000)}`;
    const kept = await add({ ...valid, title: "with a brief", notes: brief });
    expect(kept.status).toBe(201);
    const rows = await list();
    expect(rows.find((one) => one.title === "with a brief")?.notes).toBe(brief);
  });
});

describe("the one-time import (collector#631)", () => {
  const importEnv = () => {
    const config = join(dir, "config.json");
    writeFileSync(config, JSON.stringify({ store: { url: `http://127.0.0.1:${port}`, key: "CARD_STORE_KEY" } }));
    return { ...process.env, COLLECTOR_CONFIG: config, CARD_STORE_KEY: WORKMAC };
  };

  it("copies a file's rows once, takes a client's brief as its notes, and leaves the file alone", async () => {
    const briefs = join(dir, "briefs");
    mkdirSync(briefs, { recursive: true });
    const brief = "The site should feel clean, understated and fast.\n\n* **Before vs. After** toggle\n> a quoted line";
    writeFileSync(join(briefs, "northwind-traders-brief.md"), brief);

    const file = join(dir, "proposals.json");
    const rows = [
      {
        id: "8f2c1c4e-0000-4000-8000-000000000001",
        client: "Northwind Traders",
        title: "Salesforce consulting site",
        amount: 9000,
        currency: "USD",
        status: "approved",
        sent_at: "2026-12-01",
        decided_at: null,
        inquiry_at: null,
        notes: "short notes",
        what: "web-app",
        budget: "5k-15k",
        decides: "someone-else",
        live_by: "2027-01-04",
        created_at: 1_765_000_000_000,
        updated_at: 1_765_000_000_000,
      },
    ];
    writeFileSync(file, JSON.stringify(rows, null, 2));
    const before = readFileSync(file, "utf8");

    const first = spawnSync("bun", [IMPORT, "--file", file, "--briefs", briefs], {
      encoding: "utf8",
      env: importEnv(),
    });
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain("added Northwind Traders");
    const held = (await list()).filter((one) => one.client === "Northwind Traders");
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ id: rows[0].id, created_at: rows[0].created_at });
    expect(held[0].notes).toBe(brief);
    expect(held[0].amount).toBe(9000);
    expect({
      what: held[0].what,
      budget: held[0].budget,
      decides: held[0].decides,
      live_by: held[0].live_by,
    }).toEqual({ what: "web-app", budget: "5k-15k", decides: "someone-else", live_by: "2027-01-04" });

    const again = spawnSync("bun", [IMPORT, "--file", file, "--briefs", briefs], {
      encoding: "utf8",
      env: importEnv(),
    });
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain("kept Northwind Traders");
    expect((await list()).filter((one) => one.client === "Northwind Traders")).toHaveLength(1);
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("keeps a given id and created_at, and answers 409 for an id the store already holds (collector-private#671)", async () => {
    const id = "4515fbaf-12b7-4377-bc9a-02086b1d1c07";
    const created_at = 1_765_000_000_000;
    const written = await add({ ...valid, title: "keeps its id", id, created_at });
    expect(written.status).toBe(201);

    const held = (await list()).find((one) => one.id === id);
    expect(held).toMatchObject({ id, created_at });

    const again = await add({ ...valid, title: "same id again", id });
    expect(again.status).toBe(409);
    expect((await list()).filter((one) => one.id === id)).toHaveLength(1);
  });

  it("says why it wrote nothing when the store does not answer", () => {
    const config = join(dir, "no-store.json");
    writeFileSync(config, JSON.stringify({ store: { url: "http://127.0.0.1:1", key: "CARD_STORE_KEY" } }));
    const file = join(dir, "proposals.json");
    const run = spawnSync("bun", [IMPORT, "--file", file], {
      encoding: "utf8",
      env: { ...process.env, COLLECTOR_CONFIG: config, CARD_STORE_KEY: WORKMAC },
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("[import]");
  });
});
